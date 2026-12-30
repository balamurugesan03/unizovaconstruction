import express from 'express';
import { escapeRegex, isValidId, ApiError } from './helpers.js';
import { atomic } from './txn.js';
import { approveStep, rejectDoc } from '../services/approval.js';

const STRIP = ['_id', 'id', '__v', 'createdAt', 'updatedAt', 'code', 'tenant', 'approvals', 'rejectReason'];

const castFilterValue = (v) => {
  if (v === 'null') return null;
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (typeof v === 'string' && v.includes(',')) return { $in: v.split(',').map(castFilterValue) };
  return v;
};

export const clean = (body = {}, extra = []) => {
  const out = { ...body };
  for (const k of [...STRIP, ...extra]) delete out[k];
  return out;
};

/** A blank dropdown arrives as '' — not a valid enum value. Drop it on create (model default applies), clear it on edit. */
const blankEnums = (Model, body, isNew) => {
  for (const [k, v] of Object.entries(body)) {
    if (v !== '' || !Model.schema.path(k)?.enumValues?.length) continue;
    if (isNew) delete body[k];
    else body[k] = null;
  }
  return body;
};

const applyPopulate = (q, populate) => {
  for (const p of populate) q = q.populate(p);
  return q;
};

const show = (v) => {
  if (v == null || v === '') return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) return `${v.length} item(s)`;
  return typeof v === 'object' && !v._bsontype ? JSON.stringify(v).slice(0, 200) : String(v).slice(0, 200);
};
/** Field-level changes for the activity history. */
const diff = (a, b, fields) => fields
  .filter((f) => !['updatedAt', 'password', '__v'].includes(f))
  .map((field) => ({ field, from: show(a[field]), to: show(b[field]) }))
  .filter((c) => c.from !== c.to || Array.isArray(b[c.field]));

/**
 * Generic REST resource: list (search, filters, date range, pagination), read, create, update, delete.
 * Updates go through `doc.save()` so model pre-save hooks (totals, codes) always run.
 *
 * Hooks:
 *  scope(user)                  -> extra filter limiting what a user may see/edit
 *  queryFilter(query, user)     -> extra list filter built from custom query params
 *  sanitize(body, req, isNew)   -> transform incoming body
 *  beforeSave(doc, req, isNew)  -> validate / enrich before persisting
 *  afterSave(doc, req, isNew)   -> side effects (e.g. advance workflow status)
 *  beforeDelete(doc, req)       -> block or clean up deletes
 *  extend(router, helpers)      -> custom routes registered before the generic ones
 *  tx                           -> run create / update / delete in a database transaction
 *  approval                     -> { module, field, from, to, reject, amount(doc), after(doc, req) } adds /:id/approve and /:id/reject
 */
