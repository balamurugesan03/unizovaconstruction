/* Multi-company (tenant) isolation.
   Every business model gets a `tenant` field. While a request runs inside `runAsTenant(id, …)`
   (set by the `protect` middleware after login), every query, aggregate and new document is
   automatically limited to that company. Outside a tenant context (login lookup, platform admin
   panel, scripts) queries are not filtered, so those code paths must pass `tenant` themselves. */
import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

const store = new AsyncLocalStorage();

export const currentTenant = () => store.getStore()?.tenant;
export const runAsTenant = (tenant, fn, extra = {}) => store.run({ ...extra, tenant: new mongoose.Types.ObjectId(String(tenant)) }, fn);
/** Role permission overrides of the logged-in user: { role, modules: { bills: { view: true, … } } } */
export const currentPerms = () => store.getStore()?.perms;

const QUERY_OPS = [
  'find', 'findOne', 'countDocuments', 'distinct',
  'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany',
  'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace',
];

/** Global mongoose plugin. Platform-level schemas opt out with the schema option `{ skipTenant: true }`. */
export function tenantPlugin(schema) {
  if (schema.options.skipTenant) return;
  schema.add({ tenant: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, immutable: true } });

  schema.pre(QUERY_OPS, function () {
    const t = currentTenant();
    if (t) this.where({ tenant: t });
  });

  schema.pre('validate', function () {
    if (!this.tenant) {
      const t = currentTenant();
      if (t) this.tenant = t;
    }
  });

  schema.pre('aggregate', function () {
    const t = currentTenant();
    if (t) this.pipeline().unshift({ $match: { tenant: t } });
  });

  schema.pre('insertMany', function (next, docs) {
    const t = currentTenant();
    if (t) for (const d of [].concat(docs)) if (d && !d.tenant) d.tenant = t;
    next();
  });
}

mongoose.set('applyPluginsToChildSchemas', false);
mongoose.plugin(tenantPlugin);
