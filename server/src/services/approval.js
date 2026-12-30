import { ApprovalRule, User } from '../models/index.js';
import { isSuperAdmin } from '../config/permissions.js';
import { ApiError } from '../utils/helpers.js';
import { notify } from './notify.js';

/** Approval levels that apply to a module for this amount, in order. Empty = a single approval is enough. */
export const approvalLevels = (module, amount = 0) =>
  ApprovalRule.find({ module, active: true, minAmount: { $lte: amount } }).sort('level').lean();

export const needsApproval = async (module, amount) => (await approvalLevels(module, amount)).length > 0;

/**
 * Records one approval on the document. Returns true once every level has approved.
 * The caller changes the status and saves the document.
 */
export async function approveStep(doc, module, amount, user, remarks) {
  const levels = await approvalLevels(module, amount);
  const next = levels[doc.approvals.length];
  if (next && !isSuperAdmin(user.role) && !next.roles.includes(user.role)) {
    throw new ApiError(403, `Level ${next.level} approval is needed from: ${next.roles.join(' / ')}`);
  }
  doc.approvals.push({ level: next?.level || 1, role: user.role, by: user._id, name: user.name, remarks });
  const done = doc.approvals.length >= levels.length;
  const upcoming = levels[doc.approvals.length];
  if (done) notifyOwner(doc, user, 'approved');
  else {
    const ids = await User.find({ role: { $in: upcoming.roles }, active: true }).distinct('_id');
    notify(ids, { category: 'Approval pending', title: `${doc.code || 'Document'} is waiting for your approval`, message: `Level ${upcoming.level} · approved so far by ${user.name}`, link: '/approvals' });
  }
  return done;
}

export async function rejectDoc(doc, user, remarks) {
  doc.approvals = [];
  doc.rejectReason = remarks;
  await doc.save();
  notifyOwner(doc, user, 'rejected', remarks);
}

function notifyOwner(doc, user, what, remarks) {
  const owner = doc.requestedBy || doc.recordedBy || doc.submittedBy || doc.uploadedBy || doc.createdBy;
  if (!owner || String(owner) === String(user._id)) return;
  notify([owner], { category: 'Approval', severity: what === 'rejected' ? 'high' : 'low', title: `${doc.code || doc.title || 'Request'} ${what}`, message: `By ${user.name}${remarks ? ` · ${remarks}` : ''}`, link: '/notifications' });
}
