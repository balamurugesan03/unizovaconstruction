import { Bill } from '../models/index.js';
import { ApiError } from '../utils/helpers.js';
import { needsApproval } from './approval.js';

/** Creates a bill from another record. It waits as a draft when the company's approval workflow covers it. */
export async function createBill(data) {
  const bill = new Bill(data);
  bill.recalc();
  if (await needsApproval('bills', bill.total)) bill.status = 'Draft';
  await bill.save();
  return bill;
}

/** Bills the money held back on a bill (GST was already charged on the full value). */
export async function releaseRetention(bill) {
  if (['Draft', 'Cancelled'].includes(bill.status)) throw new ApiError(400, `Bill is ${bill.status}`);
  if (!(bill.retentionAmount > 0)) throw new ApiError(400, 'No retention was held on this bill');
  if (bill.retentionBill) throw new ApiError(409, 'Retention of this bill is already released');
  const release = await createBill({
    billType: bill.billType, kind: 'Retention Release', retentionOf: bill._id,
    project: bill.project, client: bill.client, vendor: bill.vendor, subcontractor: bill.subcontractor, workOrder: bill.workOrder,
    dueDate: new Date(Date.now() + 15 * 864e5), gstPercent: 0,
    items: [{ description: `Release of retention held on ${bill.code}`, unit: 'LS', quantity: 1, rate: bill.retentionAmount }],
  });
  bill.retentionBill = release._id;
  await bill.save();
  return release;
}
