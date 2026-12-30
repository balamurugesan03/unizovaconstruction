import mongoose from 'mongoose';
import { autoCode, approvable, master, opts, ref } from './plugins.js';
import { ApiError, round2 } from '../utils/helpers.js';
import {
  BILL_TYPES, BILL_KINDS, BILL_STATUS, PAYMENT_CATEGORIES, PAYMENT_MODES, INCOME_CATEGORIES,
} from '../config/constants.js';

/* ---------------- Bill (client invoice / purchase invoice / contractor bill) ---------------- */
const billSchema = new mongoose.Schema(
  {
    billType: { type: String, enum: BILL_TYPES, required: true },
    project: ref('Project'),
    client: ref('Client'),
    vendor: ref('Vendor'),
    subcontractor: ref('Subcontractor'),
    purchaseOrder: ref('PurchaseOrder'),
    workOrder: ref('WorkOrder'),
    measurement: ref('Measurement'),
    kind: { type: String, enum: BILL_KINDS, default: 'Tax Invoice' },
    milestone: ref('Milestone'),
    retentionOf: ref('Bill'), // on a Retention Release bill: the bill the money was held back from
    retentionBill: ref('Bill'), // on the original bill: the release bill, once raised
    convertedTo: ref('Bill'), // proforma -> tax invoice
    partyInvoiceNo: { type: String, trim: true },
    billDate: { type: Date, default: Date.now },
    dueDate: Date,
    items: [
      {
        description: { type: String, required: true },
        unit: master('LS'),
        quantity: { type: Number, default: 1 },
        rate: { type: Number, default: 0 },
        amount: Number,
      },
    ],
    subtotal: Number,
    gstPercent: { type: Number, default: 18 },
    gstAmount: Number,
    retentionPercent: { type: Number, default: 0 },
    retentionAmount: Number,
    total: Number,
    tdsPercent: { type: Number, default: 0, min: 0, max: 100 },
    tdsAmount: { type: Number, default: 0 }, // deducted at payment: lowers the balance, not the bill value
    adjustedAmount: { type: Number, default: 0 }, // credit / debit notes
    paidAmount: { type: Number, default: 0 },
    balance: Number,
    status: { type: String, enum: BILL_STATUS, default: 'Issued' },
    notes: String,
  },
  opts,
);
billSchema.methods.recalc = function () {
  let sub = 0;
  for (const it of this.items) {
    it.amount = round2((it.quantity || 0) * (it.rate || 0));
    sub += it.amount;
  }
  this.subtotal = round2(sub);
  this.gstAmount = round2((this.subtotal * Number(this.gstPercent || 0)) / 100);
  this.retentionAmount = round2((this.subtotal * Number(this.retentionPercent || 0)) / 100);
  this.total = round2(this.subtotal + this.gstAmount - this.retentionAmount);
  this.tdsAmount = round2((this.subtotal * Number(this.tdsPercent || 0)) / 100);
  this.balance = round2(this.total - this.tdsAmount - (this.adjustedAmount || 0) - (this.paidAmount || 0));
  if (!['Draft', 'Cancelled'].includes(this.status)) {
    if (this.balance <= 0.5 && (this.paidAmount > 0 || this.adjustedAmount > 0)) this.status = 'Paid';
    else if (this.paidAmount <= 0) this.status = 'Issued';
    else this.status = 'Partially Paid';
  }
};
billSchema.pre('save', async function () {
  this.recalc();
  // The same supplier / contractor invoice must not be entered twice
  if (this.partyInvoiceNo && this.billType !== 'Client' && (this.isNew || this.isModified('partyInvoiceNo')) && this.status !== 'Cancelled') {
    const same = await mongoose.model('Bill').findOne({
      _id: { $ne: this._id }, billType: this.billType, vendor: this.vendor || null, subcontractor: this.subcontractor || null,
      partyInvoiceNo: this.partyInvoiceNo, status: { $ne: 'Cancelled' }, ...(this.tenant && { tenant: this.tenant }),
    }).select('code').lean();
    if (same) throw new ApiError(409, `Invoice no. ${this.partyInvoiceNo} is already entered as ${same.code}`);
  }
});
const BILL_PREFIX = { Client: 'INV', Vendor: 'PB', Contractor: 'CB' };
autoCode(billSchema, (doc) => (doc.kind === 'Proforma' ? 'PI' : BILL_PREFIX[doc.billType] || 'BILL'));
approvable(billSchema);
export const Bill = mongoose.model('Bill', billSchema);

