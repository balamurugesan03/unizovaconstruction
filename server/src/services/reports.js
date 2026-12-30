/* Reports added on top of the original set. Every figure is read live from the business records. */
import {
  Project, Task, StockTxn, Attendance, PurchaseOrder, Bill, Payment, Note, Expense, DailyReport, Material, Equipment, EquipmentLog, Inspection, Ncr,
  SafetyIncident, Milestone,
} from '../models/index.js';
import { projectFinancials, finFor, COUNTED_EXPENSE } from './finance.js';
import { stockLevels, IN_TYPES, OUT_TYPES } from './stock.js';
import { balances, profitLoss, balanceSheet, accountLedger, cashAccounts, chart } from './ledger.js';
import { ApiError, oid, round2, startOfDay } from '../utils/helpers.js';

const col = (key, label, type = 'text') => ({ key, label, type });
const pct = (a, b) => (b ? round2((a / b) * 100) : 0);
const LIVE = { $nin: ['Draft', 'Cancelled'] };
const named = (p) => (p ? `${p.code} · ${p.name}` : '—');
const range = (q) => ({ from: q.from ? new Date(q.from) : undefined, to: q.to ? utcEnd(q.to) : undefined, project: q.project || undefined });
const utcEnd = (d) => {
  const e = new Date(d);
  e.setUTCHours(23, 59, 59, 999);
  return e;
};
const between = (q, f) => (q.from || q.to ? { [f]: { ...(q.from && { $gte: new Date(q.from) }), ...(q.to && { $lte: utcEnd(q.to) }) } } : {});
const inProject = (q) => (q.project ? { project: oid(q.project) } : {});
const PRJ = { path: 'project', select: 'name code' };
const sum = (rows, k) => round2(rows.reduce((s, r) => s + (Number(r[k]) || 0), 0));

const book = (kind) => async (q) => {
  const list = cashAccounts(await chart(), kind);
  const ids = q.account ? list.filter((a) => String(a._id) === q.account).map((a) => a._id) : list.map((a) => a._id);
  if (!ids.length) throw new ApiError(400, `Select a ${kind} account`);
  return ledgerRows(await accountLedger(ids, range(q)), ['Receipt', 'Payment'], q);
};
function ledgerRows({ opening, rows, closing }, [dr, cr], q) {
  const line = (narration, balance, date) => ({ date, narration, balance });
  return {
    columns: [col('date', 'Date', 'date'), col('code', 'Voucher'), col('source', 'Type'), col('party', 'Party'), col('against', 'Account'), col('narration', 'Details'), col('dr', dr, 'currency'), col('cr', cr, 'currency'), col('balance', 'Balance', 'currency')],
    rows: [line('Opening balance', opening, q.from), ...rows, line('Closing balance', closing, q.to)],
    totalKeys: ['dr', 'cr'],
  };
}

/** Statement of one supplier or client: bills on one side, payments and notes on the other. */
async function partyLedger(q, field, billType) {
  const id = q[field];
  if (!id) throw new ApiError(400, `Select a ${field}`);
  const [bills, pays, notes] = await Promise.all([
    Bill.find({ [field]: id, billType, status: LIVE }).lean(),
    Payment.find({ [field]: id }).lean(),
    Note.find({ [field]: id, status: 'Issued' }),
  ]);
  const all = [
    ...bills.map((b) => ({ date: b.billDate, code: b.code, type: b.kind || 'Bill', details: b.partyInvoiceNo || b.notes || '', bill: b.total, paid: 0 })),
    ...bills.filter((b) => b.tdsAmount).map((b) => ({ date: b.billDate, code: b.code, type: 'TDS deducted', details: `${b.tdsPercent}%`, bill: 0, paid: b.tdsAmount })),
    ...pays.map((p) => ({ date: p.date, code: p.code, type: p.category, details: [p.mode, p.reference].filter(Boolean).join(' · '), bill: 0, paid: p.amount })),
    ...notes.map((n) => ({ date: n.date, code: n.code, type: `${n.noteType} note`, details: n.reason, bill: n.reducesBill() ? 0 : n.total, paid: n.reducesBill() ? n.total : 0 })),
  ].sort((a, b) => a.date - b.date);
  let balance = 0;
  let opening = 0;
  const { from, to } = range(q);
  const rows = [];
  for (const r of all) {
    if (to && r.date > to) break;
    balance = round2(balance + r.bill - r.paid);
    if (from && r.date < from) opening = balance;
    else rows.push({ ...r, balance });
  }
  return {
    columns: [col('date', 'Date', 'date'), col('code', 'Document'), col('type', 'Type'), col('details', 'Details'), col('bill', 'Billed', 'currency'), col('paid', field === 'client' ? 'Received' : 'Paid / Adjusted', 'currency'), col('balance', 'Balance', 'currency')],
    rows: [...(from ? [{ date: from, type: 'Opening balance', balance: opening }] : []), ...rows],
    totalKeys: ['bill', 'paid'],
  };
}

