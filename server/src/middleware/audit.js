import { AuditLog } from '../models/index.js';
import { emitTenant } from '../realtime.js';

const VERB = { POST: 'Created', PUT: 'Updated', DELETE: 'Deleted' };
const SKIP = /^\/(auth\/me|uploads|chat|notifications|settings\/test)/;

/** Writes every successful change to the audit log and tells open screens of the same company to refresh. */
export function audit(req, res, next) {
  if (req.method === 'GET') return next();
  const path = req.path;
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode < 400 && !SKIP.test(path)) {
      const parts = path.split('/').filter(Boolean);
      const id = parts.find((x) => /^[0-9a-f]{24}$/i.test(x)) || (body?._id && String(body._id));
      const last = parts[parts.length - 1];
      const custom = req.method === 'POST' && parts.length > 1;
      AuditLog.create({
        tenant: req.tenant._id, user: req.user._id, userName: req.user.name, role: req.user.role,
        action: custom ? last.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) : VERB[req.method] || req.method,
        module: req.module || parts[0], recordId: id, record: body?.code || body?.name || body?.title,
        changes: req.changes, ip: req.ip,
      }).catch((e) => console.error('Audit log failed:', e.message));
      emitTenant(req.tenant._id, 'changed', { module: req.module || parts[0], by: req.user._id });
    }
    return json(body);
  };
  next();
}
