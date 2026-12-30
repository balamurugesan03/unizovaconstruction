import mongoose from 'mongoose';
import { autoCode, opts, ref } from './plugins.js';
import { EQUIPMENT_CATEGORIES, EQUIPMENT_STATUS, EQUIPMENT_LOG_TYPES } from '../config/constants.js';

const equipmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    category: { type: String, enum: EQUIPMENT_CATEGORIES, default: 'Other' },
    ownership: { type: String, enum: ['Owned', 'Rented'], default: 'Owned' },
    regNo: String, make: String, model: String, serialNo: String,
    purchaseDate: Date, purchaseCost: { type: Number, default: 0 },
    vendor: ref('Vendor'), rentalRate: { type: Number, default: 0 }, rentalUnit: { type: String, enum: ['Hour', 'Day', 'Month'], default: 'Day' },
    currentProject: ref('Project', { default: null }), operator: String,
    status: { type: String, enum: EQUIPMENT_STATUS, default: 'Available' },
    totalHours: { type: Number, default: 0 }, nextServiceDate: Date, insuranceExpiry: Date, files: [String], notes: String,
  },
  opts,
);
autoCode(equipmentSchema, 'EQP');
export const Equipment = mongoose.model('Equipment', equipmentSchema);

/* Allocation / transfer / return history */
const moveSchema = new mongoose.Schema(
  {
    equipment: ref('Equipment', { required: true, index: true }),
    type: { type: String, enum: ['Allocation', 'Transfer', 'Return'], required: true },
    date: { type: Date, default: Date.now }, fromProject: ref('Project', { default: null }), toProject: ref('Project', { default: null }),
    operator: String, expectedReturn: Date, remarks: String, by: ref('User'),
  },
  opts,
);
autoCode(moveSchema, 'EQM');
export const EquipmentMove = mongoose.model('EquipmentMove', moveSchema);

/* Usage hours, fuel, maintenance, repairs and rent. A cost becomes a project expense. */
const logSchema = new mongoose.Schema(
  {
    equipment: ref('Equipment', { required: true, index: true }), project: ref('Project'),
    date: { type: Date, default: Date.now }, type: { type: String, enum: EQUIPMENT_LOG_TYPES, default: 'Usage' },
    hours: { type: Number, default: 0, min: 0 }, fuelLitres: { type: Number, default: 0, min: 0 },
    cost: { type: Number, default: 0, min: 0 }, paidTo: String, operator: String, description: String, nextServiceDate: Date,
    expense: ref('Expense'), dailyReport: ref('DailyReport'), recordedBy: ref('User'),
  },
  opts,
);
autoCode(logSchema, 'EQL');
export const EquipmentLog = mongoose.model('EquipmentLog', logSchema);
