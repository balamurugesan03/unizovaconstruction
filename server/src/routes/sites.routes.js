/* Sites, milestones, handover, quality and safety */
import express from 'express';
import { crud } from '../utils/crud.js';
import { guard } from '../middleware/auth.js';
import { scopes } from '../services/scope.js';
import { createBill } from '../services/billing.js';
import { atomicRoute } from '../utils/txn.js';
import {
  Site, SiteIssue, Handover, Milestone, ChecklistTemplate, Inspection, Ncr, SafetyInspection, SafetyIncident, SafetyTraining, PpeIssue,
  RiskAssessment, EmergencyContact, Project, DailyReport, Setting,
} from '../models/index.js';
import { ApiError } from '../utils/helpers.js';
import { notify } from '../services/notify.js';

const router = express.Router();
const P = (path, select = 'name code') => ({ path, select });
const PROJECT = [P('project'), P('site')];

/** A record's site must belong to its project. */
const checkSite = async (doc) => {
  if (doc.site && (doc.isModified('site') || doc.isModified('project')) && !(await Site.exists({ _id: doc.site, project: doc.project }))) {
    throw new ApiError(400, 'The site belongs to another project');
  }
};
/** Tells the person a record was just assigned to. */
const tellAssignee = (doc, req, link) => {
  if (doc.assignedTo && doc.isModified('assignedTo') && String(doc.assignedTo) !== String(req.user._id)) {
    notify([doc.assignedTo], { category: 'Assigned to you', title: doc.title, message: `By ${req.user.name}`, link });
  }
};
/** Fills a "who did it" field with the logged-in user when it is left blank. */
const by = (field) => (body, req, isNew) => (isNew ? { ...body, [field]: body[field] || req.user._id } : body);

/* ---------------- Sites ---------------- */
router.use('/sites', guard('sites'), crud(Site, {
  populate: [P('project', 'name code client'), P('engineer', 'name phone'), P('supervisor', 'name phone')],
  search: ['name', 'code', 'address', 'city'],
  filters: ['project', 'status', 'engineer', 'supervisor'],
  sort: 'name',
  scope: scopes.byProject,
  beforeDelete: async (doc) => {
    if (await DailyReport.exists({ site: doc._id })) throw new ApiError(400, 'Site has daily reports. Mark it Completed instead.');
  },
}));

router.use('/site-issues', guard('siteRecords'), crud(SiteIssue, {
  populate: [...PROJECT, P('raisedBy', 'name'), P('assignedTo', 'name')],
  search: ['title', 'code', 'description'],
  filters: ['project', 'site', 'kind', 'status', 'priority', 'assignedTo'],
  dateField: 'dueDate',
  scope: scopes.byProject,
  sanitize: by('raisedBy'),
  beforeSave: async (doc, req) => {
    await checkSite(doc);
    tellAssignee(doc, req, '/sites/issues');
  },
}));

router.use('/handovers', guard('siteRecords'), crud(Handover, {
  populate: [...PROJECT, P('handedOverBy', 'name'), P('createdBy', 'name')],
  search: ['code', 'receivedBy', 'snags'],
  filters: ['project', 'site', 'type', 'status'],
  dateField: 'date',
  scope: scopes.byProject,
  tx: true,
  sanitize: ({ createdBy, ...body }, req, isNew) => (isNew ? { ...body, createdBy: req.user._id, handedOverBy: body.handedOverBy || req.user._id } : body),
  beforeSave: async (doc, _req, isNew) => {
    if (!isNew && doc.status === 'Approved') throw new ApiError(400, 'Approved handovers are locked');
    if (!isNew && doc.status === 'Rejected') doc.status = 'Pending';
    if (doc.type === 'Site Handover' && !doc.site) throw new ApiError(400, 'Select the site');
    await checkSite(doc);
  },
  beforeDelete: (doc) => {
    if (doc.status === 'Approved') throw new ApiError(400, 'Approved handovers are locked');
  },
  approval: {
    module: 'siteRecords',
    // Approved handover updates the site; an approved closure completes the project
    after: async (doc) => {
      if (doc.checklist.some((c) => c.result === 'Fail')) throw new ApiError(400, 'The checklist still has failed items');
      if (doc.type === 'Site Handover') await Site.updateOne({ _id: doc.site }, { status: 'Handed Over', progress: 100, handedOverOn: doc.date });
      if (doc.type === 'Project Closure') {
        const p = await Project.findById(doc.project);
        p.status = 'Completed';
        await p.save();
      }
    },
  },
}));

/* ---------------- Milestones ---------------- */
router.use('/milestones', guard('milestones'), crud(Milestone, {
  populate: [P('project'), P('bill', 'code status')],
  search: ['title', 'code'],
  filters: ['project', 'status'],
  dateField: 'dueDate',
  sort: 'dueDate',
  scope: scopes.byProject,
  sanitize: ({ bill, status, ...body }) => (status && status !== 'Billed' ? { ...body, status } : body),
  beforeSave: (doc) => {
    if (doc.bill) throw new ApiError(400, 'This milestone is billed and locked');
    doc.achievedOn = doc.status === 'Achieved' ? doc.achievedOn || new Date() : undefined;
  },
  beforeDelete: (doc) => {
    if (doc.bill) throw new ApiError(400, 'This milestone is billed and locked');
  },
  extend: (r, { findScoped }) => {
    r.post('/:id/bill', guard('bills', 'create'), atomicRoute(async (req) => {
      const m = await findScoped(req);
      if (m.status !== 'Achieved') throw new ApiError(400, m.bill ? 'Milestone is already billed' : 'Mark the milestone as achieved first');
      if (!(m.amount > 0)) throw new ApiError(400, 'Enter the milestone amount first');
      const project = await Project.findById(m.project).lean();
      const set = await Setting.findOne({ key: 'company' }).lean();
      const bill = await createBill({
        billType: 'Client', kind: 'Milestone', project: m.project, client: project.client, milestone: m._id,
        dueDate: new Date(Date.now() + 15 * 864e5), gstPercent: req.body?.gstPercent ?? set?.defaultGst ?? 18,
        items: [{ description: `Milestone: ${m.title}`, unit: 'LS', quantity: 1, rate: m.amount }],
      });
      m.set({ status: 'Billed', bill: bill._id });
      await m.save();
      return bill;
    }, 201));
  },
}));

