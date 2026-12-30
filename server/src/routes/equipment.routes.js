import express from 'express';
import { crud } from '../utils/crud.js';
import { guard } from '../middleware/auth.js';
import { hasPermission } from '../config/permissions.js';
import { needsApproval } from '../services/approval.js';
import { atomicRoute } from '../utils/txn.js';
import { Equipment, EquipmentMove, EquipmentLog, Expense } from '../models/index.js';
import { ApiError } from '../utils/helpers.js';
import { syncEquipmentHours } from './projects.routes.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });

router.use('/equipment', guard('equipment'), crud(Equipment, {
  populate: [P('currentProject'), P('vendor')],
  search: ['name', 'code', 'regNo', 'serialNo', 'make'],
  filters: ['category', 'ownership', 'status', 'currentProject', 'vendor'],
  sort: 'name',
  sanitize: ({ totalHours, currentProject, ...body }) => body, // location changes only through allocate / transfer / return
  beforeDelete: async (doc) => {
    if ((await EquipmentLog.exists({ equipment: doc._id })) || (await EquipmentMove.exists({ equipment: doc._id }))) {
      throw new ApiError(400, 'Equipment has history. Mark it Retired instead.');
    }
  },
  extend: (r, { findScoped, fetchPopulated }) => {
    // Allocate to a project, transfer to another one, or return to the yard
    r.post('/:id/move', atomicRoute(async (req) => {
      const e = await findScoped(req);
      const { toProject = null, date, operator, expectedReturn, remarks } = req.body || {};
      if (['Maintenance', 'Retired'].includes(e.status) && toProject) throw new ApiError(400, `Equipment is in ${e.status}`);
      if (String(e.currentProject || '') === String(toProject || '')) throw new ApiError(400, toProject ? 'Equipment is already at this project' : 'Equipment is already in the yard');
      const type = !toProject ? 'Return' : e.currentProject ? 'Transfer' : 'Allocation';
      await EquipmentMove.create({ equipment: e._id, type, date: date || new Date(), fromProject: e.currentProject, toProject: toProject || null, operator, expectedReturn: expectedReturn || undefined, remarks, by: req.user._id });
      e.set({ currentProject: toProject || null, operator: toProject ? operator || e.operator : undefined, status: toProject ? 'In Use' : e.status === 'In Use' ? 'Available' : e.status });
      await e.save();
      return () => fetchPopulated(e._id);
    }));
    r.get('/:id/history', async (req, res) => {
      const e = await findScoped(req);
      const [moves, logs] = await Promise.all([
        EquipmentMove.find({ equipment: e._id }).populate([P('fromProject'), P('toProject'), P('by', 'name')]).sort('-date').lean(),
        EquipmentLog.find({ equipment: e._id }).populate([P('project'), P('recordedBy', 'name')]).sort('-date').limit(200).lean(),
      ]);
      res.json({ equipment: await fetchPopulated(e._id), moves, logs });
    });
  },
}));

const CATEGORY = { Fuel: 'Fuel', Rental: 'Equipment Rent', Maintenance: 'Machinery', Repair: 'Machinery' };

router.use('/equipment-logs', guard('equipmentLogs'), crud(EquipmentLog, {
  populate: [P('equipment', 'name code regNo'), P('project'), P('expense', 'code approvalStatus'), P('recordedBy', 'name')],
  search: ['code', 'description', 'paidTo'],
  filters: ['equipment', 'project', 'type'],
  dateField: 'date',
  sort: '-date',
  tx: true,
  sanitize: ({ expense, dailyReport, recordedBy, ...body }, req, isNew) => (isNew ? { ...body, recordedBy: req.user._id } : body),
  beforeSave: async (doc, _req, isNew) => {
    if (doc.dailyReport) throw new ApiError(400, 'These hours come from a daily site report. Change them there.');
    const e = await Equipment.findById(doc.equipment);
    if (!e) throw new ApiError(400, 'Select the equipment');
    if (!isNew && doc.isModified('equipment')) throw new ApiError(400, 'Delete this entry and add it to the other equipment');
    if (!doc.project) doc.project = e.currentProject || undefined;
    if (doc.type === 'Usage' && doc.cost) throw new ApiError(400, 'Enter costs as Fuel, Maintenance, Repair or Rental');
    if (doc.type === 'Usage' && !(doc.hours > 0)) throw new ApiError(400, 'Enter the hours used');
    if (doc.type !== 'Usage' && !(doc.cost > 0)) throw new ApiError(400, 'Enter the cost');
    if (['Maintenance', 'Repair'].includes(doc.type) && doc.nextServiceDate) {
      e.nextServiceDate = doc.nextServiceDate;
      await e.save();
    }
  },
  // The cost becomes a project expense, so it reaches the project cost, cash book and profit & loss
  afterSave: async (doc, req) => {
    await syncEquipmentHours(doc.equipment);
    let ex = doc.expense && (await Expense.findById(doc.expense));
    if (ex?.reimbursedAt) throw new ApiError(400, 'The expense of this entry is already reimbursed');
    if (!(doc.cost > 0)) {
      if (ex) await ex.deleteOne();
      if (doc.expense) await EquipmentLog.updateOne({ _id: doc._id }, { $unset: { expense: 1 } });
      return;
    }
    const e = await Equipment.findById(doc.equipment).lean();
    const changed = !ex || ex.amount !== doc.cost;
    ex = ex || new Expense({ equipmentLog: doc._id, recordedBy: req.user._id });
    ex.set({ project: doc.project, category: CATEGORY[doc.type], amount: doc.cost, date: doc.date, paidTo: doc.paidTo, description: `${doc.type}: ${e.name} (${e.code})${doc.description ? ` · ${doc.description}` : ''}` });
    if (changed) ex.approvalStatus = hasPermission(req.user.role, 'expenses', 'approve') && !(await needsApproval('expenses', doc.cost)) ? 'Approved' : 'Pending';
    await ex.save();
    if (!doc.expense) await EquipmentLog.updateOne({ _id: doc._id }, { expense: ex._id });
  },
  beforeDelete: async (doc) => {
    if (doc.dailyReport) throw new ApiError(400, 'These hours come from a daily site report. Change them there.');
    if (doc.expense) {
      const ex = await Expense.findById(doc.expense);
      if (ex?.reimbursedAt) throw new ApiError(400, 'The expense of this entry is already reimbursed');
      if (ex) await ex.deleteOne();
    }
    const { hours } = doc;
    if (doc.type === 'Usage' && hours) await Equipment.updateOne({ _id: doc.equipment }, { $inc: { totalHours: -hours } });
  },
}));

export default router;