export function crud(Model, options = {}) {
  const {
    populate = [],
    search = [],
    filters = [],
    dateField,
    sort = '-createdAt',
    scope,
    queryFilter,
    sanitize,
    beforeSave,
    afterSave,
    beforeDelete,
    extend,
    tx,
    approval,
  } = options;
  const run = tx ? atomic : (fn) => fn();
  const router = express.Router();

  const scopeFilter = async (req) => (scope ? await scope(req.user) : {});

  async function findScoped(req) {
    if (!isValidId(req.params.id)) throw new ApiError(400, 'Invalid id');
    const doc = await Model.findOne({ _id: req.params.id, ...(await scopeFilter(req)) });
    if (!doc) throw new ApiError(404, `${Model.modelName} not found`);
    return doc;
  }

  const fetchPopulated = (id) => applyPopulate(Model.findById(id), populate);

  if (extend) extend(router, { findScoped, fetchPopulated });

  if (approval) {
    const { module, field = 'status', from = ['Pending'], to = 'Approved', reject = 'Rejected' } = approval;
    const pending = async (req) => {
      const doc = await findScoped(req);
      if (approval.check) approval.check(doc);
      if (!from.includes(doc[field])) throw new ApiError(400, `${doc.code || 'Record'} is already ${doc[field] || to}`);
      return doc;
    };
    router.post('/:id/approve', async (req, res) => {
      const id = await run(async () => {
        const doc = await pending(req);
        if (await approveStep(doc, module, approval.amount?.(doc) || 0, req.user, req.body?.remarks)) {
          doc[field] = to;
          if (approval.after) await approval.after(doc, req);
        }
        await doc.save();
        return doc._id;
      });
      res.json(await fetchPopulated(id));
    });
    router.post('/:id/reject', async (req, res) => {
      const doc = await pending(req);
      doc[field] = reject;
      await rejectDoc(doc, req.user, req.body?.remarks);
      res.json(await fetchPopulated(doc._id));
    });
  }
  /** Approved / Rejected are only reached through the approval routes. */
  const lockApproval = (body) => {
    const { field = 'status', to = 'Approved', reject = 'Rejected' } = approval || {};
    if (approval && approval.lock !== false && [to, reject].includes(body[field])) delete body[field];
    return body;
  };

  router.get('/', async (req, res) => {
    const { q, page = 1, limit = 25, sort: sortParam, from, to } = req.query;
    const filter = {};
    for (const f of filters) {
      const v = req.query[f];
      if (v !== undefined && v !== '') filter[f] = castFilterValue(v);
    }
    if (q && search.length) {
      const rx = { $regex: escapeRegex(q), $options: 'i' };
      filter.$or = search.map((f) => ({ [f]: rx }));
    }
    if (dateField && (from || to)) {
      filter[dateField] = {};
      if (from) filter[dateField].$gte = new Date(from);
      if (to) {
        const end = new Date(to);
        end.setUTCHours(23, 59, 59, 999);
        filter[dateField].$lte = end;
      }
    }
    if (queryFilter) Object.assign(filter, await queryFilter(req.query, req.user));
    Object.assign(filter, await scopeFilter(req));

    const lim = Math.min(Number(limit) || 25, 1000);
    const pg = Math.max(Number(page) || 1, 1);
    const [items, total] = await Promise.all([
      applyPopulate(Model.find(filter), populate)
        .sort(sortParam || sort)
        .skip((pg - 1) * lim)
        .limit(lim),
      Model.countDocuments(filter),
    ]);
    res.json({ items, total, page: pg, pages: Math.ceil(total / lim) || 1, limit: lim });
  });

  router.get('/:id', async (req, res) => {
    const doc = await findScoped(req);
    res.json(await fetchPopulated(doc._id));
  });

  router.post('/', async (req, res) => {
    const id = await run(async () => {
      let body = lockApproval(blankEnums(Model, clean(req.body), true));
      if (sanitize) body = (await sanitize(body, req, true)) || body;
      const doc = new Model(body);
      if (beforeSave) await beforeSave(doc, req, true);
      await doc.save();
      if (afterSave) await afterSave(doc, req, true);
      return doc._id;
    });
    res.status(201).json(await fetchPopulated(id));
  });

  router.put('/:id', async (req, res) => {
    const id = await run(async () => {
      const doc = await findScoped(req);
      const before = doc.toObject({ virtuals: false });
      let body = lockApproval(blankEnums(Model, clean(req.body), false));
      if (sanitize) body = (await sanitize(body, req, false, doc)) || body;
      doc.set(body);
      if (beforeSave) await beforeSave(doc, req, false);
      const fields = [...new Set(doc.modifiedPaths().map((p) => p.split('.')[0]))];
      await doc.save();
      req.changes = diff(before, doc.toObject({ virtuals: false }), fields);
      if (afterSave) await afterSave(doc, req, false);
      return doc._id;
    });
    res.json(await fetchPopulated(id));
  });

  router.delete('/:id', async (req, res) => {
    const doc = await run(async () => {
      const d = await findScoped(req);
      if (beforeDelete) await beforeDelete(d, req);
      await d.deleteOne();
      return d;
    });
    res.json({ message: 'Deleted', id: doc._id, code: doc.code || doc.name || doc.title });
  });

  return router;
}
