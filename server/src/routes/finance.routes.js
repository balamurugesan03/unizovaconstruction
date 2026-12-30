import express from 'express';
import { crud } from '../utils/crud.js';
import { guard } from '../middleware/auth.js';
import { scopes } from '../services/scope.js';
import { Bill, Payment, Expense, Project, Attendance, Advance, Payroll, Note, Milestone, Measurement } from '../models/index.js';
import { ApiError, round2 } from '../utils/helpers.js';
import { hasPermission } from '../config/permissions.js';
import { needsApproval } from '../services/approval.js';
import { createBill, releaseRetention } from '../services/billing.js';
import { atomicRoute } from '../utils/txn.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });

/* ---------------- Bills: client invoices, purchase invoices, contractor bills ---------------- */
router.use(
  '/bills',
  guard('bills'),
  crud(Bill, {
    populate: [
      P('project', 'name code siteAddress'),
      P('client', 'name code phone email address gstin'),
      P('vendor', 'name code phone gstin address'),
      P('subcontractor', 'name code phone gstin'),
      P('purchaseOrder', 'code'),
      P('workOrder', 'code title'),
      P('measurement', 'code'),
      P('milestone', 'code title'),
      P('retentionOf', 'code'),
      P('retentionBill', 'code status'),
      P('convertedTo', 'code'),
    ],
    search: ['code', 'partyInvoiceNo', 'notes'],
    filters: ['billType', 'kind', 'status', 'project', 'client', 'vendor', 'subcontractor', 'workOrder'],
    tx: true,
    dateField: 'billDate',
    sort: '-billDate',
    scope: scopes.bills,
    queryFilter: (q) => (q.outstanding === 'true' ? { balance: { $gt: 0 }, status: { $nin: ['Draft', 'Cancelled'] } } : {}),
    // Paid amount, notes and links are worked out by the server; "Paid" follows from the payments
    sanitize: (body) => {
      for (const k of ['paidAmount', 'adjustedAmount', 'balance', 'retentionBill', 'retentionOf', 'convertedTo', 'milestone']) delete body[k];
      if (body.kind === 'Retention Release') delete body.kind;
      if (body.status && !['Draft', 'Issued', 'Cancelled'].includes(body.status)) delete body.status;
      return body;
    },
    approval: {
      module: 'bills', from: ['Draft'], to: 'Issued', reject: 'Draft', lock: false, amount: (d) => d.total,
      check: (d) => {
        if (d.kind === 'Proforma') throw new ApiError(400, 'Convert the proforma to a tax invoice instead');
      },
    },
    extend: (r, { findScoped }) => {
      // Proforma -> tax invoice
      r.post('/:id/convert', atomicRoute(async (req) => {
        const p = await findScoped(req);
        if (p.kind !== 'Proforma') throw new ApiError(400, 'Only a proforma can be converted');
        if (p.convertedTo) throw new ApiError(409, 'This proforma is already converted');
        if (p.status === 'Cancelled') throw new ApiError(400, 'This proforma is cancelled');
        const bill = await createBill({
          billType: p.billType, project: p.project, client: p.client, dueDate: new Date(Date.now() + 15 * 864e5), gstPercent: p.gstPercent,
          retentionPercent: p.retentionPercent, tdsPercent: p.tdsPercent, items: p.items.map(({ description, unit, quantity, rate }) => ({ description, unit, quantity, rate })),
          notes: [`Against proforma ${p.code}`, p.notes].filter(Boolean).join('\n'),
        });
        p.convertedTo = bill._id;
        await p.save();
        return bill;
      }, 201));
      r.post('/:id/release-retention', atomicRoute(async (req) => releaseRetention(await findScoped(req)), 201));
    },
    afterSave: async (doc) => {
      // A cancelled bill frees whatever it was raised from, so it can be billed again
      if (doc.status !== 'Cancelled') return;
      if (doc.milestone) await Milestone.updateOne({ _id: doc.milestone, bill: doc._id }, { $set: { status: 'Achieved' }, $unset: { bill: 1 } });
      if (doc.measurement) await Measurement.updateOne({ _id: doc.measurement, bill: doc._id }, { $set: { status: 'Verified' }, $unset: { bill: 1 } });
      if (doc.retentionOf) await Bill.updateOne({ _id: doc.retentionOf, retentionBill: doc._id }, { $unset: { retentionBill: 1 } });
    },
    beforeSave: async (doc, _req, isNew) => {
      if (doc.kind === 'Proforma') {
        if (doc.billType !== 'Client') throw new ApiError(400, 'A proforma is only for clients');
        if (doc.status !== 'Cancelled') doc.status = 'Draft'; // not an accounting document until it is converted
      } else if (doc.status === 'Issued' && (isNew || doc.isModified('status'))) {
        doc.recalc();
        if (await needsApproval('bills', doc.total)) {
          if (!isNew) throw new ApiError(400, 'This bill needs approval before it is issued. Use Approve.');
          doc.status = 'Draft';
        }
      }
      if (doc.status === 'Cancelled' && doc.isModified('status') && doc.retentionBill) throw new ApiError(400, 'Cancel the retention release bill first');
      if (doc.billType === 'Client' && !doc.client && doc.project) {
        doc.client = (await Project.findById(doc.project).lean())?.client;
      }
      if (doc.billType === 'Client' && !doc.client) throw new ApiError(400, 'Select a client or project');
      if (doc.billType === 'Vendor' && !doc.vendor) throw new ApiError(400, 'Select a vendor');
      if (doc.billType === 'Contractor' && !doc.subcontractor) throw new ApiError(400, 'Select a subcontractor');
    },
    beforeDelete: async (doc) => {
      if (await Payment.exists({ bill: doc._id })) throw new ApiError(400, 'Bill has payments. Cancel it instead.');
      if (await Note.exists({ bill: doc._id })) throw new ApiError(400, 'Bill has credit / debit notes. Cancel it instead.');
      if (doc.retentionBill || doc.retentionOf || doc.milestone || doc.measurement) throw new ApiError(400, 'This bill is linked to other records. Cancel it instead.');
    },
  }),
);

