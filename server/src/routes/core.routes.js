import express from 'express';
import { crud } from '../utils/crud.js';
import { protect, signToken, guard, allowRoles, tenantBlock } from '../middleware/auth.js';
import { User, Setting, Tenant } from '../models/index.js';
import { upload, uploadedFiles } from '../utils/upload.js';
import { ApiError } from '../utils/helpers.js';
import { ROLES, accessFor } from '../config/permissions.js';

const router = express.Router();

/* ---------------- Auth ---------------- */
router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) throw new ApiError(400, 'Email and password are required');
  const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
  if (!user || !(await user.matchPassword(password))) throw new ApiError(401, 'Invalid email or password');
  if (!user.active) throw new ApiError(403, 'Your account is disabled. Contact the administrator.');
  const blocked = tenantBlock(user.tenant && (await Tenant.findById(user.tenant)));
  if (blocked) throw new ApiError(403, blocked);
  user.lastLogin = new Date();
  await user.save();
  res.json({ token: signToken(user), user: user.toJSON() });
});

router.use(protect);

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
  const { _id, key, tenant, ...rest } = req.body;
  res.json(await Setting.findOneAndUpdate({ key: 'company' }, rest, { new: true, upsert: true }));
});

/* ---------------- File uploads ---------------- */
router.post('/uploads', upload.array('files', 10), (req, res) => {
  res.status(201).json({ files: uploadedFiles(req) });
});

export default router;
