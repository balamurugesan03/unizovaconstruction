/* Platform-level models used by the Unizova Super Admin panel (/admin).
   They are NOT tenant-scoped (`skipTenant`): one record set for the whole platform. */
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { opts, ref, autoCode } from './plugins.js';

const platformOpts = { ...opts, skipTenant: true };

export const BILLING_CYCLES = { Monthly: 1, Quarterly: 3, 'Half-yearly': 6, Yearly: 12 };
export const LICENSE_TYPES = ['Trial', 'Subscription', 'Lifetime'];
export const PAYMENT_MODES = ['UPI', 'Bank Transfer', 'Cash', 'Cheque', 'Card', 'Other'];

/* ---------- Platform admins (Unizova staff who run the panel) ---------- */
const platformAdminSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: 6, select: false },
    active: { type: Boolean, default: true },
    lastLogin: Date,
  },
  platformOpts,
);
platformAdminSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 10);
});
platformAdminSchema.methods.matchPassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};
platformAdminSchema.set('toJSON', { virtuals: true, transform: (_d, ret) => { delete ret.password; return ret; } });
export const PlatformAdmin = mongoose.model('PlatformAdmin', platformAdminSchema);

/* ---------- Plans ---------- */
const planSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: String,
    billingCycle: { type: String, enum: Object.keys(BILLING_CYCLES), default: 'Monthly' },
    price: { type: Number, default: 0, min: 0 }, // per billing cycle
    oneTimePrice: { type: Number, default: 0, min: 0 }, // lifetime / one-time settlement price
    maxUsers: { type: Number, default: 0, min: 0 }, // 0 = unlimited
    features: [String],
    active: { type: Boolean, default: true },
  },
  platformOpts,
);
planSchema.virtual('months').get(function () {
  return BILLING_CYCLES[this.billingCycle] || 1;
});
export const Plan = mongoose.model('Plan', planSchema);

/* ---------- Tenants (client companies) ---------- */
const tenantSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    logo: String,
    themeColor: { type: String, default: '#16a34a', match: [/^#[0-9a-fA-F]{6}$/, 'Theme colour must be a hex value like #16a34a'] },
    contactName: String,
    contactEmail: { type: String, lowercase: true, trim: true },
    contactPhone: String,
    address: String,
    gstin: String,
    status: { type: String, enum: ['Active', 'Suspended'], default: 'Active' },
    plan: ref('Plan'),
    licenseType: { type: String, enum: LICENSE_TYPES, default: 'Trial' },
    expiresAt: Date, // empty for Lifetime
    maxUsers: { type: Number, default: 0, min: 0 }, // 0 = unlimited
    notes: String,
  },
  platformOpts,
);
autoCode(tenantSchema, 'UZ'); // UZ-0001 (platform counters are not tenant-prefixed)

/** Why this company cannot use the ERP right now (null = allowed). */
tenantSchema.methods.blockReason = function () {
  if (this.status === 'Suspended') return 'Your company account is suspended. Please contact Unizova support.';
  if (this.licenseType !== 'Lifetime' && this.expiresAt && this.expiresAt < new Date()) {
    return `Your ${this.licenseType === 'Trial' ? 'trial' : 'subscription'} expired on ${this.expiresAt.toLocaleDateString('en-IN')}. Please renew to continue.`;
  }
  return null;
};
export const Tenant = mongoose.model('Tenant', tenantSchema);

/* ---------- Payments received from client companies ---------- */
const tenantPaymentSchema = new mongoose.Schema(
  {
    tenant: ref('Tenant', { required: true, index: true }),
    plan: ref('Plan'),
    kind: { type: String, enum: ['Subscription', 'One-time'], required: true },
    periods: { type: Number, default: 1, min: 1 }, // billing cycles bought (Subscription)
    amount: { type: Number, required: true, min: 0 },
    mode: { type: String, enum: PAYMENT_MODES, default: 'UPI' },
    reference: String,
    paidOn: { type: Date, default: Date.now },
    validFrom: Date,
    validTo: Date, // empty for One-time (lifetime)
    notes: String,
    recordedBy: ref('PlatformAdmin'),
  },
  platformOpts,
);
autoCode(tenantPaymentSchema, 'UZP');
export const TenantPayment = mongoose.model('TenantPayment', tenantPaymentSchema);