/* ---------------- Payments (receipts & payouts) ---------------- */
router.use(
  '/payments',
  guard('payments'),
  crud(Payment, {
    populate: [
      P('bill', 'code billType total balance'),
      P('project'),
      P('client'),
      P('vendor'),
      P('subcontractor'),
      P('worker'),
      P('employee'),
      P('recordedBy', 'name'),
      P('account'),
      P('workOrder', 'code title'),
    ],
    search: ['code', 'reference', 'notes'],
    tx: true,
    filters: ['direction', 'category', 'project', 'mode', 'bill', 'client', 'vendor', 'subcontractor', 'worker', 'employee'],
    dateField: 'date',
    sort: '-date',
    sanitize: ({ advanceAdjusted, direction, recordedBy, ...body }, req, isNew) => (isNew ? { ...body, recordedBy: req.user._id } : body),
    beforeSave: async (doc, _req, isNew) => {
      if (!isNew && doc.isModified('bill')) throw new ApiError(400, 'Delete this payment and record it again to change the bill');
      if (!isNew && doc.isModified('amount')) {
        if (await Attendance.exists({ payment: doc._id })) throw new ApiError(400, 'This wage payment settles attendance. Delete it and settle again.');
        if (await Payroll.exists({ 'lines.payment': doc._id })) throw new ApiError(400, 'This salary was paid through payroll and cannot be changed');
        if (await Advance.exists({ payment: doc._id })) throw new ApiError(400, 'This is a salary advance payout and cannot be changed here');
      }
      if (!doc.bill || !doc.isModified('amount')) return;
      const bill = await Bill.findById(doc.bill).lean();
      if (!bill) throw new ApiError(400, 'Linked bill not found');
      if (['Draft', 'Cancelled'].includes(bill.status)) throw new ApiError(400, `Bill is ${bill.status}`);
      const others = await Payment.aggregate([
        { $match: { bill: bill._id, _id: { $ne: doc._id } } },
        { $group: { _id: null, sum: { $sum: '$amount' } } },
      ]);
      const remaining = round2(bill.total - (bill.tdsAmount || 0) - (bill.adjustedAmount || 0) - (others[0]?.sum || 0));
      if (doc.amount > remaining + 0.5) throw new ApiError(400, `Amount exceeds bill balance (₹${remaining.toLocaleString('en-IN')})`);
    },
    beforeDelete: async (doc) => {
      if (await Advance.exists({ payment: doc._id })) throw new ApiError(400, 'This is a salary advance payout. Delete the advance instead.');
      if (await Payroll.exists({ 'lines.payment': doc._id })) throw new ApiError(400, 'This salary was paid through payroll and cannot be deleted');
      // Deleting a wage payout makes those attendance days payable again
      await Attendance.updateMany({ payment: doc._id }, { $unset: { payment: 1 } });
    },
  }),
);

