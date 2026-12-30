import mongoose from 'mongoose';
import { currentTenant } from '../tenancy.js'; // registers the tenant plugin before any model is compiled

// Counter ids are "<tenantId>:<prefix>" so every company numbers its documents from 0001
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { skipTenant: true });
export const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);

/** Financial year label of a date: "26-27" (year starts in `startMonth`, April by default). */
export function fyLabel(date = new Date(), startMonth = 4) {
  const y = date.getMonth() + 1 >= startMonth ? date.getFullYear() : date.getFullYear() - 1;
  return startMonth === 1 ? String(y) : `${String(y).slice(2)}-${String(y + 1).slice(2)}`;
}

/** Next document number. Settings → Number series can change the prefix, the digits and add the financial year. */
export async function nextCode(prefix) {
  const t = currentTenant();
  const setting = t && (await mongoose.models.Setting?.findOne({ key: 'company' }).select('numberSeries fyStartMonth').lean());
  const s = setting?.numberSeries?.[prefix] || {};
  const fy = s.fy ? fyLabel(new Date(), setting.fyStartMonth) : '';
  const key = fy ? `${prefix}:${fy}` : prefix;
  const c = await Counter.findByIdAndUpdate(t ? `${t}:${key}` : key, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return [s.prefix || prefix, fy, String(c.seq).padStart(Number(s.digits) || 4, '0')].filter(Boolean).join('-');
}

/** Adds an auto-generated human friendly `code` (e.g. PRJ-0001) to a schema. */
export function autoCode(schema, prefix) {
  schema.add({ code: { type: String, index: true } });
  // Document numbers can never repeat within a company
  if (!schema.options.skipTenant) schema.index({ tenant: 1, code: 1 }, { unique: true, partialFilterExpression: { code: { $type: 'string' } } });
  schema.pre('validate', async function () {
    if (!this.code) {
      const p = typeof prefix === 'function' ? prefix(this) : prefix;
      this.code = await nextCode(p);
    }
  });
}

export const opts = { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } };
export const { ObjectId } = mongoose.Schema.Types;
export const ref = (model, extra = {}) => ({ type: ObjectId, ref: model, ...extra });

/** Text picked from a master list the company can extend in Settings → Masters, so any short text is valid. */
export const master = (def) => ({ type: String, trim: true, maxlength: 60, default: def, set: (v) => (v === '' ? undefined : v) });

/** Adds the approval trail used by services/approval.js. Changing what is being approved restarts the approval. */
export function approvable(schema, watch = ['items', 'amount']) {
  schema.add({
    approvals: [{ level: Number, role: String, by: ref('User'), name: String, at: { type: Date, default: Date.now }, remarks: String }],
    rejectReason: String,
  });
  schema.pre('save', function () {
    if (!this.isNew && this.approvals.length && !this.isModified('approvals') && watch.some((p) => schema.path(p) && this.isModified(p))) this.approvals = [];
  });
}
