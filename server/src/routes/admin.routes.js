/* Company structure, roles, approvals, audit trail, integrations, backup and import */
import express from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { crud } from '../utils/crud.js';
import { guard, allowRoles } from '../middleware/auth.js';
import { isSuperAdmin, hasPermission, defaultPermission, PERMISSIONS, ACTIONS, ROLES, EXTERNAL_ROLES } from '../config/permissions.js';
import { currentTenant } from '../tenancy.js';
import { approvalLevels } from '../services/approval.js';
import { sendMail, sendWhatsApp } from '../services/messaging.js';
import * as M from '../models/index.js';
import { Counter } from '../models/plugins.js';
import { ApiError, isValidId } from '../utils/helpers.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });
const superOnly = (req, res, next) => (isSuperAdmin(req.user.role) ? next() : res.status(403).json({ message: 'Only a Super Admin can do this' }));

/* ---------------- Branches & departments ---------------- */
router.use('/branches', guard('company'), crud(M.Branch, {
  populate: [P('manager', 'name')], search: ['name', 'code', 'city'], filters: ['active'], sort: 'name',
  beforeDelete: async (d) => {
    if ((await M.Project.exists({ branch: d._id })) || (await M.Employee.exists({ branch: d._id }))) throw new ApiError(400, 'Branch is in use. Mark it inactive instead.');
  },
}));
router.use('/departments', guard('company'), crud(M.Department, {
  populate: [P('branch'), P('head')], search: ['name', 'code'], filters: ['branch', 'active'], sort: 'name',
  beforeDelete: async (d) => {
    if (await M.Employee.exists({ department: d.name })) throw new ApiError(400, 'Employees belong to this department. Mark it inactive instead.');
  },
}));

/* ---------------- Roles & permissions ---------------- */
router.get('/roles', superOnly, async (_req, res) => {
  const saved = new Map((await M.RolePermission.find().lean()).map((r) => [r.role, r.modules || {}]));
  res.json({
    modules: Object.keys(PERMISSIONS), actions: ACTIONS, external: EXTERNAL_ROLES,
    roles: ROLES.filter((r) => !isSuperAdmin(r)).map((role) => ({
      role,
      custom: saved.has(role),
      permissions: Object.fromEntries(Object.keys(PERMISSIONS).map((m) => [m, Object.fromEntries(ACTIONS.map((a) => [a, saved.get(role)?.[m]?.[a] ?? defaultPermission(role, m, a)]))])),
    })),
  });
});
router.put('/roles/:role', superOnly, async (req, res) => {
  const { role } = req.params;
  if (!ROLES.includes(role) || isSuperAdmin(role)) throw new ApiError(400, 'This role cannot be changed');
  req.module = 'roles';
  // Only the differences are stored, so later changes to the defaults still reach this role
  const modules = {};
  for (const m of Object.keys(PERMISSIONS)) {
    for (const a of ACTIONS) {
      const v = req.body?.permissions?.[m]?.[a];
      if (typeof v !== 'boolean') continue;
      const view = req.body.permissions[m].view !== false;
      const value = a === 'view' ? v : v && view; // nothing works without view
      if (value && EXTERNAL_ROLES.includes(role) && !defaultPermission(role, m, a)) throw new ApiError(400, `${role} logins cannot be given ${a} access to ${m}`);
      if (value !== defaultPermission(role, m, a)) (modules[m] ||= {})[a] = value;
    }
  }
  if (Object.keys(modules).length) await M.RolePermission.findOneAndUpdate({ role }, { $set: { modules } }, { upsert: true });
  else await M.RolePermission.deleteOne({ role });
  res.json({ name: role, message: 'Saved' });
});

/* ---------------- Approval workflow ---------------- */
router.use('/approval-rules', allowRoles(), (req, _res, next) => {
  req.module = 'approvalRules';
  next();
}, crud(M.ApprovalRule, { filters: ['module', 'active'], sort: 'module level' }));

