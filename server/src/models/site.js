import mongoose from 'mongoose';
import { autoCode, approvable, opts, ref } from './plugins.js';
import { round2 } from '../utils/helpers.js';
import { SITE_STATUS, PRIORITIES, INCIDENT_TYPES } from '../config/constants.js';

const S = (fields) => new mongoose.Schema(fields, opts);
const model = (name, schema, prefix) => {
  if (prefix) autoCode(schema, prefix);
  return mongoose.model(name, schema);
};
const project = ref('Project', { required: true, index: true });
const site = ref('Site');
const checklist = [{ item: { type: String, required: true }, result: { type: String, enum: ['Pass', 'Fail', 'N/A', null] }, remarks: String }];

/* ---------------- Sites ---------------- */
export const Site = model('Site', S({
  project, name: { type: String, required: true, trim: true },
  address: String, city: String, mapLink: String, areaSqft: Number,
  engineer: ref('User'), supervisor: ref('User'),
  startDate: Date, endDate: Date,
  status: { type: String, enum: SITE_STATUS, default: 'Active' },
  progress: { type: Number, min: 0, max: 100, default: 0 },
  handedOverOn: Date, notes: String, photos: [String],
}), 'SITE');

const siteIssue = S({
  project, site,
  kind: { type: String, enum: ['Issue', 'Instruction'], default: 'Issue' },
  title: { type: String, required: true }, description: String,
  priority: { type: String, enum: PRIORITIES, default: 'Medium' },
  raisedBy: ref('User'), assignedTo: ref('User'), dueDate: Date,
  status: { type: String, enum: ['Open', 'In Progress', 'Resolved', 'Closed'], default: 'Open' },
  resolution: String, resolvedAt: Date, photos: [String],
});
siteIssue.pre('save', function () {
  if (this.isModified('status')) this.resolvedAt = ['Resolved', 'Closed'].includes(this.status) ? this.resolvedAt || new Date() : undefined;
});
export const SiteIssue = model('SiteIssue', siteIssue, 'SI');

const handover = S({
  project, site,
  type: { type: String, enum: ['Site Handover', 'Project Handover', 'Project Closure'], default: 'Site Handover' },
  date: { type: Date, default: Date.now }, handedOverBy: ref('User'), receivedBy: String,
  checklist, snags: String, files: [String],
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' }, createdBy: ref('User'),
});
approvable(handover, ['checklist', 'type']);
export const Handover = model('Handover', handover, 'HO');

/* ---------------- Milestones ---------------- */
export const Milestone = model('Milestone', S({
  project, title: { type: String, required: true }, description: String, dueDate: Date,
  amount: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['Pending', 'Achieved', 'Billed'], default: 'Pending' },
  achievedOn: Date, bill: ref('Bill'),
}), 'MS');

/* ---------------- Quality ---------------- */
export const ChecklistTemplate = model('ChecklistTemplate', S({
  name: { type: String, required: true }, type: { type: String, enum: ['Quality', 'Safety', 'Handover'], default: 'Quality' },
  items: [{ item: { type: String, required: true } }],
}), 'CKL');

const inspection = S({
  project, site,
  type: { type: String, enum: ['Work', 'Material', 'Concrete Test', 'Site'], default: 'Work' },
  title: { type: String, required: true }, date: { type: Date, default: Date.now }, inspector: ref('User'), location: String,
  material: ref('Material'), sampleNo: String, grade: String,
  requiredStrength: Number, strength7: Number, strength28: Number, // N/mm²
  checklist,
  result: { type: String, enum: ['Pending', 'Pass', 'Fail', 'Conditional'], default: 'Pending' },
  status: { type: String, enum: ['Scheduled', 'Completed', 'Approved', 'Rejected'], default: 'Scheduled' },
  remarks: String, photos: [String], createdBy: ref('User'),
});
inspection.pre('save', function () {
  // The result follows from the readings; it can still be set by hand when there are none
  if (this.type === 'Concrete Test' && this.requiredStrength && this.strength28) this.result = this.strength28 >= this.requiredStrength ? 'Pass' : 'Fail';
  else if (this.checklist.some((c) => c.result === 'Fail')) this.result = this.result === 'Conditional' ? 'Conditional' : 'Fail';
  else if (this.checklist.length && this.checklist.every((c) => c.result)) this.result = 'Pass';
});
approvable(inspection, ['checklist', 'result']);
export const Inspection = model('Inspection', inspection, 'QI');

