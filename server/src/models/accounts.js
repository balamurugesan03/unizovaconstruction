import mongoose from 'mongoose';
import { autoCode, opts, ref } from './plugins.js';
import { syncBillPaid } from './finance.js';
import { ApiError, round2 } from '../utils/helpers.js';
import { UNITS } from '../config/constants.js';

export const ACCOUNT_TYPES = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'];

/* ---------------- Chart of accounts ---------------- */
const accountSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, trim: true }, name: { type: String, required: true, trim: true },
    type: { type: String, enum: ACCOUNT_TYPES, required: true },
    group: { type: String, trim: true }, // e.g. Cash & Bank, Fixed Assets, Loans
    key: String, // set on the accounts the software posts to by itself
    isBank: { type: Boolean, default: false }, isCash: { type: Boolean, default: false },
    bankName: String, accountNo: String, ifsc: String, branch: String,
    openingBalance: { type: Number, default: 0 }, openingSide: { type: String, enum: ['Dr', 'Cr'], default: 'Dr' },
    active: { type: Boolean, default: true },
  },
  opts,
);
accountSchema.index({ tenant: 1, code: 1 }, { unique: true });
export const Account = mongoose.model('Account', accountSchema);

/* ---------------- Journal & contra vouchers ---------------- */
const journalSchema = new mongoose.Schema(
  {
    voucherType: { type: String, enum: ['Journal', 'Contra'], default: 'Journal' }, date: { type: Date, default: Date.now },
    narration: { type: String, required: true }, project: ref('Project'), reference: String,
    lines: [{ account: ref('Account', { required: true }), debit: { type: Number, default: 0, min: 0 }, credit: { type: Number, default: 0, min: 0 } }],
    total: Number, createdBy: ref('User'),
  },
  opts,
);
journalSchema.pre('validate', function () {
  const lines = this.lines.filter((l) => l.debit || l.credit);
  const dr = round2(lines.reduce((s, l) => s + (l.debit || 0), 0));
  const cr = round2(lines.reduce((s, l) => s + (l.credit || 0), 0));
  if (lines.length < 2) throw new ApiError(400, 'Enter at least one debit and one credit line');
  if (lines.some((l) => l.debit && l.credit)) throw new ApiError(400, 'A line can be debit or credit, not both');
  if (dr !== cr) throw new ApiError(400, `Debit (${dr}) and credit (${cr}) must be equal`);
  this.lines = lines;
  this.total = dr;
});
autoCode(journalSchema, (d) => (d.voucherType === 'Contra' ? 'CV' : 'JV'));
export const JournalEntry = mongoose.model('JournalEntry', journalSchema);

/* ---------------- Credit / debit notes against a bill ---------------- */
const noteSchema = new mongoose.Schema(
  {
    noteType: { type: String, enum: ['Credit', 'Debit'], required: true },
    bill: ref('Bill', { required: true }), billType: String, purchaseOrder: ref('PurchaseOrder'),
    project: ref('Project'), client: ref('Client'), vendor: ref('Vendor'), subcontractor: ref('Subcontractor'),
    date: { type: Date, default: Date.now }, reason: { type: String, required: true },
    items: [{ description: { type: String, required: true }, unit: { type: String, default: UNITS[0] }, quantity: { type: Number, default: 1, min: 0 }, rate: { type: Number, default: 0, min: 0 }, amount: Number }],
    subtotal: Number, gstPercent: { type: Number, default: 18, min: 0 }, gstAmount: Number, total: Number,
    status: { type: String, enum: ['Issued', 'Cancelled'], default: 'Issued' }, createdBy: ref('User'),
  },
  opts,
);
/** Client credit notes and vendor / contractor debit notes reduce what is payable; the other two increase it. */
noteSchema.methods.reducesBill = function () {
  return (this.billType === 'Client') === (this.noteType === 'Credit');
};
noteSchema.pre('save', function () {
  let sub = 0;
  for (const it of this.items) sub += it.amount = round2((it.quantity || 0) * (it.rate || 0));
  this.subtotal = round2(sub);
  this.gstAmount = round2((this.subtotal * (this.gstPercent || 0)) / 100);
  this.total = round2(this.subtotal + this.gstAmount);
});
noteSchema.post('save', (d) => syncBillPaid(d.bill));
noteSchema.post('deleteOne', { document: true, query: false }, (d) => syncBillPaid(d.bill));
autoCode(noteSchema, (d) => (d.noteType === 'Credit' ? 'CN' : 'DN'));
export const Note = mongoose.model('Note', noteSchema);

/* ---------------- Bank reconciliation: which book entries appeared on the bank statement ---------------- */
const bankClearSchema = new mongoose.Schema({ account: ref('Account', { required: true }), source: String, sourceId: { type: String, required: true }, clearedOn: { type: Date, required: true }, by: ref('User') }, opts);
bankClearSchema.index({ tenant: 1, account: 1, sourceId: 1 }, { unique: true });
export const BankClear = mongoose.model('BankClear', bankClearSchema);

/* ---------------- Physical stock verification & reservations ---------------- */
const stockCheckSchema = new mongoose.Schema(
  {
    project: ref('Project', { default: null }), date: { type: Date, default: Date.now }, checkedBy: ref('User'),
    items: [{ material: ref('Material', { required: true }), systemQty: Number, countedQty: { type: Number, required: true, min: 0 }, difference: Number, remarks: String }],
    status: { type: String, enum: ['Draft', 'Posted'], default: 'Draft' }, remarks: String,
  },
  opts,
);
autoCode(stockCheckSchema, 'PSV');
export const StockCheck = mongoose.model('StockCheck', stockCheckSchema);

const reservationSchema = new mongoose.Schema(
  {
    material: ref('Material', { required: true }), location: ref('Project', { default: null }), forProject: ref('Project', { required: true }),
    quantity: { type: Number, required: true, min: 0.0001 }, issued: { type: Number, default: 0 }, requiredDate: Date, remarks: String,
    status: { type: String, enum: ['Active', 'Issued', 'Released'], default: 'Active' }, reservedBy: ref('User'),
  },
  opts,
);
autoCode(reservationSchema, 'RSV');
export const Reservation = mongoose.model('Reservation', reservationSchema);
