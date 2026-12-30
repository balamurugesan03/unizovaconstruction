import express from 'express';
import fs from 'fs';
import path from 'path';
import { crud } from '../utils/crud.js';
import { guard, allowRoles } from '../middleware/auth.js';
import { scopes } from '../services/scope.js';
import { projectFinancials, finFor } from '../services/finance.js';
import { stockLevels, recordStock } from '../services/stock.js';

import {
  Project, Task, DailyReport, Room, Document, Boq, Quotation, Material, Attendance, WorkOrder, Ticket, StockTxn, Equipment, EquipmentLog, Site, Comment,
} from '../models/index.js';
import { ApiError, isValidId, startOfDay } from '../utils/helpers.js';
import { notify } from '../services/notify.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });

/* ---------------- Projects ---------------- */
router.use(
  '/projects',
  guard('projects'),
  crud(Project, {
    populate: [P('client', 'name code phone email'), P('manager', 'name email phone'), P('engineer', 'name'), P('branch'), P('team', 'name role'), P('quotation', 'code version grandTotal')],
    search: ['name', 'code', 'siteAddress', 'city'],
    filters: ['status', 'projectType', 'client', 'manager', 'engineer', 'branch', 'priority'],
    scope: scopes.projects,
    beforeDelete: async (doc) => {
      if (await Task.exists({ project: doc._id })) throw new ApiError(400, 'Project has tasks. Mark it Cancelled instead of deleting.');
    },
    extend: (r, { findScoped }) => {
      r.get('/:id/summary', async (req, res) => {
        const project = await findScoped(req);
        const id = project._id;
        const today = startOfDay();
        const [fin, taskAgg, overdue, boq, reports, stock, materials, labourDays, workOrders] = await Promise.all([
          projectFinancials([id]),
          Task.aggregate([{ $match: { project: id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
          Task.countDocuments({ project: id, status: { $ne: 'Done' }, dueDate: { $lt: today } }),
          Boq.findOne({ project: id }).select('code costTotal materialTotal labourTotal otherExpenses total').lean(),
          DailyReport.find({ project: id }).sort('-date').limit(5).populate('submittedBy', 'name').lean(),
          stockLevels({ location: String(id) }),
          Material.find().select('name unit code category rate').lean(),
          Attendance.aggregate([
            { $match: { project: id, status: { $ne: 'Absent' } } },
            { $group: { _id: null, days: { $sum: { $cond: [{ $eq: ['$status', 'Half Day'] }, 0.5, 1] } } } },
          ]),
          WorkOrder.find({ project: id }).populate('subcontractor', 'name').select('code title contractAmount progress status').lean(),
        ]);
        const matMap = new Map(materials.map((m) => [String(m._id), m]));
        const tasks = Object.fromEntries(taskAgg.map((t) => [t._id, t.count]));
        res.json({
          finance: finFor(fin, id),
          tasks: { ...tasks, total: taskAgg.reduce((s, t) => s + t.count, 0), overdue },
          boq,
          reports,
          labourDays: labourDays[0]?.days || 0,
          workOrders,
          stock: stock
            .filter((s) => s.quantity !== 0)
            .map((s) => ({ ...s, material: matMap.get(s.material) })),
        });
      });
    },
  }),
);

/* ---------------- Task comments (everyone who can see the task, workers included) ---------------- */
const visibleTask = async (req) => {
  if (!isValidId(req.params.id)) throw new ApiError(400, 'Invalid id');
  const t = await Task.findOne({ _id: req.params.id, ...(await scopes.tasks(req.user)) });
  if (!t) throw new ApiError(404, 'Task not found');
  return t;
};
router.get('/tasks/:id/comments', guard('tasks', 'view'), async (req, res) => {
  const t = await visibleTask(req);
  res.json({ items: await Comment.find({ task: t._id }).populate('by', 'name role').sort('createdAt').lean() });
});
router.post('/tasks/:id/comments', guard('tasks', 'view'), async (req, res) => {
  const t = await visibleTask(req);
  const c = await Comment.create({ task: t._id, by: req.user._id, text: String(req.body.text || '').trim() });
  const others = [t.assignedTo, ...(await Comment.find({ task: t._id }).distinct('by'))].filter((x) => x && String(x) !== String(req.user._id));
  notify(others, { category: 'Task comment', severity: 'low', title: `${req.user.name} commented on ${t.title}`, message: c.text.slice(0, 200), link: `/projects/${t.project}?tab=tasks` });
  res.status(201).json(await c.populate('by', 'name role'));
});

/* ---------------- Tasks ---------------- */
router.use(
  '/tasks',
  guard('tasks'),
  crud(Task, {
    populate: [P('project'), P('assignedTo', 'name role'), P('dependsOn', 'title code status'), P('parent', 'title code')],
    search: ['title', 'code', 'area', 'team'],
    filters: ['project', 'status', 'priority', 'assignedTo', 'area', 'parent'],
    dateField: 'dueDate',
    sort: 'dueDate',
    scope: scopes.tasks,
    queryFilter: (q) => {
      if (q.overdue === 'true') return { status: { $ne: 'Done' }, dueDate: { $lt: startOfDay() } };
      if (q.open === 'true') return { status: { $ne: 'Done' } };
      return {};
    },
    sanitize: ({ reschedules, ...body }) => body,
    beforeDelete: async (doc) => {
      if (await Task.exists({ parent: doc._id })) throw new ApiError(400, 'Delete the subtasks first');
      await Comment.deleteMany({ task: doc._id });
    },
    beforeSave: async (doc, req) => {
      if (doc.startDate && doc.dueDate && doc.dueDate < doc.startDate) throw new ApiError(400, 'Due date is before the start date');
      if (doc.parent) {
        // Walk up the tree: a task can never end up inside itself
        let up = await Task.findById(doc.parent).select('parent project').lean();
        if (!up) throw new ApiError(400, 'Parent task not found');
        if (String(up.project) !== String(doc.project)) throw new ApiError(400, 'The parent task belongs to another project');
        for (let i = 0; up; i++) {
          if (String(up._id) === String(doc._id) || i > 20) throw new ApiError(400, 'A task cannot be inside itself');
          up = up.parent && (await Task.findById(up.parent).select('parent').lean());
        }
      }
      if (doc.assignedTo && doc.isModified('assignedTo') && String(doc.assignedTo) !== String(req.user._id)) {
        notify([doc.assignedTo], { category: 'Task assigned', title: `New task: ${doc.title}`, message: `Assigned by ${req.user.name}`, link: `/projects/${doc.project}?tab=tasks` });
      }
      if (doc.dependsOn?.some((d) => String(d) === String(doc._id))) throw new ApiError(400, 'A task cannot depend on itself');
      if (doc.isModified('status') && ['In Progress', 'Done'].includes(doc.status) && doc.dependsOn?.length) {
        const blocking = await Task.find({ _id: { $in: doc.dependsOn }, status: { $ne: 'Done' } }).select('title').lean();
        if (blocking.length) {
          throw new ApiError(400, `Blocked by unfinished dependency: ${blocking.map((b) => b.title).join(', ')}`);
        }
      }
    },
    // Finishing a rework task resolves the service ticket it came from
    afterSave: async (doc) => {
      if (doc.status !== 'Done') return;
      await Ticket.updateMany({ task: doc._id, status: { $in: ['Open', 'In Progress'] } }, { status: 'Resolved', resolvedAt: new Date() });
    },
  }),
);

/* ---------------- Daily Site Reports ---------------- */
router.use(
  '/daily-reports',
  guard('dailyReports'),
  crud(DailyReport, {
    populate: [P('project'), P('site'), P('submittedBy', 'name role'), P('consumption.material', 'name code unit'), P('equipmentUsed.equipment', 'name code')],
    search: ['code', 'workDone', 'issues'],
    filters: ['project', 'site', 'status', 'submittedBy'],
    tx: true,
    approval: { module: 'dailyReports', from: ['Submitted'], to: 'Reviewed' },
    // Material used and machine hours on the report are posted to stock and to the equipment log
    afterSave: async (doc, req, isNew) => {
      if (isNew || req.repost?.stock) {
        await StockTxn.deleteMany({ dailyReport: doc._id });
        for (const c of doc.consumption) {
          await recordStock({ type: 'Consumption', material: c.material, quantity: c.quantity, fromProject: doc.project, date: doc.date, remarks: `Daily report ${doc.code}` }, req.user, { dailyReport: doc._id });
        }
      }
      if (isNew || req.repost?.equipment) await postEquipment(doc, req.user);
    },
    beforeDelete: async (doc) => {
      await StockTxn.deleteMany({ dailyReport: doc._id });
      doc.equipmentUsed = [];
      await postEquipment(doc);
    },
    dateField: 'date',
    sort: '-date',
    scope: scopes.byProject,
    sanitize: (body, req, isNew) => (isNew ? { ...body, submittedBy: req.user._id } : body),
    beforeSave: async (doc, req, isNew) => {
      if (!isNew) {
        const moved = doc.isModified('project') || doc.isModified('date');
        req.repost = { stock: moved || doc.isModified('consumption'), equipment: moved || doc.isModified('equipmentUsed') };
        const changed = ['workDone', 'workItems', 'labourCount', 'consumption', 'equipmentUsed', 'progress', 'date', 'project'].some((k) => doc.isModified(k));
        if (doc.status === 'Reviewed' && changed) doc.set({ status: 'Submitted', approvals: [] }); // the approval was for the old figures
        if (doc.status === 'Rejected') doc.set({ status: 'Submitted', rejectReason: undefined }); // corrected and sent again
      }
      if (doc.site && !(await Site.exists({ _id: doc.site, project: doc.project }))) throw new ApiError(400, 'The site belongs to another project');
      if (isNew && doc.progress == null) doc.progress = (await Project.findById(doc.project).lean())?.progress;
    },
  }),
);

async function postEquipment(report, user) {
  const old = await EquipmentLog.find({ dailyReport: report._id });
  const touched = new Set(old.map((l) => String(l.equipment)));
  await EquipmentLog.deleteMany({ dailyReport: report._id });
  for (const e of report.equipmentUsed) {
    if (!(e.hours > 0)) continue;
    touched.add(String(e.equipment));
    await EquipmentLog.create({ equipment: e.equipment, project: report.project, date: report.date, type: 'Usage', hours: e.hours, description: `Daily report ${report.code}`, dailyReport: report._id, recordedBy: user?._id });
  }
  for (const id of touched) await syncEquipmentHours(id);
}
/** Total running hours of a machine = sum of its usage logs. */
export async function syncEquipmentHours(id) {
  const logs = await EquipmentLog.find({ equipment: id, type: 'Usage' }).select('hours').lean();
  await Equipment.updateOne({ _id: id }, { totalHours: logs.reduce((s, l) => s + (l.hours || 0), 0) });
}

/* ---------------- Interior Rooms ---------------- */
router.post('/rooms/:id/respond', allowRoles('Client', 'Project Manager', 'Designer'), async (req, res) => {
  if (!isValidId(req.params.id)) throw new ApiError(400, 'Invalid id');
  const room = await Room.findOne({ _id: req.params.id, ...(await scopes.byProject(req.user)) });
  if (!room) throw new ApiError(404, 'Room not found');
  const { action, comments } = req.body;
  if (action === 'approve') {
    room.designStatus = 'Approved';
    room.approvedAt = new Date();
  } else {
    if (!comments) throw new ApiError(400, 'Please describe the changes required');
    room.designStatus = 'Changes Requested';
    room.revisions.push({
      version: room.revisions.length + 1,
      notes: comments,
      requestedBy: req.user.role === 'Client' ? 'Client' : 'Internal',
    });
  }
  if (comments) room.clientComments = comments;
  await room.save();
  res.json(room);
});

router.use(
  '/rooms',
  guard('rooms'),
  crud(Room, {
    populate: [P('project'), P('designer', 'name')],
    search: ['name', 'roomType', 'customWork'],
    filters: ['project', 'designStatus', 'roomType', 'designer'],
    sort: 'createdAt',
    scope: scopes.byProject,
    extend: (r, { findScoped }) => {
      r.post('/:id/submit', async (req, res) => {
        const room = await findScoped(req);
        room.designStatus = 'Pending Approval';
        await room.save();
        res.json(room);
      });
    },
  }),
);

/* ---------------- Documents & Photos ---------------- */
router.use(
  '/documents',
  guard('documents'),
  crud(Document, {
    populate: [P('project'), P('site'), P('room', 'name'), P('uploadedBy', 'name'), P('versions.uploadedBy', 'name')],
    search: ['title', 'fileName', 'notes'],
    filters: ['project', 'site', 'category', 'room', 'approvalStatus'],
    scope: scopes.byProject,
    sanitize: ({ version, versions, approvalStatus, ...body }, req, isNew) => (isNew ? { ...body, uploadedBy: req.user._id } : body),
    approval: { module: 'documents', field: 'approvalStatus' },
    beforeDelete: async (doc) => {
      for (const url of [doc.fileUrl, ...doc.versions.map((v) => v.fileUrl)]) {
        if (url?.includes('/uploads/')) fs.promises.unlink(path.resolve('uploads', path.basename(url))).catch(() => {});
      }
    },
    extend: (r, { findScoped, fetchPopulated }) => {
      // New version: the current file moves to the history
      r.post('/:id/version', async (req, res) => {
        const doc = await findScoped(req);
        const { fileUrl, fileName, size, mimeType, notes } = req.body || {};
        if (!fileUrl) throw new ApiError(400, 'Choose the new file');
        doc.versions.push({ version: doc.version, fileUrl: doc.fileUrl, fileName: doc.fileName, size: doc.size, uploadedBy: doc.uploadedBy, at: doc.updatedAt, notes: doc.notes });
        doc.set({ fileUrl, fileName, size, mimeType, notes, version: doc.version + 1, uploadedBy: req.user._id });
        if (doc.approvalStatus) doc.approvalStatus = 'Pending';
        await doc.save();
        res.json(await fetchPopulated(doc._id));
      });
      r.post('/:id/submit', async (req, res) => {
        const doc = await findScoped(req);
        if (['Pending', 'Approved'].includes(doc.approvalStatus)) throw new ApiError(400, `Document is already ${doc.approvalStatus}`);
        doc.set({ approvalStatus: 'Pending', approvals: [], rejectReason: undefined });
        await doc.save();
        res.json(await fetchPopulated(doc._id));
      });
    },
  }),
);

// Quotation lookup for project detail (kept here to avoid exposing all quotations)
router.get('/projects/:id/quotation', guard('projects'), async (req, res) => {
  const p = await Project.findOne({ _id: req.params.id, ...(await scopes.projects(req.user)) }).lean();
  if (!p) throw new ApiError(404, 'Project not found');
  res.json(p.quotation ? await Quotation.findById(p.quotation).lean() : null);
});

export default router;
