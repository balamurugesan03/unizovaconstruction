/* Unizova platform admin API (Super Admin panel at /admin).
   Manages client companies (tenants), their admin logins, branding, plans and payments.
   Mounted at /api/platform, before the company routes. */
import express from 'express';
import mongoose from 'mongoose';
import { protectPlatform, signPlatformToken } from '../middleware/auth.js';
import { PlatformAdmin, Plan, Tenant, TenantPayment, User, Setting, BILLING_CYCLES, LICENSE_TYPES, PAYMENT_MODES } from '../models/index.js';
import { runAsTenant } from '../tenancy.js';
import { ApiError, escapeRegex, isValidId, addDays } from '../utils/helpers.js';
import { upload, uploadedFiles } from '../utils/upload.js';

const router = express.Router();

const addMonths = (d, n) => {
  const x = new Date(d);
  x.setMonth(x.getMonth() + n);
  return x;
};
const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k] === '' ? null : obj[k]]));
const findOr404 = async (Model, id, label) => {
  if (!isValidId(id)) throw new ApiError(400, `Invalid ${label} id`);
  const doc = await Model.findById(id);
  if (!doc) throw new ApiError(404, `${label} not found`);
  return doc;
};

/* ---------------- Auth ---------------- */
router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new ApiError(400, 'Email and password are required');
  const admin = await PlatformAdmin.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
  if (!admin || !(await admin.matchPassword(password))) throw new ApiError(401, 'Invalid email or password');
  if (!admin.active) throw new ApiError(403, 'This account is disabled');
  admin.lastLogin = new Date();
  await admin.save();
  res.json({ token: signPlatformToken(admin), admin: admin.toJSON() });
});

router.use(protectPlatform);

router.get('/auth/me', (req, res) => res.json({ admin: req.admin, meta: { billingCycles: Object.keys(BILLING_CYCLES), licenseTypes: LICENSE_TYPES, paymentModes: PAYMENT_MODES } }));

router.put('/auth/password', async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  const admin = await PlatformAdmin.findById(req.admin._id).select('+password');
  if (!(await admin.matchPassword(currentPassword || ''))) throw new ApiError(400, 'Current password is incorrect');
  if (!newPassword || newPassword.length < 6) throw new ApiError(400, 'New password must be at least 6 characters');
  admin.password = newPassword;
  await admin.save();
  res.json({ message: 'Password updated' });
});

router.post('/uploads', upload.array('files', 5), (req, res) => res.status(201).json({ files: uploadedFiles(req) }));

/* ---------------- Dashboard ---------------- */
router.get('/stats', async (_req, res) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [tenants, revenue, monthRevenue, recentPayments, expiring] = await Promise.all([
    Tenant.find().select('status licenseType expiresAt').lean(),
    TenantPayment.aggregate([{ $group: { _id: null, total: { $sum: '$amount' } } }]),
    TenantPayment.aggregate([{ $match: { paidOn: { $gte: monthStart } } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    TenantPayment.find().sort('-paidOn').limit(8).populate('tenant', 'name code').populate('plan', 'name').lean(),
    Tenant.find({ status: 'Active', licenseType: { $ne: 'Lifetime' }, expiresAt: { $lte: addDays(now, 15) } }).sort('expiresAt').limit(10).select('name code licenseType expiresAt').lean(),
  ]);
  const expired = (t) => t.licenseType !== 'Lifetime' && t.expiresAt && new Date(t.expiresAt) < now;
  res.json({
    companies: tenants.length,
    active: tenants.filter((t) => t.status === 'Active' && !expired(t)).length,
    suspended: tenants.filter((t) => t.status === 'Suspended').length,
    expired: tenants.filter((t) => t.status === 'Active' && expired(t)).length,
    lifetime: tenants.filter((t) => t.licenseType === 'Lifetime').length,
    trial: tenants.filter((t) => t.licenseType === 'Trial').length,
    revenue: revenue[0]?.total || 0,
    monthRevenue: monthRevenue[0]?.total || 0,
    recentPayments,
    expiring,
  });
});

/* ---------------- Plans ---------------- */
const PLAN_FIELDS = ['name', 'description', 'billingCycle', 'price', 'oneTimePrice', 'maxUsers', 'features', 'active'];

router.get('/plans', async (_req, res) => {
  const [plans, usage] = await Promise.all([
    Plan.find().sort('price'),
    Tenant.aggregate([{ $group: { _id: '$plan', count: { $sum: 1 } } }]),
  ]);
  const used = Object.fromEntries(usage.map((u) => [String(u._id), u.count]));
  res.json({ items: plans.map((p) => ({ ...p.toJSON(), companies: used[String(p._id)] || 0 })) });
});
router.post('/plans', async (req, res) => res.status(201).json(await Plan.create(pick(req.body, PLAN_FIELDS))));
router.put('/plans/:id', async (req, res) => {
  const plan = await findOr404(Plan, req.params.id, 'Plan');
  plan.set(pick(req.body, PLAN_FIELDS));
  await plan.save();
  res.json(plan);
});
router.delete('/plans/:id', async (req, res) => {
  const plan = await findOr404(Plan, req.params.id, 'Plan');
  if (await Tenant.exists({ plan: plan._id })) throw new ApiError(400, 'Plan is used by companies. Mark it inactive instead.');
  await plan.deleteOne();
  res.json({ message: 'Deleted' });
});

/* ---------------- Companies (tenants) ---------------- */
const TENANT_FIELDS = ['name', 'logo', 'themeColor', 'contactName', 'contactEmail', 'contactPhone', 'address', 'gstin', 'status', 'plan', 'licenseType', 'expiresAt', 'maxUsers', 'notes'];

async function userCounts() {
  const rows = await User.aggregate([{ $group: { _id: '$tenant', users: { $sum: 1 }, active: { $sum: { $cond: ['$active', 1, 0] } } } }]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r]));
}