/* ---------------- Quality ---------------- */
router.use('/checklists', guard('quality'), crud(ChecklistTemplate, { search: ['name', 'code'], filters: ['type'], sort: 'name' }));

router.use('/inspections', guard('quality'), crud(Inspection, {
  populate: [...PROJECT, P('inspector', 'name'), P('material', 'name code unit')],
  search: ['title', 'code', 'location', 'sampleNo'],
  filters: ['project', 'site', 'type', 'result', 'status', 'inspector'],
  dateField: 'date',
  sort: '-date',
  scope: scopes.byProject,
  sanitize: ({ createdBy, ...body }, req, isNew) => (isNew ? { ...body, createdBy: req.user._id, inspector: body.inspector || req.user._id } : body),
  beforeSave: async (doc, _req, isNew) => {
    if (!isNew && doc.status === 'Approved') throw new ApiError(400, 'Approved inspections are locked');
    await checkSite(doc);
  },
  beforeDelete: (doc) => {
    if (doc.status === 'Approved') throw new ApiError(400, 'Approved inspections are locked');
  },
  approval: {
    module: 'quality', from: ['Completed'],
    check: (d) => {
      if (d.status === 'Scheduled') throw new ApiError(400, 'Complete the inspection first');
      if (d.result === 'Pending') throw new ApiError(400, 'Enter the result first');
    },
  },
  extend: (r, { findScoped }) => {
    // Failed inspection -> non-conformance report
    r.post('/:id/ncr', async (req, res) => {
      const i = await findScoped(req);
      if (!['Fail', 'Conditional'].includes(i.result)) throw new ApiError(400, 'Only failed inspections need an NCR');
      if (await Ncr.exists({ inspection: i._id })) throw new ApiError(409, 'An NCR already exists for this inspection');
      const failed = i.checklist.filter((c) => c.result === 'Fail').map((c) => [c.item, c.remarks].filter(Boolean).join(': ')).join('\n');
      res.status(201).json(await Ncr.create({
        project: i.project, site: i.site, inspection: i._id, type: 'Non-Conformance', title: i.title, location: i.location,
        description: failed || i.remarks, severity: 'High', raisedBy: req.user._id,
      }));
    });
  },
}));

router.use('/ncrs', guard('quality'), crud(Ncr, {
  populate: [...PROJECT, P('inspection', 'code title'), P('raisedBy', 'name'), P('assignedTo', 'name')],
  search: ['title', 'code', 'description', 'location'],
  filters: ['project', 'site', 'type', 'status', 'severity', 'assignedTo'],
  dateField: 'dueDate',
  scope: scopes.byProject,
  sanitize: by('raisedBy'),
  beforeSave: async (doc, req) => {
    await checkSite(doc);
    tellAssignee(doc, req, '/quality/ncr');
  },
}));

/* ---------------- Safety ---------------- */
router.use('/safety/inspections', guard('safety'), crud(SafetyInspection, {
  populate: [...PROJECT, P('inspector', 'name')],
  search: ['title', 'code', 'hazards'],
  filters: ['project', 'site', 'status'],
  dateField: 'date',
  sort: '-date',
  sanitize: by('inspector'),
  beforeSave: checkSite,
}));

router.use('/safety/incidents', guard('safety'), crud(SafetyIncident, {
  populate: [...PROJECT, P('worker'), P('reportedBy', 'name')],
  search: ['title', 'code', 'description', 'personName'],
  filters: ['project', 'site', 'type', 'severity', 'status', 'worker'],
  dateField: 'date',
  sort: '-date',
  sanitize: by('reportedBy'),
  beforeSave: checkSite,
}));

router.use('/safety/trainings', guard('safety'), crud(SafetyTraining, {
  populate: [P('project'), P('attendees')],
  search: ['title', 'code', 'trainer', 'topics'],
  filters: ['project'],
  dateField: 'date',
  sort: '-date',
}));

router.use('/safety/ppe', guard('safety'), crud(PpeIssue, {
  populate: [P('project'), P('worker')],
  search: ['item', 'code'],
  filters: ['project', 'worker'],
  dateField: 'date',
  sort: '-date',
}));

router.use('/safety/risks', guard('safety'), crud(RiskAssessment, {
  populate: [P('project'), P('responsible', 'name')],
  search: ['activity', 'hazard', 'code'],
  filters: ['project', 'level', 'status'],
  sort: '-score',
}));

router.use('/safety/contacts', guard('safety'), crud(EmergencyContact, {
  populate: [P('project')], search: ['name', 'type', 'phone'], filters: ['project', 'type'], sort: 'name',
}));

export default router;
