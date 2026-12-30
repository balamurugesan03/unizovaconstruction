import express from 'express';
import { crud } from '../utils/crud.js';
import { guard } from '../middleware/auth.js';
import { Account, JournalEntry, BankClear, Payment, Expense } from '../models/index.js';
import { chart, balances, reconciliation } from '../services/ledger.js';
import { ApiError, endOfDay, isValidId } from '../utils/helpers.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });

// Cash & bank accounts for payment forms (names only)
router.get('/accounts/cash-bank', guard('payments', 'view'), async (_req, res) => {
  const items = (await chart()).filter((a) => a.active && (a.isCash || a.isBank)).map(({ _id, code, name, isCash, isBank }) => ({ _id, code, name, isCash, isBank }));
  res.json({ items, total: items.length });
});

/** Chart of accounts with today's balance. */
router.get('/accounts/balances', guard('accounts'), async (_req, res) => {
  const items = (await balances()).map((b) => ({ ...b.account, balance: b.closing }));
  res.json({ items, total: items.length });
});

router.use('/accounts/chart', guard('accounts'), async (req, _res, next) => {
  if (req.method === 'GET') await chart(); // makes sure the standard accounts exist
  next();
}, crud(Account, {
  search: ['name', 'code', 'group'],
  filters: ['type', 'group', 'isBank', 'isCash', 'active'],
  sort: 'code',
  sanitize: ({ key, code, ...body }) => body,
  beforeSave: async (doc, req, isNew) => {
    const code = String(req.body.code || '').trim();
    if (code && (isNew || !doc.key)) doc.code = code;
    if (!isNew && doc.key && doc.isModified('type')) throw new ApiError(400, 'The type of a standard account cannot be changed');
    if ((doc.isBank || doc.isCash) && doc.type !== 'Asset' && doc.type !== 'Liability') throw new ApiError(400, 'Cash and bank accounts must be of type Asset (or Liability for an overdraft)');
  },
  beforeDelete: async (doc) => {
    if (doc.key) throw new ApiError(400, 'Standard accounts cannot be deleted');
    const used = (await JournalEntry.exists({ 'lines.account': doc._id })) || (await Payment.exists({ account: doc._id })) || (await Expense.exists({ account: doc._id }));
    if (used) throw new ApiError(400, 'This account has entries. Mark it inactive instead.');
  },
}));

router.use('/accounts/journals', guard('accounts'), crud(JournalEntry, {
  populate: [P('lines.account'), P('project'), P('createdBy', 'name')],
  search: ['code', 'narration', 'reference'],
  filters: ['voucherType', 'project'],
  dateField: 'date',
  sort: '-date',
  sanitize: ({ createdBy, ...body }, req, isNew) => (isNew ? { ...body, createdBy: req.user._id } : body),
  beforeSave: async (doc) => {
    const list = new Map((await chart()).map((a) => [String(a._id), a]));
    for (const l of doc.lines) {
      const a = list.get(String(l.account));
      if (!a) throw new ApiError(400, 'Select the account on every line');
      if (doc.voucherType === 'Contra' && !(a.isCash || a.isBank)) throw new ApiError(400, 'A contra entry only moves money between cash and bank accounts');
    }
  },
}));

/* ---------------- Bank reconciliation ---------------- */
router.get('/accounts/reconciliation', guard('accounts'), async (req, res) => {
  if (!isValidId(req.query.account)) throw new ApiError(400, 'Select a bank account');
  res.json(await reconciliation(req.query.account, req.query.to ? endOfDay(req.query.to) : undefined));
});
router.post('/accounts/reconciliation', guard('accounts', 'edit'), async (req, res) => {
  const { account, key, clearedOn } = req.body || {};
  if (!isValidId(account) || !(await Account.exists({ _id: account, isBank: true }))) throw new ApiError(400, 'Select a bank account');
  if (!/^[A-Za-z]+:[\w|-]+$/.test(key || '')) throw new ApiError(400, 'Select an entry');
  if (clearedOn) await BankClear.findOneAndUpdate({ account, sourceId: key }, { clearedOn, by: req.user._id }, { upsert: true });
  else await BankClear.deleteOne({ account, sourceId: key });
  res.json({ message: 'Saved' });
});

export default router;