router.get('/companies', async (req, res) => {
  const { search, status } = req.query;
  const filter = {};
  if (status) filter.status = status;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: rx }, { code: rx }, { contactName: rx }, { contactEmail: rx }, { contactPhone: rx }];
  }
  const [items, counts] = await Promise.all([Tenant.find(filter).populate('plan', 'name billingCycle').sort('-createdAt'), userCounts()]);
  res.json({ items: items.map((t) => ({ ...t.toJSON(), blocked: t.blockReason(), users: counts[String(t._id)]?.users || 0 })) });
});

/* Create a company + its first admin login (role "Super Admin" inside the company ERP). */
router.post('/companies', async (req, res) => {
  const { admin = {}, trialDays } = req.body || {};
  const email = String(admin.email || '').toLowerCase().trim();
  if (!admin.name || !email || !admin.password) throw new ApiError(400, 'Admin name, email and password are required');
  if (admin.password.length < 6) throw new ApiError(400, 'Admin password must be at least 6 characters');
  if (await User.exists({ email })) throw new ApiError(409, `A login with ${email} already exists`);

  const data = pick(req.body, TENANT_FIELDS);
  data.licenseType ||= 'Trial';
  if (data.plan && !data.maxUsers) data.maxUsers = (await Plan.findById(data.plan))?.maxUsers || 0;
  if (data.licenseType === 'Lifetime') data.expiresAt = null;
  else if (!data.expiresAt) data.expiresAt = addDays(new Date(), Number(trialDays) || 14);

  const tenant = await Tenant.create(data);
  try {
    await runAsTenant(tenant._id, async () => {
      await Setting.create({ key: 'company', companyName: tenant.name, address: tenant.address || '', phone: tenant.contactPhone || '', email: tenant.contactEmail || '', gstin: tenant.gstin || '' });
      await User.create({ name: admin.name, email, password: admin.password, phone: admin.phone, role: 'Super Admin', designation: admin.designation || 'Managing Director' });
    });
  } catch (e) {
    await Promise.all([Tenant.deleteOne({ _id: tenant._id }), Setting.deleteMany({ tenant: tenant._id }), User.deleteMany({ tenant: tenant._id })]);
    throw e;
  }
  res.status(201).json(tenant);
});

router.get('/companies/:id', async (req, res) => {
  const tenant = await findOr404(Tenant, req.params.id, 'Company');
  await tenant.populate('plan');
  const [users, payments] = await Promise.all([
    User.find({ tenant: tenant._id }).select('name email role phone active lastLogin createdAt').sort('name').lean(),
    TenantPayment.find({ tenant: tenant._id }).populate('plan', 'name').sort('-paidOn').lean(),
  ]);
  res.json({ ...tenant.toJSON(), blocked: tenant.blockReason(), users, payments });
});

router.put('/companies/:id', async (req, res) => {
  const tenant = await findOr404(Tenant, req.params.id, 'Company');
  const data = pick(req.body, TENANT_FIELDS);
  if (data.licenseType === 'Lifetime') data.expiresAt = null;
  tenant.set(data);
  await tenant.save();
  if (data.name) await Setting.updateOne({ tenant: tenant._id, key: 'company' }, { companyName: tenant.name });
  res.json(tenant);
});