async function stockSummary(q, bySite) {
  const [levels, materials, projects] = await Promise.all([stockLevels(), Material.find().sort('name').lean(), Project.find().select('name code').lean()]);
  const mat = new Map(materials.map((m) => [String(m._id), m]));
  const site = new Map(projects.map((p) => [String(p._id), named(p)]));
  site.set('warehouse', 'Main Warehouse');
  const rows = [];
  if (bySite) {
    for (const l of levels) {
      const m = mat.get(l.material);
      if (!m || !l.quantity || (q.project && l.location !== q.project)) continue;
      rows.push({ location: site.get(l.location) || '—', code: m.code, material: m.name, category: m.category, unit: m.unit, quantity: l.quantity, rate: m.rate, value: round2(l.quantity * (m.rate || 0)) });
    }
    rows.sort((a, b) => a.location.localeCompare(b.location) || a.material.localeCompare(b.material));
    return { columns: [col('location', 'Location'), col('code', 'Code'), col('material', 'Material'), col('category', 'Category'), col('unit', 'Unit'), col('quantity', 'Quantity', 'number'), col('rate', 'Rate', 'currency'), col('value', 'Value', 'currency')], rows, totalKeys: ['value'] };
  }
  const txns = await StockTxn.aggregate([{ $match: between(q, 'date') }, { $group: { _id: { m: '$material', t: '$type' }, qty: { $sum: '$quantity' } } }]);
  for (const m of materials) {
    const id = String(m._id);
    const moved = (types) => round2(txns.filter((t) => String(t._id.m) === id && types.includes(t._id.t)).reduce((s, t) => s + t.qty, 0));
    const quantity = round2(levels.filter((l) => l.material === id).reduce((s, l) => s + l.quantity, 0));
    rows.push({
      code: m.code, material: m.name, category: m.category, unit: m.unit, received: moved(['Receipt', 'Return', 'Adjustment In']), used: moved(['Consumption']),
      lost: moved(['Wastage', 'Damage', 'Adjustment Out', 'Purchase Return']), quantity, minStock: m.minStock, value: round2(quantity * (m.rate || 0)), status: quantity <= 0 ? 'Out of stock' : quantity < m.minStock ? 'Low' : 'OK',
    });
  }
  return { columns: [col('code', 'Code'), col('material', 'Material'), col('category', 'Category'), col('unit', 'Unit'), col('received', 'In', 'number'), col('used', 'Used', 'number'), col('lost', 'Wastage / Other out', 'number'), col('quantity', 'In Stock', 'number'), col('minStock', 'Minimum', 'number'), col('value', 'Value', 'currency'), col('status', 'Status', 'status')], rows, totalKeys: ['value'] };
}

const txnList = (types) => async (q) => {
  const p = q.project && oid(q.project);
  const rows = await StockTxn.find({ type: { $in: types }, ...between(q, 'date'), ...(p ? { $or: [{ fromProject: p }, { toProject: p }] } : {}) })
    .populate('material', 'name unit').populate('fromProject toProject', 'name code').sort('-date').lean();
  return {
    columns: [col('date', 'Date', 'date'), col('code', 'Voucher'), col('type', 'Type'), col('material', 'Material'), col('from', 'From'), col('to', 'To'), col('quantity', 'Quantity', 'number'), col('unit', 'Unit'), col('value', 'Value', 'currency'), col('remarks', 'Remarks')],
    rows: rows.map((t) => ({
      date: t.date, code: t.code, type: t.type, material: t.material?.name, unit: t.material?.unit, quantity: t.quantity, value: round2(t.quantity * (t.rate || 0)), remarks: t.remarks,
      from: OUT_TYPES.includes(t.type) ? (t.fromProject ? named(t.fromProject) : 'Main Warehouse') : '—', to: IN_TYPES.includes(t.type) ? (t.toProject ? named(t.toProject) : 'Main Warehouse') : '—',
    })),
    totalKeys: ['value'],
  };
};

const billList = (match, partyLabel) => async (q) => {
  const rows = await Bill.find({ ...match, ...between(q, 'billDate'), ...inProject(q), ...(q.vendor ? { vendor: q.vendor } : {}), ...(q.client ? { client: q.client } : {}) })
    .populate('client vendor subcontractor', 'name gstin').populate(PRJ).sort('-billDate').lean();
  return {
    columns: [col('date', 'Date', 'date'), col('code', 'Bill No'), col('kind', 'Type'), col('party', partyLabel), col('project', 'Project'), col('subtotal', 'Taxable', 'currency'), col('gst', 'GST', 'currency'), col('retention', 'Retention', 'currency'), col('total', 'Total', 'currency'), col('paid', 'Paid', 'currency'), col('balance', 'Balance', 'currency'), col('dueDate', 'Due', 'date'), col('status', 'Status', 'status')],
    rows: rows.map((b) => ({
      date: b.billDate, code: b.code, kind: b.kind || 'Tax Invoice', party: (b.client || b.vendor || b.subcontractor)?.name, project: named(b.project), subtotal: b.subtotal, gst: b.gstAmount, retention: b.retentionAmount,
      total: b.total, paid: b.paidAmount, balance: b.status === 'Cancelled' || b.kind === 'Proforma' ? 0 : b.balance, dueDate: b.dueDate, status: b.status,
    })),
    totalKeys: ['subtotal', 'gst', 'retention', 'total', 'paid', 'balance'],
  };
};

