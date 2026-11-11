import mongoose from 'mongoose';
import { currentTenant } from '../tenancy.js'; // registers the tenant plugin before any model is compiled

// Counter ids are "<tenantId>:<prefix>" so every company numbers its documents from 0001
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } }, { skipTenant: true });
export const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);

export async function nextCode(prefix) {
  const t = currentTenant();
  const c = await Counter.findByIdAndUpdate(t ? `${t}:${prefix}` : prefix, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return `${prefix}-${String(c.seq).padStart(4, '0')}`;
}

/** Adds an auto-generated human friendly `code` (e.g. PRJ-0001) to a schema. */
export function autoCode(schema, prefix) {
  schema.add({ code: { type: String, index: true } });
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
