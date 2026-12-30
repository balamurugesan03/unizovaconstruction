import express from 'express';
import { crud } from '../utils/crud.js';
import { protect, signToken, guard, allowRoles, tenantBlock } from '../middleware/auth.js';
import { audit } from '../middleware/audit.js';
import { User, Setting, Tenant } from '../models/index.js';
import { upload, uploadedFiles } from '../utils/upload.js';
import { ApiError } from '../utils/helpers.js';
import { ROLES, accessFor } from '../config/permissions.js';

const router = express.Router();

/* ---------------- Auth ---------------- */
// Password guessing: 10 wrong tries for one e-mail from one address lock it for 15 minutes
const fails = new Map();
const LOCK_MS = 15 * 60e3;
setInterval(() => fails.forEach((f, k) => f.until < Date.now() && fails.delete(k)), LOCK_MS).unref();

router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new ApiError(400, 'Email and password are required');
  const key = `${req.ip}|${String(email).toLowerCase().trim()}`;
  const f = fails.get(key);
  if (f?.count >= 10 && f.until > Date.now()) throw new ApiError(429, 'Too many wrong attempts. Try again in 15 minutes.');
  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
  if (!user || !(await user.matchPassword(String(password)))) {
    fails.set(key, { count: (f?.until > Date.now() ? f.count : 0) + 1, until: Date.now() + LOCK_MS });
    throw new ApiError(401, 'Invalid email or password');
  }
  fails.delete(key);
  if (!user.active) throw new ApiError(403, 'Your account is disabled. Contact the administrator.');
  const blocked = tenantBlock(user.tenant && (await Tenant.findById(user.tenant)));
  if (blocked) throw new ApiError(403, blocked);
  user.lastLogin = new Date();
  await user.save();
  res.json({ token: signToken(user), user: user.toJSON() });
});

router.use(protect, audit);

/** Branding & licence of the logged-in company (set by the Unizova platform admin). */
const companyInfo = (t) => ({
  id: t._id, code: t.code, name: t.name, logo: t.logo, themeColor: t.themeColor,
  licenseType: t.licenseType, expiresAt: t.expiresAt, maxUsers: t.maxUsers,
});

router.get('/auth/me', (req, res) => res.json({ user: req.user, access: accessFor(req.user.role), roles: ROLES, company: companyInfo(req.tenant) }));
router.get('/company', (req, res) => res.json(companyInfo(req.tenant)));

router.put('/auth/me', async (req, res) => {
  const { name, phone, designation } = req.body;
  req.user.set({ name, phone, designation });
  await req.user.save();
  res.json({ user: req.user });
});

router.put('/auth/password', async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.matchPassword(currentPassword || ''))) throw new ApiError(400, 'Current password is incorrect');
  if (!newPassword || newPassword.length < 6) throw new ApiError(400, 'New password must be at least 6 characters');
  user.password = newPassword;
  await user.save();
  res.json({ message: 'Password updated' });
});

/* ---------------- Users ---------------- */
// Lightweight staff lookup for assignment dropdowns (any logged-in user)
router.get('/users/lookup', async (req, res) => {
  const filter = { active: true, role: { $nin: ['Client', 'Contractor', 'Worker'] } };
  if (req.query.role) filter.role = { $in: String(req.query.role).split(',') };
  res.json({ items: await User.find(filter).select('name role email').sort('name').lean() });
});

// Plan user limit (0 = unlimited): counts active logins of this company
async function checkUserLimit(req) {
  const max = req.tenant?.maxUsers || 0;
  if (max && (await User.countDocuments({ active: true })) >= max) {
    throw new ApiError(403, `Your plan allows ${max} active users. Contact Unizova to upgrade.`);
  }
}

router.use(
  '/users',
  guard('users'),
  crud(User, {
    populate: [{ path: 'client', select: 'name code' }, { path: 'subcontractor', select: 'name code' }, { path: 'worker', select: 'name code' }],
    search: ['name', 'email', 'phone', 'role'],
    filters: ['role', 'active'],
    sort: 'name',
    sanitize: async (body, req, isNew) => {
      if (isNew && body.active !== false) await checkUserLimit(req);
      if (!body.password) delete body.password;
      if (body.role === 'Super Admin' && req.user.role !== 'Super Admin') throw new ApiError(403, 'Only a Super Admin can assign that role');
      for (const k of ['client', 'subcontractor', 'worker']) if (body[k] === '') body[k] = null;
      return body;
    },
    beforeDelete: async (doc, req) => {
      if (String(doc._id) === String(req.user._id)) throw new ApiError(400, 'You cannot delete your own account');
      if (doc.role === 'Super Admin' && req.user.role !== 'Super Admin') throw new ApiError(403, 'Cannot delete a Super Admin');
    },
  }),
);

/* ---------------- Company settings ---------------- */
router.get('/settings', async (_req, res) => {
  res.json((await Setting.findOne({ key: 'company' })) || (await Setting.create({ key: 'company' })));
});
router.put('/settings', allowRoles(), async (req, res) => {
  const { _id, id, key, tenant, createdAt, updatedAt, __v, ...rest } = req.body;
  if (rest.numberSeries) rest.numberSeries = checkSeries(rest.numberSeries);
  if (rest.masters) {
    rest.masters = Object.fromEntries(
      Object.entries(rest.masters).filter(([k, v]) => /^[A-Za-z]+$/.test(k) && Array.isArray(v))
        .map(([k, v]) => [k, [...new Set(v.map((x) => String(x).trim().slice(0, 60)).filter(Boolean))]]),
    );
  }
  req.module = 'settings';
  res.json(await Setting.findOneAndUpdate({ key: 'company' }, { $set: rest }, { new: true, upsert: true, runValidators: true }));
});

/** Number series: letters, digits, / and - only, and no two document types may share a prefix. */
function checkSeries(input) {
  const out = {};
  const used = new Map();
  for (const [code, s] of Object.entries(input)) {
    if (!/^[A-Z]{2,5}$/.test(code) || !s) continue;
    const prefix = String(s.prefix || code).trim();
    if (!/^[A-Za-z0-9/-]{1,15}$/.test(prefix)) throw new ApiError(400, `Prefix "${prefix}" can only use letters, numbers, / and -`);
    if (used.has(prefix)) throw new ApiError(400, `${code} and ${used.get(prefix)} cannot use the same prefix "${prefix}"`);
    used.set(prefix, code);
    out[code] = { prefix, digits: Math.min(Math.max(Number(s.digits) || 4, 3), 8), fy: !!s.fy };
  }
  return out;
}

/* ---------------- File uploads ---------------- */
router.post('/uploads', upload.array('files', 10), (req, res) => {
  res.status(201).json({ files: uploadedFiles(req) });
});

export default router;