const payList = (match, partyLabel) => async (q) => {
  const rows = await Payment.find({ ...match, ...between(q, 'date'), ...inProject(q), ...(q.client ? { client: q.client } : {}) })
    .populate('client worker vendor subcontractor employee', 'name code').populate(PRJ).populate('bill', 'code').sort('-date').lean();
  return {
    columns: [col('date', 'Date', 'date'), col('code', 'Voucher'), col('party', partyLabel), col('category', 'Category'), col('project', 'Project'), col('bill', 'Against Bill'), col('mode', 'Mode'), col('reference', 'Reference'), col('advance', 'Advance Cut', 'currency'), col('amount', 'Amount', 'currency')],
    rows: rows.map((p) => ({ date: p.date, code: p.code, party: (p.client || p.worker || p.vendor || p.subcontractor || p.employee)?.name, category: p.category, project: named(p.project), bill: p.bill?.code || '—', mode: p.mode, reference: p.reference, advance: p.advanceAdjusted || 0, amount: p.amount })),
    totalKeys: ['advance', 'amount'],
  };
};

/** Monday of the week / first of the month, as a label for grouping. */
const bucket = (d, period) => {
  const x = new Date(d);
  if (period === 'monthly') return x.toISOString().slice(0, 7);
  if (period === 'weekly') {
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return `Week of ${x.toISOString().slice(0, 10)}`;
  }
  return x.toISOString().slice(0, 10);
};

const FINANCIAL = { group: 'Financial', module: 'accounts', filters: ['period'] };

