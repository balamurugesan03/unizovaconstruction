import express from 'express';
import { crud } from '../utils/crud.js';
import { guard } from '../middleware/auth.js';
import { stockLevels, recordStock, availableAt, reservedAt, IN_TYPES } from '../services/stock.js';
import { approveStep, rejectDoc } from '../services/approval.js';
import { createBill } from '../services/billing.js';
import { hasPermission } from '../config/permissions.js';
import { atomicRoute } from '../utils/txn.js';
import {
  Material, StockTxn, MaterialRequest, Vendor, Rfq, PurchaseOrder, Project, Bill, Note, StockCheck, Reservation,
} from '../models/index.js';
import { ApiError, round2 } from '../utils/helpers.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });
const MAT = { path: 'items.material', select: 'name code unit rate category' };

/* ---------------- Material master ---------------- */
router.use(
  '/materials',
  guard('materials'),
  crud(Material, {
    populate: [P('suppliers')],
    search: ['name', 'code', 'brand', 'category'],
    filters: ['category', 'unit'],
    sort: 'name',
    beforeDelete: async (doc) => {
      if (await StockTxn.exists({ material: doc._id })) throw new ApiError(400, 'Material has stock movements and cannot be deleted');
    },
  }),
);

/* ---------------- Stock ---------------- */
// Stock summary: one row per material with warehouse / site breakdown & low-stock flag
router.get('/stock/summary', guard('stock'), async (req, res) => {
  const { category, location, q } = req.query;
  const mFilter = {};
  if (category) mFilter.category = category;
  if (q) mFilter.name = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  const [materials, levels, projects] = await Promise.all([
    Material.find(mFilter).sort('name').lean(),
    stockLevels(),
    Project.find().select('name code').lean(),
  ]);
  const pName = new Map(projects.map((p) => [String(p._id), `${p.code} · ${p.name}`]));
  const byMat = new Map();
  for (const l of levels) {
    if (!byMat.has(l.material)) byMat.set(l.material, []);
    byMat.get(l.material).push({ ...l, locationName: l.location === 'warehouse' ? 'Main Warehouse' : pName.get(l.location) || 'Unknown site' });
  }
  const rows = materials
    .map((m) => {
      const locs = (byMat.get(String(m._id)) || []).filter((l) => l.quantity !== 0);
      const scoped = location ? locs.filter((l) => l.location === location) : locs;
      const warehouse = locs.find((l) => l.location === 'warehouse')?.quantity || 0;
      const total = round2(scoped.reduce((s, l) => s + l.quantity, 0));
      return {
        ...m,
        warehouse,
        total,
        value: round2(total * (m.rate || 0)),
        locations: scoped,
        low: m.minStock > 0 && round2(locs.reduce((s, l) => s + l.quantity, 0)) < m.minStock,
      };
    })
    .filter((r) => !location || r.locations.length);
  res.json({ items: rows, total: rows.length });
});

router.get('/stock/available', guard('stock'), async (req, res) => {
  const { material, location } = req.query;
  const rows = await stockLevels({ material, location: location || 'warehouse' });
  const at = location && location !== 'warehouse' ? location : null;
  res.json({ quantity: rows[0]?.quantity || 0, reserved: material ? await reservedAt(material, at, at) : 0 });
});