/* ---------------- Expenses ---------------- */
router.use(
  '/expenses',
  guard('expenses'),
  crud(Expense, {
    populate: [P('project'), P('site'), P('employee'), P('account'), P('recordedBy', 'name')],
    search: ['code', 'description', 'paidTo'],
    filters: ['project', 'site', 'category', 'mode', 'employee', 'reimbursable', 'approvalStatus'],
    dateField: 'date',
    sort: '-date',
    sanitize: ({ approvalStatus, reimbursedAt, reimburseMode, equipmentLog, recordedBy, ...body }, req, isNew) => (isNew ? { ...body, recordedBy: req.user._id } : body),
    // Recorded by someone who can approve = approved at once, unless the company has set up approval levels
    beforeSave: async (doc, req, isNew) => {
      if (!isNew && doc.reimbursedAt && doc.isModified('amount')) throw new ApiError(400, 'This expense is already reimbursed');
      if (doc.equipmentLog && doc.isModified('amount')) throw new ApiError(400, 'This cost comes from an equipment log. Change it there.');
      if (doc.reimbursable && !doc.employee) throw new ApiError(400, 'Select the employee to reimburse');
      if (!isNew && !['amount', 'category', 'project', 'employee', 'reimbursable'].some((p) => doc.isModified(p))) return;
      const own = hasPermission(req.user.role, 'expenses', 'approve') && !(await needsApproval('expenses', doc.amount));
      doc.approvalStatus = own ? 'Approved' : 'Pending';
      doc.rejectReason = undefined;
    },
    beforeDelete: async (doc) => {
      if (doc.equipmentLog) throw new ApiError(400, 'This cost comes from an equipment log. Delete it there.');
      if (doc.reimbursedAt) throw new ApiError(400, 'This expense is already reimbursed');
    },
    approval: { module: 'expenses', field: 'approvalStatus', from: ['Pending'], amount: (d) => d.amount },
    extend: (r, { findScoped, fetchPopulated }) => {
      r.post('/:id/reimburse', guard('payments', 'create'), async (req, res) => {
        const e = await findScoped(req);
        if (!e.reimbursable) throw new ApiError(400, 'This expense was not paid by an employee');
        if (['Pending', 'Rejected'].includes(e.approvalStatus)) throw new ApiError(400, 'Approve the expense first');
        if (e.reimbursedAt) throw new ApiError(400, 'Already reimbursed');
        e.set({ reimbursedAt: req.body?.date || new Date(), reimburseMode: req.body?.mode || 'Bank Transfer', account: req.body?.account || undefined });
        await e.save();
        res.json(await fetchPopulated(e._id));
      });
    },
  }),
);

/* ---------------- Credit / debit notes ---------------- */
router.use(
  '/notes',
  guard('notes'),
  crud(Note, {
    populate: [P('bill', 'code billType total balance'), P('project'), P('client', 'name code address gstin phone'), P('vendor', 'name code address gstin phone'), P('subcontractor', 'name code address gstin phone'), P('purchaseOrder', 'code'), P('createdBy', 'name')],
    search: ['code', 'reason'],
    filters: ['noteType', 'billType', 'status', 'bill', 'project', 'client', 'vendor', 'subcontractor'],
    dateField: 'date',
    sort: '-date',
    tx: true,
    sanitize: ({ status, purchaseOrder, createdBy, ...body }, req, isNew) => (isNew ? { ...body, createdBy: req.user._id } : body),
    beforeSave: async (doc) => {
      if (doc.status === 'Cancelled') throw new ApiError(400, 'This note is cancelled');
      const bill = await Bill.findById(doc.bill).lean();
      if (!bill || ['Draft', 'Cancelled'].includes(bill.status)) throw new ApiError(400, 'Select an issued bill');
      doc.set({ billType: bill.billType, project: bill.project, client: bill.client, vendor: bill.vendor, subcontractor: bill.subcontractor });
      const amount = round2(doc.items.reduce((s, i) => s + (i.quantity || 0) * (i.rate || 0), 0) * (1 + (doc.gstPercent || 0) / 100));
      if (!(amount > 0)) throw new ApiError(400, 'Enter at least one item with an amount');
      const others = (await Note.find({ bill: bill._id, status: 'Issued', _id: { $ne: doc._id } })).reduce((s, n) => s + (n.reducesBill() ? n.total : -n.total), 0);
      if (doc.reducesBill() && amount + others > bill.total + 0.5) throw new ApiError(400, `The note is more than the bill value (₹${round2(bill.total - others).toLocaleString('en-IN')} left)`);
    },
    beforeDelete: async (doc) => {
      if (doc.purchaseOrder) throw new ApiError(400, 'This note belongs to a purchase return. Cancel it instead.');
    },
    extend: (r, { findScoped, fetchPopulated }) => {
      r.post('/:id/cancel', async (req, res) => {
        const n = await findScoped(req);
        n.status = 'Cancelled';
        await n.save();
        res.json(await fetchPopulated(n._id));
      });
    },
  }),
);

export default router;