export const EXTRA_REPORTS = {
  /* ---------------- Project ---------------- */
  'project-summary': {
    title: 'Project Summary', group: 'Project', filters: ['project', 'status'],
    async run(q) {
      const projects = await Project.find(q.project ? { _id: q.project } : {}).populate('client manager engineer', 'name').populate('branch', 'name').sort('code').lean();
      const fin = await projectFinancials(projects.map((p) => p._id));
      return {
        columns: [col('code', 'Code'), col('name', 'Project'), col('client', 'Client'), col('branch', 'Branch'), col('manager', 'Manager'), col('priority', 'Priority', 'status'), col('status', 'Status', 'status'), col('progress', 'Progress', 'progress'), col('contractValue', 'Contract Value', 'currency'), col('cost', 'Cost', 'currency'), col('billed', 'Billed', 'currency'), col('received', 'Received', 'currency')],
        rows: projects.map((p) => ({ code: p.code, name: p.name, client: p.client?.name, branch: p.branch?.name || '—', manager: p.manager?.name || '—', priority: p.priority, status: p.status, progress: p.progress, contractValue: p.contractValue, cost: finFor(fin, p._id).totalCost, billed: finFor(fin, p._id).billed, received: finFor(fin, p._id).received })),
        totalKeys: ['contractValue', 'cost', 'billed', 'received'],
      };
    },
  },
  'project-delay': {
    title: 'Project Delay Report', group: 'Project', filters: ['project'],
    async run(q) {
      const today = startOfDay();
      const [tasks, projects, milestones] = await Promise.all([
        Task.find({ ...inProject(q), $or: [{ status: { $ne: 'Done' }, dueDate: { $lt: today } }, { 'reschedules.0': { $exists: true } }] }).populate(PRJ).populate('assignedTo', 'name').sort('dueDate').lean(),
        Project.find({ ...(q.project ? { _id: q.project } : {}), status: { $in: ['Planning', 'Ongoing', 'On Hold'] }, endDate: { $lt: today } }).populate('manager', 'name').lean(),
        Milestone.find({ ...inProject(q), status: 'Pending', dueDate: { $lt: today } }).populate(PRJ).lean(),
      ]);
      const late = (d, done) => Math.max(0, Math.round(((done ? startOfDay(done) : today) - startOfDay(d)) / 864e5));
      return {
        columns: [col('type', 'Type'), col('project', 'Project'), col('item', 'Item'), col('owner', 'Responsible'), col('planned', 'First Planned', 'date'), col('due', 'Due', 'date'), col('days', 'Days Late', 'number'), col('revisions', 'Date Changes', 'number'), col('reason', 'Reason'), col('status', 'Status', 'status')],
        rows: [
          ...projects.map((p) => ({ type: 'Project', project: named(p), item: 'Project completion', owner: p.manager?.name, planned: p.endDate, due: p.endDate, days: late(p.endDate), revisions: 0, status: p.status })),
          ...milestones.map((m) => ({ type: 'Milestone', project: named(m.project), item: m.title, planned: m.dueDate, due: m.dueDate, days: late(m.dueDate), revisions: 0, status: m.status })),
          ...tasks.map((t) => {
            const first = t.reschedules?.[0]?.from || t.dueDate;
            return { type: 'Task', project: named(t.project), item: t.title, owner: t.assignedTo?.name || t.team, planned: first, due: t.dueDate, days: first ? late(first, t.status === 'Done' ? t.completedAt || t.dueDate : null) : 0, revisions: t.reschedules?.length || 0, reason: t.delayReason, status: t.status };
          }),
        ],
      };
    },
  },

  /* ---------------- Financial ---------------- */
  'trial-balance': {
    title: 'Trial Balance', ...FINANCIAL,
    async run(q) {
      const rows = (await balances(range(q))).filter((b) => b.opening || b.dr || b.cr);
      return {
        columns: [col('code', 'Code'), col('name', 'Account'), col('type', 'Type'), col('opening', 'Opening (Dr +)', 'currency'), col('dr', 'Debit', 'currency'), col('cr', 'Credit', 'currency'), col('closingDr', 'Closing Dr', 'currency'), col('closingCr', 'Closing Cr', 'currency')],
        rows: rows.map((b) => ({ code: b.account.code, name: b.account.name, type: b.account.type, opening: b.opening, dr: b.dr, cr: b.cr, closingDr: Math.max(b.closing, 0), closingCr: Math.max(-b.closing, 0) })),
        totalKeys: ['opening', 'dr', 'cr', 'closingDr', 'closingCr'],
      };
    },
  },
  'profit-loss-statement': {
    title: 'Profit & Loss Statement', ...FINANCIAL, filters: ['period', 'project'],
    async run(q) {
      const p = await profitLoss(range(q));
      const line = (section) => (r) => ({ section, account: r.account.name, amount: r.amount });
      return {
        columns: [col('section', 'Section'), col('account', 'Account'), col('amount', 'Amount', 'currency')],
        rows: [
          ...p.income.map(line('Income')), { section: 'Income', account: 'Total income', amount: p.totalIncome, bold: true },
          ...p.expense.filter((r) => r.account.group !== 'Indirect Expenses').map(line('Direct cost')), { section: 'Direct cost', account: 'Gross profit', amount: p.grossProfit, bold: true },
          ...p.expense.filter((r) => r.account.group === 'Indirect Expenses').map(line('Indirect expense')), { section: 'Result', account: p.netProfit < 0 ? 'Net loss' : 'Net profit', amount: p.netProfit, bold: true },
        ],
      };
    },
  },
  'balance-sheet': {
    title: 'Balance Sheet', ...FINANCIAL, filters: ['to'],
    async run(q) {
      const b = await balanceSheet(range(q).to);
      const line = (section) => (r) => ({ section, account: r.account.name, amount: r.amount });
      return {
        columns: [col('section', 'Section'), col('account', 'Account'), col('amount', 'Amount', 'currency')],
        rows: [
          ...b.assets.map(line('Assets')), { section: 'Assets', account: 'Total assets', amount: b.totalAssets, bold: true },
          ...b.liabilities.map(line('Liabilities')), ...b.equity.map(line('Equity')), { section: 'Equity', account: 'Profit / loss to date', amount: b.profit },
          { section: 'Liabilities & equity', account: 'Total liabilities & equity', amount: b.totalLiabilities, bold: true },
        ],
      };
    },
  },
  'cash-flow': {
    title: 'Cash Flow Statement', ...FINANCIAL, filters: ['period', 'project'],
    async run(q) {
      const list = await chart();
      const { opening, rows, closing } = await accountLedger(cashAccounts(list).map((a) => a._id), range(q));
      const map = new Map();
      for (const r of rows) {
        if (r.against === 'Transfer') continue; // cash to bank and back
        const g = map.get(r.against) || { item: r.against, inflow: 0, outflow: 0 };
        g.inflow += r.dr;
        g.outflow += r.cr;
        map.set(r.against, g);
      }
      const items = [...map.values()].map((g) => ({ ...g, inflow: round2(g.inflow), outflow: round2(g.outflow), net: round2(g.inflow - g.outflow) })).sort((a, b) => b.net - a.net);
      return {
        columns: [col('item', 'Particulars'), col('inflow', 'Cash In', 'currency'), col('outflow', 'Cash Out', 'currency'), col('net', 'Net', 'currency')],
        rows: [{ item: 'Opening cash & bank', net: opening, bold: true }, ...items, { item: 'Closing cash & bank', net: closing, bold: true }],
        totalKeys: ['inflow', 'outflow'],
      };
    },
  },
  'cash-book': { title: 'Cash Book', ...FINANCIAL, filters: ['period', 'cashAccount'], run: book('cash') },
  'bank-book': { title: 'Bank Book', ...FINANCIAL, filters: ['period', 'bankAccount'], run: book('bank') },
  'general-ledger': {
    title: 'General Ledger', ...FINANCIAL, filters: ['period', 'account', 'project'], needs: 'account',
    async run(q) {
      if (!q.account) throw new ApiError(400, 'Select an account');
      return ledgerRows(await accountLedger([q.account], range(q)), ['Debit', 'Credit'], q);
    },
  },
  gst: {
    title: 'GST Report', group: 'Billing', module: 'bills', filters: ['period', 'project'],
    async run(q) {
      const [bills, notes] = await Promise.all([
        Bill.find({ status: LIVE, ...between(q, 'billDate'), ...inProject(q) }).populate('client vendor subcontractor', 'name gstin').sort('billDate').lean(),
        Note.find({ status: 'Issued', ...between(q, 'date'), ...inProject(q) }).populate('client vendor subcontractor', 'name gstin').sort('date').lean(),
      ]);
      const row = (d, client, type, sign) => {
        const p = d.client || d.vendor || d.subcontractor;
        const gst = round2(sign * (d.gstAmount || 0));
        return { date: d.billDate || d.date, code: d.partyInvoiceNo || d.code, type, party: p?.name, gstin: p?.gstin || '—', rate: d.gstPercent, taxable: round2(sign * d.subtotal), output: client ? gst : 0, input: client ? 0 : gst };
      };
      const rows = [
        ...bills.filter((b) => b.gstAmount).map((b) => row(b, b.billType === 'Client', b.billType === 'Client' ? 'Sales' : 'Purchase', 1)),
        ...notes.filter((n) => n.gstAmount).map((n) => row(n, n.billType === 'Client', `${n.noteType} note`, (n.billType === 'Client') === (n.noteType === 'Credit') ? -1 : 1)),
      ];
      const net = round2(sum(rows, 'output') - sum(rows, 'input'));
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'Invoice'), col('type', 'Type'), col('party', 'Party'), col('gstin', 'GSTIN'), col('rate', 'GST %', 'number'), col('taxable', 'Taxable', 'currency'), col('output', 'Output GST', 'currency'), col('input', 'Input GST', 'currency')],
        rows, totalKeys: ['output', 'input'], note: net >= 0 ? `GST payable: ₹${net.toLocaleString('en-IN')}` : `Input credit carried forward: ₹${(-net).toLocaleString('en-IN')}`,
      };
    },
  },
  tds: {
    title: 'TDS Report', group: 'Billing', module: 'bills', filters: ['period', 'project'],
    async run(q) {
      const rows = await Bill.find({ status: LIVE, tdsAmount: { $gt: 0 }, ...between(q, 'billDate'), ...inProject(q) }).populate('client vendor', 'name').populate('subcontractor', 'name pan').sort('billDate').lean();
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'Bill'), col('party', 'Party'), col('pan', 'PAN'), col('taxable', 'Taxable', 'currency'), col('rate', 'TDS %', 'number'), col('payable', 'TDS Payable (deducted by us)', 'currency'), col('receivable', 'TDS Receivable (deducted by client)', 'currency')],
        rows: rows.map((b) => ({ date: b.billDate, code: b.code, party: (b.client || b.vendor || b.subcontractor)?.name, pan: b.subcontractor?.pan || '—', taxable: b.subtotal, rate: b.tdsPercent, payable: b.billType === 'Client' ? 0 : b.tdsAmount, receivable: b.billType === 'Client' ? b.tdsAmount : 0 })),
        totalKeys: ['taxable', 'payable', 'receivable'],
      };
    },
  },

  /* ---------------- Material ---------------- */
  'stock-summary': { title: 'Stock Summary', group: 'Material', module: 'stock', filters: ['period'], run: (q) => stockSummary(q, false) },
  'stock-by-site': { title: 'Site-wise Stock', group: 'Material', module: 'stock', filters: ['project'], run: (q) => stockSummary(q, true) },
  'stock-ledger': {
    title: 'Stock Ledger', group: 'Material', module: 'stock', filters: ['period', 'material', 'project'], needs: 'material',
    async run(q) {
      if (!q.material) throw new ApiError(400, 'Select a material');
      const txns = await StockTxn.find({ material: q.material, ...(q.to ? { date: { $lte: utcEnd(q.to) } } : {}) }).populate('fromProject toProject', 'name code').populate('purchaseOrder', 'code').sort('date createdAt').lean();
      const from = q.from && new Date(q.from);
      let bal = 0;
      let opening = 0;
      const rows = [];
      const here = (p) => !q.project || String(p?._id || '') === q.project;
      for (const t of txns) {
        const inQty = IN_TYPES.includes(t.type) && here(t.toProject) ? t.quantity : 0;
        const outQty = OUT_TYPES.includes(t.type) && here(t.fromProject) ? t.quantity : 0;
        if (!inQty && !outQty) continue;
        bal = round2(bal + inQty - outQty);
        if (from && t.date < from) {
          opening = bal;
          continue;
        }
        const loc = (p) => (p ? named(p) : 'Main Warehouse');
        rows.push({ date: t.date, code: t.code, type: t.type, location: t.type === 'Transfer' ? `${loc(t.fromProject)} → ${loc(t.toProject)}` : loc(IN_TYPES.includes(t.type) ? t.toProject : t.fromProject), reference: t.purchaseOrder?.code || t.remarks, batch: t.batchNo, in: inQty, out: outQty, balance: bal });
      }
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'Voucher'), col('type', 'Type'), col('location', 'Location'), col('reference', 'Reference'), col('batch', 'Batch'), col('in', 'In', 'number'), col('out', 'Out', 'number'), col('balance', 'Balance', 'number')],
        rows: [...(from ? [{ date: from, type: 'Opening stock', balance: opening }] : []), ...rows], totalKeys: ['in', 'out'],
      };
    },
  },
  'material-transfer': { title: 'Material Transfer Report', group: 'Material', module: 'stock', filters: ['period', 'project'], run: txnList(['Transfer']) },
  'stock-adjustments': { title: 'Damage & Adjustment Report', group: 'Material', module: 'stock', filters: ['period', 'project'], run: txnList(['Damage', 'Wastage', 'Adjustment In', 'Adjustment Out']) },

  /* ---------------- Purchase ---------------- */
  'purchase-invoices': { title: 'Purchase Invoice Register', group: 'Purchase', module: 'bills', filters: ['period', 'project', 'vendor', 'status'], run: billList({ billType: 'Vendor' }, 'Supplier') },
  'supplier-ledger': { title: 'Supplier Ledger', group: 'Purchase', module: 'bills', filters: ['period', 'vendor'], needs: 'vendor', run: (q) => partyLedger(q, 'vendor', 'Vendor') },
  'purchase-return': { title: 'Purchase Return Report', group: 'Purchase', module: 'purchaseOrders', filters: ['period', 'project'], run: txnList(['Purchase Return']) },

  /* ---------------- Labour ---------------- */
  'attendance-register': {
    title: 'Labour Attendance Register', group: 'Labour', module: 'attendance', filters: ['period', 'project', 'status'],
    async run(q) {
      const rows = await Attendance.find({ ...between(q, 'date'), ...inProject(q) }).populate('worker', 'name code trade group').populate(PRJ).sort('-date').limit(20000).lean();
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'Code'), col('worker', 'Worker'), col('trade', 'Trade'), col('group', 'Group'), col('project', 'Site'), col('status', 'Status', 'status'), col('ot', 'OT Hrs', 'number'), col('wage', 'Wage', 'currency')],
        rows: rows.map((a) => ({ date: a.date, code: a.worker?.code, worker: a.worker?.name, trade: a.worker?.trade, group: a.worker?.group || '—', project: named(a.project), status: a.status, ot: a.otHours, wage: a.wage })),
        totalKeys: ['ot', 'wage'],
      };
    },
  },
  'wage-register': {
    title: 'Wage Register', group: 'Labour', module: 'attendance', filters: ['period', 'project', 'every'],
    async run(q) {
      const list = await Attendance.find({ ...between(q, 'date'), ...inProject(q) }).populate('worker', 'name code trade').lean();
      const map = new Map();
      for (const a of list) {
        const period = bucket(a.date, q.every || 'monthly');
        const k = `${period}|${a.worker?._id}`;
        const g = map.get(k) || { period, code: a.worker?.code, worker: a.worker?.name, trade: a.worker?.trade, days: 0, ot: 0, wage: 0, paid: 0 };
        g.days += a.status === 'Present' ? 1 : a.status === 'Half Day' ? 0.5 : 0;
        g.ot += a.otHours || 0;
        g.wage = round2(g.wage + a.wage);
        if (a.payment) g.paid = round2(g.paid + a.wage);
        map.set(k, g);
      }
      return {
        columns: [col('period', 'Period'), col('code', 'Code'), col('worker', 'Worker'), col('trade', 'Trade'), col('days', 'Days', 'number'), col('ot', 'OT Hrs', 'number'), col('wage', 'Wages', 'currency'), col('paid', 'Settled', 'currency'), col('due', 'Due', 'currency')],
        rows: [...map.values()].map((g) => ({ ...g, due: round2(g.wage - g.paid) })).sort((a, b) => b.period.localeCompare(a.period) || (a.worker || '').localeCompare(b.worker || '')),
        totalKeys: ['days', 'ot', 'wage', 'paid', 'due'],
      };
    },
  },
  'labour-payment': { title: 'Labour Payment Report', group: 'Labour', module: 'payments', filters: ['period', 'project'], run: payList({ category: { $in: ['Labour Wages', 'Labour Advance'] } }, 'Worker') },

  /* ---------------- Billing ---------------- */
  'invoice-register': { title: 'Invoice Register', group: 'Billing', module: 'bills', filters: ['period', 'project', 'client', 'status'], run: billList({ billType: 'Client' }, 'Client') },
  'ra-bills': { title: 'RA Bill Report', group: 'Billing', module: 'bills', filters: ['period', 'project', 'status'], run: billList({ $or: [{ kind: 'Running Account' }, { measurement: { $ne: null } }] }, 'Party') },
  'client-ledger': { title: 'Client Ledger', group: 'Billing', module: 'bills', filters: ['period', 'client'], needs: 'client', run: (q) => partyLedger(q, 'client', 'Client') },
  collection: { title: 'Collection Report', group: 'Billing', module: 'payments', filters: ['period', 'project', 'client'], run: payList({ direction: 'In' }, 'Client') },

  /* ---------------- Site ---------------- */
  'site-progress': {
    title: 'Site Progress (Daily / Weekly / Monthly)', group: 'Site', module: 'dailyReports', filters: ['period', 'project', 'site', 'every'],
    async run(q) {
      const list = await DailyReport.find({ ...between(q, 'date'), ...inProject(q), ...(q.site ? { site: q.site } : {}) }).populate(PRJ).populate('site', 'name').sort('date').lean();
      const map = new Map();
      for (const r of list) {
        const period = bucket(r.date, q.every || 'daily');
        const k = `${period}|${r.project?._id}|${r.site?._id || ''}`;
        const g = map.get(k) || { period, project: named(r.project), site: r.site?.name || '—', reports: 0, labour: 0, work: [], issues: [], progress: null };
        g.reports += 1;
        g.labour += r.labourCount || 0;
        if (r.workDone) g.work.push(r.workDone);
        for (const w of r.workItems || []) if (w.completed) g.work.push(`${w.description}: ${w.completed} ${w.unit || ''}`);
        if (r.issues) g.issues.push(r.issues);
        if (r.delayReason) g.issues.push(`Delay: ${r.delayReason}`);
        if (r.progress != null) g.progress = r.progress;
        map.set(k, g);
      }
      return {
        columns: [col('period', 'Period'), col('project', 'Project'), col('site', 'Site'), col('reports', 'Reports', 'number'), col('labour', 'Labour (man-days)', 'number'), col('work', 'Work Done'), col('issues', 'Issues / Delays'), col('progress', 'Progress', 'progress')],
        rows: [...map.values()].map((g) => ({ ...g, work: g.work.join('; '), issues: g.issues.join('; ') })).sort((a, b) => b.period.localeCompare(a.period)),
        totalKeys: ['reports', 'labour'],
      };
    },
  },
  'site-expenses': {
    title: 'Site Expense Report', group: 'Site', module: 'expenses', filters: ['period', 'project', 'site', 'status'],
    async run(q) {
      const rows = await Expense.find({ ...between(q, 'date'), ...inProject(q), ...(q.site ? { site: q.site } : {}) }).populate(PRJ).populate('site recordedBy', 'name').sort('-date').lean();
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'Voucher'), col('category', 'Category'), col('description', 'Description'), col('project', 'Project'), col('site', 'Site'), col('paidTo', 'Paid To'), col('mode', 'Mode'), col('by', 'Recorded By'), col('status', 'Status', 'status'), col('amount', 'Amount', 'currency')],
        rows: rows.map((e) => ({ date: e.date, code: e.code, category: e.category, description: e.description, project: named(e.project), site: e.site?.name || '—', paidTo: e.paidTo, mode: e.mode, by: e.recordedBy?.name, status: e.approvalStatus || 'Approved', amount: e.amount })),
        totalKeys: ['amount'],
      };
    },
  },
  'site-labour': {
    title: 'Site-wise Labour Report', group: 'Site', module: 'attendance', filters: ['period', 'project'],
    async run(q) {
      const rows = await Attendance.aggregate([
        { $match: { ...between(q, 'date'), ...inProject(q), status: { $ne: 'Absent' } } },
        { $lookup: { from: 'workers', localField: 'worker', foreignField: '_id', as: 'w' } },
        { $group: { _id: { p: '$project', t: { $arrayElemAt: ['$w.trade', 0] } }, days: { $sum: { $cond: [{ $eq: ['$status', 'Half Day'] }, 0.5, 1] } }, workers: { $addToSet: '$worker' }, ot: { $sum: '$otHours' }, wage: { $sum: '$wage' } } },
      ]);
      const p = new Map((await Project.find({ _id: { $in: rows.map((r) => r._id.p) } }).select('name code').lean()).map((x) => [String(x._id), named(x)]));
      return {
        columns: [col('project', 'Site'), col('trade', 'Trade'), col('workers', 'Workers', 'number'), col('days', 'Man-days', 'number'), col('ot', 'OT Hrs', 'number'), col('wage', 'Wages', 'currency')],
        rows: rows.map((r) => ({ project: p.get(String(r._id.p)) || '—', trade: r._id.t || '—', workers: r.workers.length, days: r.days, ot: r.ot, wage: round2(r.wage) })).sort((a, b) => a.project.localeCompare(b.project)),
        totalKeys: ['days', 'ot', 'wage'],
      };
    },
  },
  expenses: {
    title: 'Expense Summary by Category', group: 'Site', module: 'expenses', filters: ['period', 'project'],
    async run(q) {
      const rows = await Expense.aggregate([{ $match: { ...between(q, 'date'), ...inProject(q), ...COUNTED_EXPENSE } }, { $group: { _id: '$category', n: { $sum: 1 }, amount: { $sum: '$amount' } } }, { $sort: { amount: -1 } }]);
      const total = rows.reduce((s, r) => s + r.amount, 0);
      return { columns: [col('category', 'Category'), col('count', 'Entries', 'number'), col('amount', 'Amount', 'currency'), col('share', 'Share %', 'percent')], rows: rows.map((r) => ({ category: r._id, count: r.n, amount: round2(r.amount), share: pct(r.amount, total) })), totalKeys: ['count', 'amount'] };
    },
  },

  /* ---------------- Equipment, quality, safety ---------------- */
  equipment: {
    title: 'Equipment Usage & Cost', group: 'Equipment', module: 'equipment', filters: ['period', 'project'],
    async run(q) {
      const [list, logs] = await Promise.all([
        Equipment.find().populate('currentProject', 'name code').sort('name').lean(),
        EquipmentLog.aggregate([{ $match: { ...between(q, 'date'), ...inProject(q) } }, { $group: { _id: { e: '$equipment', t: '$type' }, hours: { $sum: '$hours' }, litres: { $sum: '$fuelLitres' }, cost: { $sum: '$cost' } } }]),
      ]);
      const get = (e, t, k) => round2(logs.find((l) => String(l._id.e) === String(e._id) && l._id.t === t)?.[k] || 0);
      return {
        columns: [col('code', 'Code'), col('name', 'Equipment'), col('ownership', 'Ownership'), col('location', 'Now At'), col('hours', 'Hours', 'number'), col('litres', 'Fuel (L)', 'number'), col('fuel', 'Fuel Cost', 'currency'), col('service', 'Maintenance & Repair', 'currency'), col('rent', 'Rent', 'currency'), col('total', 'Total Cost', 'currency'), col('perHour', 'Cost / Hour', 'currency'), col('status', 'Status', 'status')],
        rows: list.map((e) => {
          const hours = get(e, 'Usage', 'hours');
          const fuel = get(e, 'Fuel', 'cost');
          const service = round2(get(e, 'Maintenance', 'cost') + get(e, 'Repair', 'cost'));
          const rent = get(e, 'Rental', 'cost');
          const total = round2(fuel + service + rent);
          return { code: e.code, name: e.name, ownership: e.ownership, location: e.currentProject ? named(e.currentProject) : 'Yard', hours, litres: get(e, 'Fuel', 'litres'), fuel, service, rent, total, perHour: hours ? round2(total / hours) : 0, status: e.status };
        }),
        totalKeys: ['hours', 'litres', 'fuel', 'service', 'rent', 'total'],
      };
    },
  },
  quality: {
    title: 'Quality Report', group: 'Quality & Safety', module: 'quality', filters: ['period', 'project', 'status'],
    async run(q) {
      const [ins, ncrs] = await Promise.all([
        Inspection.find({ ...between(q, 'date'), ...inProject(q) }).populate(PRJ).populate('inspector', 'name').sort('-date').lean(),
        Ncr.find({ ...between(q, 'createdAt'), ...inProject(q) }).populate(PRJ).populate('assignedTo', 'name').sort('-createdAt').lean(),
      ]);
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'No'), col('type', 'Type'), col('title', 'Title'), col('project', 'Project'), col('person', 'Inspector / Assigned'), col('result', 'Result', 'status'), col('status', 'Status', 'status')],
        rows: [
          ...ins.map((i) => ({ date: i.date, code: i.code, type: `${i.type} inspection`, title: i.title, project: named(i.project), person: i.inspector?.name, result: i.result, status: i.status })),
          ...ncrs.map((n) => ({ date: n.createdAt, code: n.code, type: n.type, title: n.title, project: named(n.project), person: n.assignedTo?.name, result: n.severity, status: n.status })),
        ],
      };
    },
  },
  safety: {
    title: 'Safety Incident Report', group: 'Quality & Safety', module: 'safety', filters: ['period', 'project', 'status'],
    async run(q) {
      const rows = await SafetyIncident.find({ ...between(q, 'date'), ...inProject(q) }).populate(PRJ).populate('worker', 'name').sort('-date').lean();
      return {
        columns: [col('date', 'Date', 'date'), col('code', 'No'), col('type', 'Type'), col('severity', 'Severity', 'status'), col('title', 'Title'), col('project', 'Project'), col('person', 'Person'), col('lostDays', 'Lost Days', 'number'), col('penalty', 'Penalty', 'currency'), col('action', 'Action Taken'), col('status', 'Status', 'status')],
        rows: rows.map((i) => ({ date: i.date, code: i.code, type: i.type, severity: i.severity, title: i.title, project: named(i.project), person: i.worker?.name || i.personName, lostDays: i.lostDays, penalty: i.penalty, action: i.action, status: i.status })),
        totalKeys: ['lostDays', 'penalty'],
      };
    },
  },
};