/* Physical stock verification: count, compare with the books, post the difference */
router.use(
  '/stock/checks',
  guard('stock'),
  crud(StockCheck, {
    populate: [P('project'), P('checkedBy', 'name'), MAT],
    search: ['code', 'remarks'],
    filters: ['project', 'status'],
    dateField: 'date',
    sort: '-date',
    tx: true,
    sanitize: ({ status, ...body }, req, isNew) => (isNew ? { ...body, checkedBy: req.user._id } : body),
    beforeSave: async (doc) => {
      if (doc.status === 'Posted') throw new ApiError(400, 'This verification is posted and locked');
      if (!doc.items.length) throw new ApiError(400, 'Add at least one material');
      if (new Set(doc.items.map((i) => String(i.material))).size !== doc.items.length) throw new ApiError(400, 'Each material can be listed only once');
      await fillSystemQty(doc);
    },
    beforeDelete: (doc) => {
      if (doc.status === 'Posted') throw new ApiError(400, 'This verification is posted and locked');
    },
    extend: (r, { findScoped, fetchPopulated }) => {
      r.post('/:id/post', atomicRoute(async (req) => {
        if (!hasPermission(req.user.role, 'stock', 'approve')) throw new ApiError(403, 'You cannot post stock corrections');
        const doc = await findScoped(req);
        if (doc.status === 'Posted') throw new ApiError(400, 'Already posted');
        await fillSystemQty(doc); // stock may have moved since the count was saved
        for (const it of doc.items) {
          if (!it.difference) continue;
          const plus = it.difference > 0;
          await recordStock({
            type: plus ? 'Adjustment In' : 'Adjustment Out', material: it.material, quantity: Math.abs(it.difference), date: doc.date,
            [plus ? 'toProject' : 'fromProject']: doc.project, remarks: `Physical verification ${doc.code}`,
          }, req.user, { stockCheck: doc._id });
        }
        doc.status = 'Posted';
        await doc.save();
        return () => fetchPopulated(doc._id);
      }));
    },
  }),
);
async function fillSystemQty(doc) {
  for (const it of doc.items) {
    it.systemQty = await availableAt(it.material, doc.project);
    it.difference = round2(it.countedQty - it.systemQty);
  }
}

/* Stock held for a project */
router.use(
  '/stock/reservations',
  guard('stock'),
  crud(Reservation, {
    populate: [P('material', 'name code unit'), P('location'), P('forProject'), P('reservedBy', 'name')],
    search: ['code', 'remarks'],
    filters: ['material', 'location', 'forProject', 'status'],
    tx: true,
    sanitize: ({ issued, status, ...body }, req, isNew) => (isNew ? { ...body, reservedBy: req.user._id } : body),
    beforeSave: async (doc) => {
      if (doc.status !== 'Active') throw new ApiError(400, `Reservation is ${doc.status}`);
      if (String(doc.location || '') === String(doc.forProject)) throw new ApiError(400, 'The stock is already at this project');
      const others = (await Reservation.find({ material: doc.material, location: doc.location || null, status: 'Active', _id: { $ne: doc._id } }).lean()).reduce((s, r) => s + r.quantity - r.issued, 0);
      const free = round2((await availableAt(doc.material, doc.location)) - others);
      if (doc.quantity - doc.issued > free + 1e-6) throw new ApiError(400, `Only ${free} free to reserve`);
    },
    extend: (r, { findScoped, fetchPopulated }) => {
      r.post('/:id/release', async (req, res) => {
        const doc = await findScoped(req);
        if (doc.status !== 'Active') throw new ApiError(400, `Reservation is ${doc.status}`);
        doc.status = 'Released';
        await doc.save();
        res.json(await fetchPopulated(doc._id));
      });
    },
  }),
);

router.use(
  '/stock/transactions',
  guard('stock'),
  crud(StockTxn, {
    populate: [P('material', 'name code unit'), P('fromProject'), P('toProject'), P('purchaseOrder', 'code'), P('createdBy', 'name')],
    search: ['code', 'remarks'],
    filters: ['type', 'material', 'fromProject', 'toProject', 'purchaseOrder'],
    dateField: 'date',
    sort: '-date',
    queryFilter: (q) => {
      if (!q.project) return {};
      const p = q.project === 'warehouse' ? null : q.project;
      return { $or: [{ fromProject: p }, { toProject: p }] };
    },
    tx: true,
    beforeDelete: async (doc) => {
      if (doc.stockCheck) throw new ApiError(400, 'This correction comes from a physical verification and cannot be deleted');
      if (doc.dailyReport) throw new ApiError(400, 'This consumption comes from a daily site report. Change it there.');
      if (doc.type === 'Purchase Return') throw new ApiError(400, 'A purchase return cannot be deleted');
      if (IN_TYPES.includes(doc.type) && (await availableAt(doc.material, doc.toProject)) < doc.quantity - 1e-6) {
        throw new ApiError(400, 'This stock is already used. Deleting it would make the stock negative.');
      }
      if (!doc.purchaseOrder) return;
      // Undoing a goods receipt makes the quantity pending on the purchase order again
      const po = await PurchaseOrder.findById(doc.purchaseOrder);
      if (!po) return;
      let left = doc.quantity;
      for (const it of po.items.filter((i) => String(i.material) === String(doc.material))) {
        const n = Math.min(left, it.receivedQty - it.returnedQty);
        it.receivedQty = round2(it.receivedQty - n);
        left = round2(left - n);
      }
      if (left > 0) throw new ApiError(400, 'Part of this receipt was returned to the vendor, so it cannot be deleted');
      if (po.status !== 'Cancelled') po.status = po.items.some((i) => i.receivedQty > 0) ? 'Partially Received' : 'Approved';
      await po.save();
    },
    extend: (r, { fetchPopulated }) => {
      r.post('/', atomicRoute(async (req) => {
        const { type } = req.body || {};
        if (type === 'Purchase Return') throw new ApiError(400, 'Record purchase returns from the purchase order');
        if (/^Adjustment/.test(type) && !hasPermission(req.user.role, 'stock', 'approve')) throw new ApiError(403, 'You cannot post stock corrections');
        const txn = await recordStock(req.body, req.user);
        return () => fetchPopulated(txn._id);
      }, 201));
      r.put('/:id', () => {
        throw new ApiError(400, 'Stock movements cannot be edited. Delete and record again.');
      });
    },
  }),
);

