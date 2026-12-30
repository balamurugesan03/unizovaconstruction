import mongoose from 'mongoose';
import { opts } from './plugins.js';

export { default as User } from './User.js';
export * from './sales.js';
export * from './project.js';
export * from './inventory.js';
export * from './workforce.js';
export * from './finance.js';
export * from './crm.js';
export * from './hr.js';
export * from './admin.js';
export * from './site.js';
export * from './equipment.js';
export * from './comm.js';
export * from './accounts.js';

/* Single-document company settings (letterhead for quotations / invoices) */
const settingSchema = new mongoose.Schema(
  {
    key: { type: String, default: 'company' },
    companyName: { type: String, default: 'Unizova' },
    tagline: { type: String, default: 'Design · Build · Deliver' },
    address: { type: String, default: '' },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    gstin: { type: String, default: '' },
    bankDetails: { type: String, default: '' },
    currency: { type: String, default: 'INR' },
    pan: { type: String, default: '' },
    registrationNo: { type: String, default: '' },
    state: { type: String, default: '' },
    website: { type: String, default: '' },
    fyStartMonth: { type: Number, default: 4, min: 1, max: 12 },
    defaultGst: { type: Number, default: 18, min: 0, max: 100 },
    defaultTds: { type: Number, default: 0, min: 0, max: 100 },
    // Extra choices added to the built-in lists: { units: [], materialCategories: [], … }
    masters: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Document numbering: { INV: { prefix: 'UZ/INV', digits: 4, fy: true } }
    numberSeries: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  opts,
);
settingSchema.index({ tenant: 1, key: 1 }, { unique: true });
export const Setting = mongoose.model('Setting', settingSchema);

export * from './platform.js';