const INBOX = [
  { module: 'purchaseOrders', label: 'Purchase order', Model: M.PurchaseOrder, filter: { status: 'Draft' }, populate: [P('vendor'), P('project'), P('createdBy', 'name')], url: '/purchase-orders', link: (d) => `/purchase/orders/${d._id}`, amount: (d) => d.total, title: (d) => d.vendor?.name, by: 'createdBy' },
  { module: 'materialRequests', label: 'Material request', Model: M.MaterialRequest, filter: { status: 'Pending' }, populate: [P('project'), P('requestedBy', 'name')], url: '/material-requests', link: () => '/inventory/requests', title: (d) => `${d.items.length} item(s) · ${d.priority}`, by: 'requestedBy' },
  { module: 'expenses', label: 'Expense', Model: M.Expense, filter: { approvalStatus: 'Pending' }, populate: [P('project'), P('recordedBy', 'name')], url: '/expenses', link: () => '/finance/expenses', amount: (d) => d.amount, title: (d) => `${d.category} · ${d.description}`, by: 'recordedBy' },
  { module: 'boq', label: 'BOQ', Model: M.Boq, filter: { status: 'Submitted' }, populate: [P('project'), P('client')], url: '/boq', link: () => '/boq', amount: (d) => d.grandTotal, title: (d) => d.title },
  { module: 'bills', label: 'Bill', Model: M.Bill, filter: { status: 'Draft', kind: { $ne: 'Proforma' } }, populate: [P('project'), P('client'), P('vendor'), P('subcontractor')], url: '/bills', link: (d) => `/finance/bills/${d._id}`, amount: (d) => d.total, title: (d) => `${d.billType} · ${d.client?.name || d.vendor?.name || d.subcontractor?.name || ''}`, onlyWithRules: true },
  { module: 'documents', label: 'Document', Model: M.Document, filter: { approvalStatus: 'Pending' }, populate: [P('project'), P('uploadedBy', 'name')], url: '/documents', link: () => '/documents', title: (d) => `${d.title} (v${d.version || 1})`, by: 'uploadedBy' },
  { module: 'dailyReports', label: 'Daily report', Model: M.DailyReport, filter: { status: 'Submitted' }, populate: [P('project'), P('submittedBy', 'name')], url: '/daily-reports', link: (d) => `/daily-reports/${d._id}`, title: (d) => (d.workDone || '').slice(0, 80), by: 'submittedBy' },
  { module: 'quality', label: 'Inspection', Model: M.Inspection, filter: { status: 'Completed' }, populate: [P('project'), P('createdBy', 'name')], url: '/inspections', link: () => '/quality/inspections', title: (d) => `${d.title} · ${d.result}`, by: 'createdBy' },
  { module: 'siteRecords', label: 'Handover', Model: M.Handover, filter: { status: 'Pending' }, populate: [P('project'), P('createdBy', 'name')], url: '/handovers', link: () => '/sites/handovers', title: (d) => d.type, by: 'createdBy' },
];

/** Everything waiting for the logged-in user's approval, level by level. */
export async function pendingApprovals(user) {
  const lists = await Promise.all(INBOX.filter((x) => hasPermission(user.role, x.module, 'approve')).map(async (x) => {
    const docs = await x.Model.find(x.filter).populate(x.populate).sort('createdAt').limit(100).lean();
    const out = [];
    for (const d of docs) {
      const levels = await approvalLevels(x.module, x.amount?.(d) || 0);
      const next = levels[d.approvals?.length || 0];
      if (x.onlyWithRules && !levels.length) continue;
      if (next && !isSuperAdmin(user.role) && !next.roles.includes(user.role)) continue;
      out.push({
        _id: d._id, module: x.module, label: x.label, code: d.code, title: x.title(d), amount: x.amount?.(d), project: d.project,
        by: x.by && d[x.by]?.name, createdAt: d.createdAt, link: x.link(d), url: `${x.url}/${d._id}`,
        level: next?.level, levels: levels.length, approvals: d.approvals || [],
      });
    }
    return out;
  }));
  return lists.flat().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}
router.get('/approvals', guard('approvals'), async (req, res) => {
  const items = await pendingApprovals(req.user);
  res.json({ items, total: items.length });
});

/* ---------------- Audit trail ---------------- */
router.use('/audit', (req, res, next) => (req.method === 'GET' ? next() : res.status(405).json({ message: 'The audit trail cannot be changed' })));
// History of one record: any staff member who can see that module
router.get('/audit/record/:id', async (req, res) => {
  if (EXTERNAL_ROLES.includes(req.user.role)) throw new ApiError(403, 'Access denied');
  const rows = await M.AuditLog.find({ recordId: String(req.params.id) }).sort('-createdAt').limit(200).lean();
  res.json({ items: rows.filter((r) => hasPermission(req.user.role, r.module in PERMISSIONS ? r.module : 'audit')).map(({ ip, ...r }) => r) });
});
router.use('/audit', guard('audit'), crud(M.AuditLog, { search: ['userName', 'record', 'action'], filters: ['module', 'user', 'action', 'role'], dateField: 'createdAt', sort: '-createdAt' }));

/* ---------------- E-mail & WhatsApp ---------------- */
const secrets = () => M.Integration.findOne().select('+smtpPass +waToken').lean();
const publicView = ({ smtpPass, waToken, tenant, ...c } = {}) => ({ ...c, hasSmtpPass: !!smtpPass, hasWaToken: !!waToken });

