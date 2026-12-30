import mongoose from 'mongoose';
import { autoCode, opts, ref } from './plugins.js';
import { ROLES } from '../config/permissions.js';
import { APPROVAL_MODULES } from '../config/constants.js';

const { Mixed } = mongoose.Schema.Types;

/* ---------------- Company structure ---------------- */
const branchSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    address: String, city: String, state: String, phone: String, email: String, gstin: String,
    manager: ref('User'),
    active: { type: Boolean, default: true },
  },
  opts,
);
autoCode(branchSchema, 'BR');
export const Branch = mongoose.model('Branch', branchSchema);

const departmentSchema = new mongoose.Schema(
  { name: { type: String, required: true, trim: true }, branch: ref('Branch'), head: ref('Employee'), description: String, active: { type: Boolean, default: true } },
  opts,
);
departmentSchema.index({ tenant: 1, name: 1 }, { unique: true });
autoCode(departmentSchema, 'DEP');
export const Department = mongoose.model('Department', departmentSchema);

/* ---------------- Roles & permissions (only differences from the built-in defaults) ---------------- */
const rolePermissionSchema = new mongoose.Schema({ role: { type: String, enum: ROLES, required: true }, modules: { type: Mixed, default: {} } }, { ...opts, minimize: false });
rolePermissionSchema.index({ tenant: 1, role: 1 }, { unique: true });
export const RolePermission = mongoose.model('RolePermission', rolePermissionSchema);

/* ---------------- Approval workflow: one row per level ---------------- */
const approvalRuleSchema = new mongoose.Schema(
  {
    module: { type: String, enum: APPROVAL_MODULES, required: true },
    level: { type: Number, required: true, min: 1, max: 5, default: 1 },
    minAmount: { type: Number, default: 0, min: 0 },
    roles: { type: [{ type: String, enum: ROLES }], validate: [(v) => v.length > 0, 'Select at least one approver role'] },
    active: { type: Boolean, default: true },
  },
  opts,
);
approvalRuleSchema.index({ tenant: 1, module: 1, level: 1 }, { unique: true });
export const ApprovalRule = mongoose.model('ApprovalRule', approvalRuleSchema);

/* ---------------- Audit trail ---------------- */
const auditLogSchema = new mongoose.Schema(
  {
    user: ref('User'), userName: String, role: String,
    action: String, module: String, recordId: { type: String, index: true }, record: String,
    changes: [{ _id: false, field: String, from: String, to: String }],
    ip: String,
  },
  opts,
);
auditLogSchema.index({ tenant: 1, createdAt: -1 });
export const AuditLog = mongoose.model('AuditLog', auditLogSchema);

/* ---------------- Personal notifications ---------------- */
const notificationSchema = new mongoose.Schema(
  {
    user: ref('User', { required: true, index: true }),
    category: { type: String, default: 'Update' },
    severity: { type: String, enum: ['high', 'medium', 'low'], default: 'medium' },
    title: { type: String, required: true }, message: String, link: String,
    readAt: Date,
  },
  opts,
);
export const Notification = mongoose.model('Notification', notificationSchema);

/* ---------------- E-mail & WhatsApp credentials (secrets are never sent to the browser) ---------------- */
const integrationSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'main' },
    smtpHost: String, smtpPort: { type: Number, default: 587 }, smtpUser: String, smtpPass: { type: String, select: false }, fromEmail: String,
    emailAlerts: { type: Boolean, default: false },
    waPhoneId: String, waToken: { type: String, select: false },
  },
  opts,
);
integrationSchema.index({ tenant: 1, key: 1 }, { unique: true });
export const Integration = mongoose.model('Integration', integrationSchema);
