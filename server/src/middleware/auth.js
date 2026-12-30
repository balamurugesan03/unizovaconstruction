import jwt from 'jsonwebtoken';
import { User, Tenant, PlatformAdmin, RolePermission } from '../models/index.js';
import { hasPermission } from '../config/permissions.js';
import { runAsTenant } from '../tenancy.js';

const secret = () => process.env.JWT_SECRET;
const bearer = (req) => {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : null;
};

export const signToken = (user) =>
  jwt.sign({ id: user._id, role: user.role, scope: 'tenant' }, secret(), { expiresIn: process.env.JWT_EXPIRES || '12h' });

export const signPlatformToken = (admin) => jwt.sign({ id: admin._id, scope: 'platform' }, secret(), { expiresIn: process.env.JWT_EXPIRES || '12h' });

/** Company blocked (suspended / expired)? Responds 403 with code TENANT_BLOCKED, which logs the user out. */
export function tenantBlock(tenant) {
  if (!tenant) return 'Your login is not linked to any company. Contact Unizova support.';
  return tenant.blockReason();
}

/** Logged-in company user. Runs the rest of the request inside that company's data scope. */
export async function protect(req, res, next) {
  const token = bearer(req);
  if (!token) return res.status(401).json({ message: 'Not authenticated' });
  let payload;
  try {
    payload = jwt.verify(token, secret());
  } catch {
    return res.status(401).json({ message: 'Session expired, please login again' });
  }
  if (payload.scope === 'platform') return res.status(401).json({ message: 'Use the company login for this app' });

  const user = await User.findById(payload.id);
  if (!user || !user.active) return res.status(401).json({ message: 'Account disabled or not found' });
  const tenant = user.tenant && (await Tenant.findById(user.tenant));
  const blocked = tenantBlock(tenant);
  if (blocked) return res.status(403).json({ message: blocked, code: 'TENANT_BLOCKED' });

  req.user = user;
  req.tenant = tenant;
  const custom = await RolePermission.findOne({ tenant: tenant._id, role: user.role }).lean();
  runAsTenant(tenant._id, next, { perms: { role: user.role, modules: custom?.modules } });
}

/** Logged-in Unizova platform admin (Super Admin panel). */
export async function protectPlatform(req, res, next) {
  const token = bearer(req);
  if (!token) return res.status(401).json({ message: 'Not authenticated' });
  try {
    const payload = jwt.verify(token, secret());
    if (payload.scope !== 'platform') return res.status(401).json({ message: 'Not a platform admin session' });
    const admin = await PlatformAdmin.findById(payload.id);
    if (!admin || !admin.active) return res.status(401).json({ message: 'Account disabled or not found' });
    req.admin = admin;
    next();
  } catch {
    return res.status(401).json({ message: 'Session expired, please login again' });
  }
}

const actionOf = (req) => {
  if (req.method === 'GET') return req.query.export ? 'export' : 'view';
  if (req.method === 'DELETE') return 'delete';
  if (req.method === 'POST' && req.path === '/') return 'create';
  if (/\/(approve|reject|verify|award)$/.test(req.path) || (/\/status$/.test(req.path) && ['Approved', 'Rejected'].includes(req.body?.status))) return 'approve';
  return 'edit';
};

/** Checks module permission. The action (view / create / edit / delete / approve / export) comes from the request. */
export const guard = (module, forceAction) => (req, res, next) => {
  const action = forceAction || actionOf(req);
  req.module = module;
  if (hasPermission(req.user.role, module, action)) return next();
  return res.status(403).json({ message: `Your role (${req.user.role}) cannot ${action} ${module}` });
};

/** Allow only listed roles (admins always allowed). */
export const allowRoles = (...roles) => (req, res, next) => {
  const r = req.user.role;
  if (r === 'Super Admin' || r === 'Admin' || roles.includes(r)) return next();
  return res.status(403).json({ message: 'Access denied' });
};