router.get('/integrations', allowRoles(), async (_req, res) => res.json(publicView((await secrets()) || {})));
router.put('/integrations', allowRoles(), async (req, res) => {
  const b = req.body || {};
  const set = {};
  for (const k of ['smtpHost', 'smtpPort', 'smtpUser', 'fromEmail', 'emailAlerts', 'waPhoneId']) if (b[k] !== undefined) set[k] = b[k];
  for (const k of ['smtpPass', 'waToken']) if (b[k]) set[k] = String(b[k]); // blank = keep the saved one
  req.module = 'integrations';
  await M.Integration.findOneAndUpdate({ key: 'main' }, { $set: set }, { upsert: true, runValidators: true });
  res.json(publicView(await secrets()));
});

/** What a user may send. External logins cannot use the company's accounts. */
const canSend = (req, _res, next) => next(EXTERNAL_ROLES.includes(req.user.role) ? new ApiError(403, 'Access denied') : undefined);
router.get('/messages/channels', canSend, async (_req, res) => {
  const c = await secrets();
  res.json({ email: !!c?.smtpHost, whatsapp: !!(c?.waPhoneId && c?.waToken) });
});
router.post('/messages/email', canSend, async (req, res) => {
  const { to, subject, text } = req.body || {};
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to || '')) throw new ApiError(400, 'Enter one valid e-mail address');
  if (!subject || !text) throw new ApiError(400, 'Subject and message are required');
  await sendMail(await secrets(), { to, subject: String(subject).slice(0, 200), text: String(text).slice(0, 20000) });
  req.module = 'messages';
  res.json({ message: 'E-mail sent', title: `E-mail to ${to}` });
});
router.post('/messages/whatsapp', canSend, async (req, res) => {
  const { to, text } = req.body || {};
  if (!to || !text) throw new ApiError(400, 'Phone number and message are required');
  await sendWhatsApp(await secrets(), { to, text: String(text).slice(0, 4000) });
  req.module = 'messages';
  res.json({ message: 'WhatsApp message sent', title: `WhatsApp to ${to}` });
});

/* ---------------- Backup & restore (Super Admin) ---------------- */
const { EJSON } = mongoose.mongo.BSON;
const NOT_IN_BACKUP = new Set(['User', 'Integration']); // logins and passwords never leave the server
const backupModels = () => Object.values(mongoose.models).filter((m) => !m.schema.options.skipTenant && m.schema.path('tenant') && !NOT_IN_BACKUP.has(m.modelName));

router.get('/data/backup', superOnly, async (req, res) => {
  const tenant = currentTenant();
  const collections = {};
  for (const m of backupModels()) {
    const docs = await m.collection.find({ tenant }).toArray();
    if (docs.length) collections[m.modelName] = docs;
  }
  const counters = await Counter.find({ _id: { $regex: `^${tenant}:` } }).lean();
  await M.AuditLog.create({ user: req.user._id, userName: req.user.name, role: req.user.role, action: 'Backup downloaded', module: 'dataTools' });
  res.setHeader('Content-Disposition', `attachment; filename="backup-${req.tenant.code}-${new Date().toISOString().slice(0, 10)}.json"`);
  res.type('application/json').send(EJSON.stringify({ app: 'unizova', version: 1, tenant, createdAt: new Date(), counters, collections }, { relaxed: false }));
});

const memory = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024, files: 1 } });
router.post('/data/restore', superOnly, memory.single('file'), async (req, res) => {
  const tenant = currentTenant();
  let data;
  try {
    data = EJSON.parse(req.file.buffer.toString('utf8'), { relaxed: false });
  } catch {
    throw new ApiError(400, 'This is not a valid backup file');
  }
  if (data?.app !== 'unizova' || !data.collections) throw new ApiError(400, 'This is not a valid backup file');
  if (String(data.tenant) !== String(tenant)) throw new ApiError(400, 'This backup belongs to another company');
  const models = new Map(backupModels().map((m) => [m.modelName, m]));
  // Check everything before the first write
  for (const [name, docs] of Object.entries(data.collections)) {
    if (!models.has(name) || !Array.isArray(docs)) throw new ApiError(400, `Unknown data in the backup: ${name}`);
    if (docs.some((d) => !d?._id || String(d.tenant) !== String(tenant))) throw new ApiError(400, `Backup has records of another company in ${name}`);
  }
  let restored = 0;
  let skipped = 0;
  for (const [name, docs] of Object.entries(data.collections)) {
    if (name === 'AuditLog') continue; // history is never rewritten
    for (let i = 0; i < docs.length; i += 500) {
      const ops = docs.slice(i, i + 500).map((d) => ({ replaceOne: { filter: { _id: d._id, tenant }, replacement: d, upsert: true } }));
      try {
        const r = await models.get(name).collection.bulkWrite(ops, { ordered: false });
        restored += r.matchedCount + r.upsertedCount;
      } catch (e) {
        if (e.code !== 11000) throw e;
        const failed = [].concat(e.writeErrors || []).length || 1;
        skipped += failed;
        restored += ops.length - failed;
      }
    }
  }
  for (const c of data.counters || []) {
    if (String(c._id).startsWith(`${tenant}:`)) await Counter.updateOne({ _id: c._id }, { $max: { seq: Number(c.seq) || 0 } }, { upsert: true });
  }
  req.module = 'dataTools';
  res.json({ restored, skipped, message: `${restored} records restored` });
});