/* ---------------- Material Requests ---------------- */
router.use(
  '/material-requests',
  guard('materialRequests'),
  crud(MaterialRequest, {
    populate: [P('project'), MAT, P('requestedBy', 'name')],
    search: ['code', 'notes'],
    filters: ['project', 'status', 'priority'],
    dateField: 'requiredDate',
    sanitize: ({ status, ...body }, req, isNew) => (isNew ? { ...body, requestedBy: req.user._id } : body),
    beforeSave: (doc, _req, isNew) => {
      if (isNew || !doc.isModified('items')) return;
      if (doc.status === 'Ordered') throw new ApiError(400, 'Request already converted to a purchase order');
      doc.status = 'Pending'; // changed items have to be approved again
    },
    approval: { module: 'materialRequests' },
    extend: (r, { findScoped }) => {
      r.post('/:id/status', async (req, res) => {
        const mr = await findScoped(req);
        const { status } = req.body;
        if (!['Approved', 'Rejected', 'Pending'].includes(status)) throw new ApiError(400, 'Invalid status');
        if (mr.status === 'Ordered') throw new ApiError(400, 'Request already converted to a purchase order');
        if (status === 'Approved' && mr.status === 'Approved') throw new ApiError(400, 'Request is already approved');
        if (status === 'Rejected') {
          mr.status = status;
          await rejectDoc(mr, req.user, req.body.remarks);
          return res.json(mr);
        }
        if (status === 'Pending') mr.approvals = [];
        if (status === 'Pending' || (await approveStep(mr, 'materialRequests', 0, req.user, req.body.remarks))) mr.status = status;
        await mr.save();
        res.json(mr);
      });

      // Material Request -> Purchase Order (draft)
      r.post('/:id/purchase-order', async (req, res) => {
        const mr = await findScoped(req).then((d) => d.populate('items.material'));
        if (!req.body.vendor) throw new ApiError(400, 'Select a vendor');
        if (mr.status === 'Ordered') throw new ApiError(400, 'Purchase order already raised for this request');
        if (mr.status === 'Rejected') throw new ApiError(400, 'Request was rejected');
        const po = await PurchaseOrder.create({
          createdBy: req.user._id,
          vendor: req.body.vendor,
          project: mr.project,
          materialRequest: mr._id,
          expectedDate: mr.requiredDate,
          items: mr.items.map((it) => ({ material: it.material._id, quantity: it.quantity, rate: it.material.rate })),
        });
        mr.status = 'Ordered';
        await mr.save();
        res.status(201).json(po);
      });
    },
  }),
);

/* ---------------- Vendors ---------------- */
router.use(
  '/vendors',
  guard('vendors'),
  crud(Vendor, {
    search: ['name', 'code', 'phone', 'category', 'contactPerson', 'gstin'],
    filters: ['category'],
    sort: 'name',
    beforeDelete: async (doc) => {
      if (await PurchaseOrder.exists({ vendor: doc._id })) throw new ApiError(400, 'Vendor has purchase orders and cannot be deleted');
    },
  }),
);