const ncr = S({
  project, site, inspection: ref('Inspection'),
  type: { type: String, enum: ['Defect', 'Non-Conformance'], default: 'Defect' },
  title: { type: String, required: true }, description: String, location: String,
  severity: { type: String, enum: PRIORITIES, default: 'Medium' },
  rootCause: String, correctiveAction: String, preventiveAction: String,
  raisedBy: ref('User'), assignedTo: ref('User'), dueDate: Date,
  status: { type: String, enum: ['Open', 'Action Taken', 'Closed'], default: 'Open' }, closedAt: Date, photos: [String],
});
ncr.pre('save', function () {
  this.closedAt = this.status === 'Closed' ? this.closedAt || new Date() : undefined;
});
ncr.pre('validate', function () {
  if (this.status === 'Closed' && !this.correctiveAction) this.invalidate('correctiveAction', 'Enter the corrective action before closing');
});
export const Ncr = model('Ncr', ncr, 'NCR');

/* ---------------- Safety ---------------- */
const safetyInspection = S({
  project, site, date: { type: Date, default: Date.now }, title: { type: String, default: 'Safety inspection' }, inspector: ref('User'),
  checklist, score: Number, hazards: String, action: String,
  status: { type: String, enum: ['Open', 'Closed'], default: 'Open' }, photos: [String],
});
safetyInspection.pre('save', function () {
  const rated = this.checklist.filter((c) => ['Pass', 'Fail'].includes(c.result));
  this.score = rated.length ? Math.round((rated.filter((c) => c.result === 'Pass').length / rated.length) * 100) : undefined;
});
export const SafetyInspection = model('SafetyInspection', safetyInspection, 'SFI');

export const SafetyIncident = model('SafetyIncident', S({
  project, site, date: { type: Date, default: Date.now }, type: { type: String, enum: INCIDENT_TYPES, default: 'Incident' },
  severity: { type: String, enum: PRIORITIES, default: 'Medium' },
  title: { type: String, required: true }, description: String, worker: ref('Worker'), personName: String, injury: String,
  lostDays: { type: Number, default: 0 }, penalty: { type: Number, default: 0 }, action: String, reportedBy: ref('User'),
  status: { type: String, enum: ['Open', 'Investigating', 'Closed'], default: 'Open' }, photos: [String],
}), 'INC');

export const SafetyTraining = model('SafetyTraining', S({
  project, title: { type: String, required: true }, date: { type: Date, default: Date.now }, trainer: String, topics: String,
  attendees: [ref('Worker')], otherAttendees: { type: Number, default: 0 }, files: [String],
}), 'TRN');

export const PpeIssue = model('PpeIssue', S({
  project: ref('Project'), worker: ref('Worker', { required: true }), item: { type: String, required: true }, size: String,
  quantity: { type: Number, default: 1, min: 1 }, date: { type: Date, default: Date.now }, returnedOn: Date, remarks: String,
}), 'PPE');

const risk = S({
  project, activity: { type: String, required: true }, hazard: { type: String, required: true },
  likelihood: { type: Number, min: 1, max: 5, default: 3 }, impact: { type: Number, min: 1, max: 5, default: 3 },
  score: Number, level: String, controls: String, responsible: ref('User'), reviewDate: Date,
  status: { type: String, enum: ['Open', 'Controlled', 'Closed'], default: 'Open' },
});
risk.pre('save', function () {
  this.score = round2(this.likelihood * this.impact);
  this.level = this.score >= 15 ? 'Critical' : this.score >= 10 ? 'High' : this.score >= 5 ? 'Medium' : 'Low';
});
export const RiskAssessment = model('RiskAssessment', risk, 'RSK');

export const EmergencyContact = model('EmergencyContact', S({
  project: ref('Project'), name: { type: String, required: true }, type: { type: String, default: 'Hospital' }, phone: { type: String, required: true }, altPhone: String, address: String,
}));