/* Delete a company and ALL its data (cannot be undone). Body must repeat the company code. */
router.delete('/companies/:id', async (req, res) => {
  const tenant = await findOr404(Tenant, req.params.id, 'Company');
  if (req.body?.confirm !== tenant.code) throw new ApiError(400, `Type the company code (${tenant.code}) to confirm`);
  for (const Model of Object.values(mongoose.models)) {
    if (Model.schema.path('tenant') && !Model.schema.options.skipTenant) await Model.deleteMany({ tenant: tenant._id });
  }
  await TenantPayment.deleteMany({ tenant: tenant._id });
  await tenant.deleteOne();
  res.json({ message: 'Company deleted' });
});

/* ---- Company logins ---- */
router.post('/companies/:id/users', async (req, res) => {
  const tenant = await findOr404(Tenant, req.params.id, 'Company');
  const { name, password, phone, role = 'Super Admin' } = req.body || {};
  const email = String(req.body?.email || '').toLowerCase().trim();
  if (!name || !email || !password) throw new ApiError(400, 'Name, email and password are required');
  if (password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');
  if (await User.exists({ email })) throw new ApiError(409, `A login with ${email} already exists`);
  if (!['Super Admin', 'Admin'].includes(role)) throw new ApiError(400, 'Role must be Super Admin or Admin');
  const user = await runAsTenant(tenant._id, () => User.create({ name, email, password, phone, role }));
  res.status(201).json(user);
});

router.put('/companies/:id/users/:userId', async (req, res) => {
  const tenant = await findOr404(Tenant, req.params.id, 'Company');
  const user = await User.findOne({ _id: req.params.userId, tenant: tenant._id });
  if (!user) throw new ApiError(404, 'User not found');
  const { password, active } = req.body || {};
  if (password !== undefined) {
    if (password.length < 6) throw new ApiError(400, 'Password must be at least 6 characters');
    user.password = password;
  }
  if (active !== undefined) user.active = !!active;
  await user.save();
  res.json({ message: 'Saved' });
});

/* ---------------- Payments ---------------- */
router.get('/payments', async (req, res) => {
  const filter = {};
  if (req.query.company && isValidId(req.query.company)) filter.tenant = req.query.company;
  if (req.query.kind) filter.kind = req.query.kind;
  const items = await TenantPayment.find(filter).populate('tenant', 'name code').populate('plan', 'name').populate('recordedBy', 'name').sort('-paidOn').limit(500);
  res.json({ items, total: items.reduce((s, p) => s + p.amount, 0) });
});

/* Record money received. Subscription: extends expiry by plan cycle × periods. One-time: lifetime licence. */
router.post('/companies/:id/payments', async (req, res) => {
  const tenant = await findOr404(Tenant, req.params.id, 'Company');
  const { kind, amount, mode, reference, paidOn, notes } = req.body || {};
  const periods = Math.max(1, Number(req.body?.periods) || 1);
  if (!['Subscription', 'One-time'].includes(kind)) throw new ApiError(400, 'Payment type must be Subscription or One-time');
  if (!(Number(amount) >= 0)) throw new ApiError(400, 'Amount is required');
  const plan = req.body?.plan ? await findOr404(Plan, req.body.plan, 'Plan') : tenant.plan ? await Plan.findById(tenant.plan) : null;
  if (kind === 'Subscription' && !plan) throw new ApiError(400, 'Choose a plan for a subscription payment');

  const payment = new TenantPayment({ tenant: tenant._id, plan: plan?._id, kind, periods, amount: Number(amount), mode, reference, paidOn: paidOn || new Date(), notes, recordedBy: req.admin._id });
  if (kind === 'Subscription') {
    const now = new Date();
    // Renewal continues from the current expiry if it is still running, else from today
    const from = tenant.licenseType === 'Subscription' && tenant.expiresAt && tenant.expiresAt > now ? tenant.expiresAt : now;
    payment.validFrom = from;
    payment.validTo = addMonths(from, plan.months * periods);
    tenant.set({ licenseType: 'Subscription', expiresAt: payment.validTo });
  } else {
    payment.validFrom = new Date();
    tenant.set({ licenseType: 'Lifetime', expiresAt: null });
  }
  if (plan) tenant.set({ plan: plan._id, maxUsers: plan.maxUsers });
  tenant.status = 'Active';
  await payment.save();
  await tenant.save();
  res.status(201).json(payment);
});

router.delete('/payments/:id', async (req, res) => {
  const p = await findOr404(TenantPayment, req.params.id, 'Payment');
  await p.deleteOne();
  res.json({ message: 'Payment entry deleted. Adjust the company expiry date if needed.' });
});

export default router;