/* ---------------- RFQ ---------------- */
router.use(
  '/rfqs',
  guard('rfqs'),
  crud(Rfq, {
    populate: [P('project'), P('materialRequest', 'code'), MAT, P('vendors'), P('responses.vendor'), P('selectedVendor')],
    search: ['title', 'code'],
    filters: ['project', 'status'],
    extend: (r, { findScoped }) => {
      // Award RFQ to a vendor -> Purchase order
      r.post('/:id/award', async (req, res) => {
        const rfq = await findScoped(req).then((d) => d.populate('items.material'));
        const { vendor } = req.body;
        if (!vendor) throw new ApiError(400, 'Select the winning vendor');
        if (rfq.status === 'Closed') throw new ApiError(400, 'RFQ already awarded');
        const response = rfq.responses.find((x) => String(x.vendor) === String(vendor));
        const baseTotal = rfq.items.reduce((s, it) => s + (it.quantity || 0) * (it.material?.rate || 0), 0);
        // Scale material rates to the vendor's quoted total (if provided)
        const factor = response?.amount && baseTotal ? response.amount / baseTotal : 1;
        const po = await PurchaseOrder.create({
          createdBy: req.user._id,
          vendor,
          project: rfq.project || null,
          materialRequest: rfq.materialRequest,
          rfq: rfq._id,
          items: rfq.items
            .filter((it) => it.material)
            .map((it) => ({ material: it.material._id, quantity: it.quantity, rate: round2((it.material.rate || 0) * factor) })),
        });
        rfq.selectedVendor = vendor;
        rfq.status = 'Closed';
        await rfq.save();
        res.status(201).json(po);
      });
    },
  }),
);