/* ---------------- Import from Excel / CSV ---------------- */
const IMPORTS = {
  leads: { Model: M.Lead, module: 'leads', fields: ['name', 'phone', 'email', 'company', 'source', 'projectType', 'location', 'budget', 'requirement'], unique: 'phone' },
  clients: { Model: M.Client, module: 'clients', fields: ['name', 'phone', 'email', 'company', 'address', 'city', 'gstin'], unique: 'phone' },
  materials: { Model: M.Material, module: 'materials', fields: ['name', 'category', 'unit', 'rate', 'minStock', 'brand', 'hsn', 'description'], unique: 'name' },
  vendors: { Model: M.Vendor, module: 'vendors', fields: ['name', 'contactPerson', 'phone', 'email', 'gstin', 'address', 'category', 'paymentTerms'], unique: 'phone' },
  workers: { Model: M.Worker, module: 'workers', fields: ['name', 'phone', 'skillType', 'trade', 'group', 'dailyWage', 'otRate', 'address'], unique: 'phone' },
  subcontractors: { Model: M.Subcontractor, module: 'subcontractors', fields: ['name', 'company', 'phone', 'email', 'trade', 'gstin', 'pan', 'address'], unique: 'phone' },
  workItems: { Model: M.WorkItem, module: 'boq', fields: ['description', 'category', 'unit', 'materialRate', 'labourRate', 'equipmentRate', 'subcontractRate'], unique: 'description' },
  equipment: { Model: M.Equipment, module: 'equipment', fields: ['name', 'category', 'ownership', 'regNo', 'make', 'model', 'serialNo', 'purchaseCost', 'rentalRate'] },
};
router.get('/data/imports', guard('dataTools'), (_req, res) => {
  res.json(Object.entries(IMPORTS).map(([key, x]) => ({ key, fields: x.fields, required: x.fields.filter((f) => x.Model.schema.path(f)?.isRequired) })));
});
/** With `check: true` only validates; nothing is saved while any row has an error. */
router.post('/data/import/:key', guard('dataTools', 'edit'), async (req, res) => {
  const x = Object.hasOwn(IMPORTS, req.params.key) && IMPORTS[req.params.key];
  if (!x) throw new ApiError(404, 'Unknown import');
  if (!hasPermission(req.user.role, x.module, 'create')) throw new ApiError(403, 'You cannot add these records');
  const { rows, check } = req.body || {};
  if (!Array.isArray(rows) || !rows.length) throw new ApiError(400, 'The file has no rows');
  if (rows.length > 2000) throw new ApiError(400, 'Import at most 2,000 rows at a time');
  const errors = [];
  const docs = [];
  const seen = new Set(x.unique ? (await x.Model.distinct(x.unique)).map((v) => String(v).trim().toLowerCase()) : []);
  for (const [i, row] of rows.entries()) {
    const data = Object.fromEntries(x.fields.filter((f) => row?.[f] != null && row[f] !== '').map((f) => [f, typeof row[f] === 'number' && x.Model.schema.path(f)?.instance === 'String' ? String(row[f]) : row[f]]));
    const doc = new x.Model({ ...data, code: 'CHECK' }); // a number is only taken when the row is saved
    const err = doc.validateSync();
    const key = x.unique && String(data[x.unique] || '').trim().toLowerCase();
    if (err) errors.push({ row: i + 2, message: Object.values(err.errors).map((e) => e.message.replace(/^Path /, '').replace(/^Cast to (\w+) failed.*path "(\w+)".*$/s, '$2 must be a $1')).join(', ') });
    else if (key && seen.has(key)) errors.push({ row: i + 2, message: `${x.unique} "${data[x.unique]}" already exists` });
    if (key) seen.add(key);
    doc.code = undefined;
    docs.push(doc);
  }
  if (check || errors.length) return res.json({ rows: rows.length, errors, saved: 0 });
  for (const d of docs) await d.save();
  req.module = x.module;
  res.json({ rows: rows.length, errors: [], saved: docs.length, title: `${docs.length} imported` });
});

export default router;