/* ---------------- Payment ---------------- */
const paymentSchema = new mongoose.Schema(
  {
    direction: { type: String, enum: ['In', 'Out'] },
    category: { type: String, enum: PAYMENT_CATEGORIES, required: true },
    bill: ref('Bill'),
    project: ref('Project'),
    client: ref('Client'),
    vendor: ref('Vendor'),
    subcontractor: ref('Subcontractor'),
    worker: ref('Worker'),
    employee: ref('Employee'),
    workOrder: ref('WorkOrder'), // contractor advances
    account: ref('Account'), // cash / bank account used; blank = default for the mode
    advanceAdjusted: { type: Number, default: 0, min: 0 }, // labour advance recovered from this wage payment
    amount: { type: Number, required: true, min: 0, validate: [function (v) { return v > 0 || this.advanceAdjusted > 0; }, 'Amount must be more than zero'] },
    date: { type: Date, default: Date.now },
    mode: { type: String, enum: PAYMENT_MODES, default: 'Bank Transfer' },
    reference: String,
    notes: String,
    recordedBy: ref('User'),
  },
  opts,
);
paymentSchema.pre('save', async function () {
  this.direction = INCOME_CATEGORIES.includes(this.category) ? 'In' : 'Out';
  // Inherit party / project from the linked bill so reports stay consistent.
  if (this.bill) {
    const bill = await Bill.findById(this.bill).lean();
    if (bill) {
      this.project = this.project || bill.project;
      this.client = this.client || bill.client;
      this.vendor = this.vendor || bill.vendor;
      this.subcontractor = this.subcontractor || bill.subcontractor;
    }
  }
});

export async function syncBillPaid(billId) {
  if (!billId) return;
  const bill = await Bill.findById(billId);
  if (!bill) return;
  const [agg] = await Payment.aggregate([
    { $match: { bill: bill._id } },
    { $group: { _id: null, sum: { $sum: '$amount' } } },
  ]);
  bill.paidAmount = round2(agg?.sum || 0);
  const notes = await mongoose.model('Note').find({ bill: bill._id, status: 'Issued' });
  bill.adjustedAmount = round2(notes.reduce((s, n) => s + (n.reducesBill() ? n.total : -n.total), 0));
  await bill.save();
}
paymentSchema.post('save', (doc) => syncBillPaid(doc.bill));
paymentSchema.post('deleteOne', { document: true, query: false }, (doc) => syncBillPaid(doc.bill));
autoCode(paymentSchema, (doc) => (INCOME_CATEGORIES.includes(doc.category) ? 'RCPT' : 'PAY'));
export const Payment = mongoose.model('Payment', paymentSchema);

/* ---------------- Expense ---------------- */
const expenseSchema = new mongoose.Schema(
  {
    project: ref('Project'),
    site: ref('Site'),
    category: master('Site Expense'),
    description: { type: String, required: true },
    amount: { type: Number, required: true, min: 0 },
    date: { type: Date, default: Date.now },
    paidTo: String,
    mode: { type: String, enum: PAYMENT_MODES, default: 'Cash' },
    receipt: String,
    recordedBy: ref('User'),
    account: ref('Account'),
    // Expenses recorded before approvals existed have no status and count as approved
    approvalStatus: { type: String, enum: ['Pending', 'Approved', 'Rejected'] },
    reimbursable: { type: Boolean, default: false }, // paid from an employee's own pocket
    employee: ref('Employee'),
    reimbursedAt: Date,
    reimburseMode: { type: String, enum: PAYMENT_MODES },
    equipmentLog: ref('EquipmentLog'),
  },
  opts,
);
approvable(expenseSchema, ['amount', 'category', 'project']);
autoCode(expenseSchema, 'EXP');
export const Expense = mongoose.model('Expense', expenseSchema);