/* ---------------- Purchase Orders ---------------- */
router.use(
  '/purchase-orders',
  guard('purchaseOrders'),
  crud(PurchaseOrder, {
    populate: [P('vendor', 'name code phone gstin address'), P('project'), P('materialRequest', 'code'), MAT],
    search: ['code', 'notes'],
    filters: ['vendor', 'project', 'status'],
    dateField: 'orderDate',
    // Approval and receipts have their own actions: a normal edit can only cancel an order
    sanitize: (body, req, isNew, doc) => {
      if (isNew || body.status !== 'Cancelled') delete body.status;
      delete body.createdBy;
      if (body.status && doc?.items.some((i) => i.receivedQty - i.returnedQty > 0)) throw new ApiError(400, 'Goods are already received. Return them before cancelling.');
      if (Array.isArray(body.items)) {
        body.items = body.items.map(({ receivedQty, returnedQty, ...it }) => {
          const old = it._id && doc?.items.id(it._id);
          return old ? { ...it, receivedQty: old.receivedQty, returnedQty: old.returnedQty } : it;
        });
      }
      return isNew ? { ...body, createdBy: req.user._id } : body;
    },
    approval: { module: 'purchaseOrders', from: ['Draft'], reject: 'Draft', amount: (d) => d.total },
    beforeSave: async (doc, _req, isNew) => {
      // An approved order that is changed has to be approved again
      if (!isNew && doc.status === 'Approved' && ['items', 'vendor', 'gstPercent'].some((p) => doc.isModified(p))) {
        await doc.validate();
        const before = await PurchaseOrder.findById(doc._id).lean();
        const sig = (d) => JSON.stringify([String(d.vendor), Number(d.gstPercent), d.items.map((i) => [String(i.material), i.quantity, i.rate])]);
        if (sig(before) !== sig(doc)) doc.status = 'Draft';
      }
      if (!isNew && doc.isModified('items') && ['Partially Received', 'Received'].includes(doc.status)) {
        throw new ApiError(400, 'Items of a received purchase order cannot be changed');
      }
    },
    beforeDelete: async (doc) => {
      if (doc.items.some((i) => i.receivedQty > 0)) throw new ApiError(400, 'Goods already received. Cancel the PO instead.');
    },
    extend: (r, { findScoped, fetchPopulated }) => {
      // Goods receipt (GRN): body.items = [{ itemId, quantity, batchNo }]; omit to receive everything pending
      r.post('/:id/receive', atomicRoute(async (req) => {
        const po = await findScoped(req);
        if (!['Approved', 'Partially Received'].includes(po.status)) throw new ApiError(400, 'Approve the PO before receiving goods');
        const lines = req.body.items?.length
          ? req.body.items
          : po.items.map((it) => ({ itemId: it._id, quantity: it.quantity - it.receivedQty }));
        let received = 0;
        for (const line of lines) {
          const item = po.items.id(line.itemId);
          const qty = Number(line.quantity);
          if (!item || !(qty > 0)) continue;
          const pending = item.quantity - item.receivedQty;
          if (qty > pending + 1e-6) throw new ApiError(400, `Cannot receive more than pending quantity (${pending})`);
          await recordStock(
            { type: 'Receipt', material: item.material, quantity: qty, rate: item.rate, toProject: po.project, remarks: `GRN against ${po.code}`, date: req.body.date, batchNo: line.batchNo, expiryDate: line.expiryDate },
            req.user,
            { purchaseOrder: po._id },
          );
          item.receivedQty = round2(item.receivedQty + qty);
          received++;
        }
        if (!received) throw new ApiError(400, 'Nothing to receive');
        po.status = po.items.every((i) => i.receivedQty >= i.quantity) ? 'Received' : 'Partially Received';
        await po.save();
        return () => fetchPopulated(po._id);
      }));

      // Goods sent back to the vendor: stock goes down, and a debit note is raised when the invoice is already in
      r.post('/:id/return', atomicRoute(async (req) => {
        const po = await findScoped(req).then((d) => d.populate('items.material', 'name unit'));
        const reason = String(req.body.reason || '').trim();
        if (!reason) throw new ApiError(400, 'Enter the reason for the return');
        const lines = [];
        for (const line of req.body.items || []) {
          const item = po.items.id(line.itemId);
          const qty = Number(line.quantity);
          if (!item || !(qty > 0)) continue;
          const max = round2(item.receivedQty - item.returnedQty);
          if (qty > max + 1e-6) throw new ApiError(400, `Only ${max} of ${item.material.name} can be returned`);
          await recordStock(
            { type: 'Purchase Return', material: item.material._id, quantity: qty, rate: item.rate, fromProject: po.project, date: req.body.date, remarks: `Return against ${po.code}: ${reason}` },
            req.user,
            { purchaseOrder: po._id },
          );
          item.returnedQty = round2(item.returnedQty + qty);
          lines.push({ description: item.material.name, unit: item.material.unit, quantity: qty, rate: item.rate });
        }
        if (!lines.length) throw new ApiError(400, 'Enter the quantity to return');
        await po.save();
        const bill = await Bill.findOne({ purchaseOrder: po._id, status: { $nin: ['Draft', 'Cancelled'] } });
        const note = bill && (await Note.create({
          noteType: 'Debit', bill: bill._id, billType: 'Vendor', purchaseOrder: po._id, project: po.project, vendor: po.vendor,
          date: req.body.date || new Date(), reason, items: lines, gstPercent: po.gstPercent, createdBy: req.user._id,
        }));
        return async () => ({ ...(await fetchPopulated(po._id)).toJSON(), debitNote: note?.code });
      }));

      // Purchase invoice from PO
      r.post('/:id/bill', async (req, res) => {
        const po = await findScoped(req).then((d) => d.populate('items.material'));
        if (['Draft', 'Cancelled'].includes(po.status)) throw new ApiError(400, 'Approve the PO first');
        if (await Bill.exists({ purchaseOrder: po._id, status: { $ne: 'Cancelled' } })) throw new ApiError(409, 'A purchase invoice already exists for this PO');
        const bill = await createBill({
          billType: 'Vendor',
          vendor: po.vendor,
          project: po.project,
          purchaseOrder: po._id,
          partyInvoiceNo: req.body.partyInvoiceNo,
          dueDate: req.body.dueDate || new Date(Date.now() + 30 * 864e5),
          gstPercent: po.gstPercent,
          tdsPercent: Number(req.body.tdsPercent) || 0,
          items: po.items.filter((it) => it.quantity > it.returnedQty).map((it) => ({ description: it.material.name, unit: it.material.unit, quantity: round2(it.quantity - it.returnedQty), rate: it.rate })),
        });
        res.status(201).json(bill);
      });
    },
  }),
);

export default router;
