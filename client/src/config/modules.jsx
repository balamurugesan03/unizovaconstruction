import {
  AlertTriangle, ArrowLeftRight, BadgeCheck, BookOpen, Building, CalendarDays, CheckCircle2, ClipboardCheck, Eye, FileWarning, Flag, GraduationCap,
  HardHat, KeyRound, ListChecks, ListTree, Lock, MapPin, Megaphone, PackageCheck, PhoneCall, Receipt, ReceiptText, ScrollText, ShieldAlert, ShieldCheck, Tractor, Undo2, Users, Wrench, XCircle,
} from 'lucide-react';
import * as C from '../lib/constants';
import { fmtDate, fmtDateTime, money, today } from '../lib/format';
import { Badge } from '../components/ui';
import {
  REF, STOCK_LOC, approvalActions, code, go, gstSummary, itemsBase, lineTotal, nameCell, projectCol, projectField, siteField,
} from './resources';
import { ApprovalTrail } from '../components/data/Panels';
import PrintDocument, { PartyBlock } from '../components/data/PrintDocument';
import { EquipmentHistory } from '../components/data/EquipmentHistory';

/* Sites, planning, quality, safety, equipment, accounts, communication and administration */

const now = () => new Date().toISOString();
const late = (d, open) => (open && d && new Date(d) < new Date(new Date().toDateString()) ? 'font-medium text-red-600' : '');
const project = { name: 'project', label: 'Project', ref: REF.project };
const site = { name: 'site', label: 'Site', ref: REF.site };
const staff = (name, label, extra) => ({ name, label, type: 'ref', ref: REF.staff, ...extra });
const status = { key: 'status', label: 'Status', type: 'status' };
const photos = { name: 'photos', label: 'Photos', type: 'files' };
const wrap = (key, label) => ({ key, label, render: (r) => <span className="line-clamp-2 max-w-xs whitespace-normal">{r[key] || '—'}</span>, exportValue: (r) => r[key] });
const siteLine = (r) => [r.project && `${r.project.code} · ${r.project.name}`, r.site?.name].filter(Boolean).join(' · ');
const place = { key: 'project', label: 'Project / site', render: nameCell((r) => r.project?.name || 'All projects', (r) => r.site?.name || r.project?.code), exportValue: siteLine };

/** Checklist table that can be filled from a saved checklist (Quality → Checklists). */
const checklistFields = (type) => [
  {
    name: 'template', label: 'Fill from checklist', type: 'ref', perm: 'quality', span: 2, placeholder: 'Pick a saved checklist…',
    ref: { module: 'quality', endpoint: '/checklists', label: (o) => o.name, sub: (o) => `${o.items?.length || 0} points`, params: { type } },
    onSelect: (o) => (o ? { checklist: o.items.map((i) => ({ item: i.item, result: '', remarks: '' })) } : {}),
  },
  {
    name: 'checklist', label: 'Checklist', type: 'items', itemLabel: 'point',
    columns: [{ name: 'item', label: 'Check point', required: true, width: '50%' }, { name: 'result', label: 'Result', type: 'select', options: ['Pass', 'Fail', 'N/A'], width: 110 }, { name: 'remarks', label: 'Remarks' }],
  },
];
const checked = { key: 'checklist', label: 'Checklist', render: (r) => (r.checklist?.length ? `${r.checklist.filter((c) => c.result === 'Pass').length} / ${r.checklist.length} passed` : '—'), exportValue: (r) => `${(r.checklist || []).filter((c) => c.result === 'Pass').length}/${(r.checklist || []).length}` };

/** Checklist based record as a certificate / report with PDF. */
function ChecklistDocument({ title, r, meta = [], notes }) {
  return (
    <>
      <ApprovalTrail doc={r} />
      <PrintDocument docTitle={title} code={r.code} status={r.status} partyLabel="Project" notes={notes}
        party={<PartyBlock name={r.project?.name || '—'} lines={[r.site?.name, r.location]} />} meta={[{ label: 'Date', value: fmtDate(r.date) }, ...meta]}
        columns={[{ key: 'item', label: 'Check point' }, { key: 'result', label: 'Result' }, { key: 'remarks', label: 'Remarks' }]} items={r.checklist || []} />
      {notes && <p className="mt-4 text-sm whitespace-pre-line text-slate-600 dark:text-slate-300">{notes}</p>}
    </>
  );
}
const openDoc = (ctx, r, label, props) => ({ label, icon: Eye, onClick: () => ctx.dialog.show({ title: r.code, size: 'xl', render: () => <ChecklistDocument r={r} {...props} /> }) });

/* =====================================================================
 * SITES
 * ===================================================================== */
export const sites = {
  key: 'sites', endpoint: '/sites', module: 'sites', icon: MapPin, title: 'Sites', singular: 'Site', description: 'Every work location of a project with its engineer, supervisor and progress.',
  emptyText: 'Register the first site of a project.',
  columns: [
    code, { key: 'name', label: 'Site', render: nameCell((r) => r.name, (r) => [r.address, r.city].filter(Boolean).join(', ')), exportValue: (r) => r.name }, projectCol,
    { key: 'engineer.name', label: 'Engineer' }, { key: 'supervisor.name', label: 'Supervisor' }, { key: 'endDate', label: 'Due', type: 'date' }, { key: 'progress', label: 'Progress', type: 'progress' }, status,
  ],
  filters: [project, { name: 'status', label: 'Status', options: C.SITE_STATUS }],
  fields: [
    projectField(), { name: 'name', label: 'Site name', required: true, placeholder: 'e.g. Tower A' },
    { name: 'address', label: 'Address', span: 2 }, { name: 'city', label: 'City' }, { name: 'mapLink', label: 'Google Maps link', type: 'url' },
    { name: 'areaSqft', label: 'Area (sqft)', type: 'number' }, { name: 'status', label: 'Status', type: 'select', options: C.SITE_STATUS, default: 'Active' },
    staff('engineer', 'Site engineer', { ref: { ...REF.staff, params: { role: 'Site Engineer,Project Manager' } } }), staff('supervisor', 'Supervisor', { ref: { ...REF.staff, params: { role: 'Site Supervisor,Site Engineer' } } }),
    { name: 'startDate', label: 'Start date', type: 'date' }, { name: 'endDate', label: 'Expected end', type: 'date' },
    { name: 'progress', label: 'Progress', type: 'percent', min: 0, max: 100, default: 0 }, { name: 'notes', label: 'Notes', type: 'textarea' }, photos,
  ],
  rowActions: (r, ctx) => [
    r.mapLink && /^https?:/.test(r.mapLink) && { label: 'Open in Maps', icon: MapPin, onClick: () => window.open(r.mapLink, '_blank', 'noopener') },
    ctx.can('dailyReports', 'create') && { label: "Write today's report", icon: ClipboardCheck, onClick: () => ctx.nav(`/site-reports?create=1&project=${r.project?._id}&site=${r._id}`) },
    ctx.can('dailyReports') && { label: 'Site diary (daily reports)', icon: BookOpen, onClick: () => ctx.nav(`/site-reports?site=${r._id}`) },
    ctx.can('siteRecords') && { label: 'Issues & instructions', icon: AlertTriangle, onClick: () => ctx.nav(`/sites/issues?site=${r._id}`) },
    ctx.can('siteRecords', 'create') && r.status !== 'Handed Over' && { label: 'Hand over site', icon: PackageCheck, onClick: () => ctx.nav(`/sites/handovers?create=1&project=${r.project?._id}&site=${r._id}`) },
  ],
};

export const siteIssues = {
  key: 'site-issues', endpoint: '/site-issues', module: 'siteRecords', icon: AlertTriangle, title: 'Issues & Instructions', singular: 'Entry', createLabel: 'New issue / instruction',
  description: 'Site problems and instructions, who has to act and by when.',
  columns: [
    code, { key: 'kind', label: 'Kind', type: 'status' }, { key: 'title', label: 'Title', render: nameCell((r) => r.title, (r) => r.description), exportValue: (r) => r.title }, { ...place, hideWhenFixed: true },
    { key: 'priority', label: 'Priority', type: 'status' }, { key: 'assignedTo.name', label: 'Assigned to' },
    { key: 'dueDate', label: 'Due', type: 'date', render: (r) => <span className={late(r.dueDate, !['Resolved', 'Closed'].includes(r.status))}>{fmtDate(r.dueDate)}</span> }, status,
  ],
  filters: [project, site, { name: 'kind', label: 'Kinds', options: ['Issue', 'Instruction'] }, { name: 'status', label: 'Status', options: C.ISSUE_STATUS }, { name: 'priority', label: 'Priority', options: C.PRIORITIES }],
  fields: [
    { name: 'kind', label: 'Kind', type: 'select', options: ['Issue', 'Instruction'], default: 'Issue', required: true }, { name: 'priority', label: 'Priority', type: 'select', options: C.PRIORITIES, default: 'Medium' },
    projectField(), siteField(), { name: 'title', label: 'Title', required: true, span: 2 }, { name: 'description', label: 'Details', type: 'textarea' },
    staff('assignedTo', 'Assigned to'), { name: 'dueDate', label: 'Due date', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: C.ISSUE_STATUS, default: 'Open' },
    { name: 'resolution', label: 'Resolution', type: 'textarea', showIf: (v) => ['Resolved', 'Closed'].includes(v.status) }, photos,
  ],
  rowActions: (r, ctx) => [
    !['Resolved', 'Closed'].includes(r.status) && ctx.can('siteRecords', 'edit') && { label: 'Mark resolved', icon: CheckCircle2, onClick: () => ctx.dialog.form({ title: `Resolve ${r.code}`, url: `/site-issues/${r._id}`, method: 'put', extra: { status: 'Resolved' }, success: 'Resolved', fields: [{ name: 'resolution', label: 'What was done', type: 'textarea', required: true }] }) },
  ],
};

export const handovers = {
  key: 'handovers', endpoint: '/handovers', module: 'siteRecords', icon: PackageCheck, title: 'Handover & Closure', singular: 'Handover',
  description: 'Site handover, project handover and closure with a checklist. Approval updates the site or completes the project.', formWidth: 'max-w-3xl',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'type', label: 'Type' }, { ...place, hideWhenFixed: true }, { key: 'receivedBy', label: 'Received by' }, checked, status],
  filters: [project, { name: 'type', label: 'Types', options: ['Site Handover', 'Project Handover', 'Project Closure'] }, { name: 'status', label: 'Status', options: ['Pending', 'Approved', 'Rejected'] }],
  canEditRow: (r) => r.status !== 'Approved', defaults: () => ({ date: now() }),
  fields: [
    { name: 'type', label: 'Type', type: 'select', options: ['Site Handover', 'Project Handover', 'Project Closure'], default: 'Site Handover', required: true }, { name: 'date', label: 'Date', type: 'date' },
    projectField(), siteField({ required: true, showIf: (v) => v.type === 'Site Handover' }), staff('handedOverBy', 'Handed over by'), { name: 'receivedBy', label: 'Received by (client side)' },
    ...checklistFields('Handover'), { name: 'snags', label: 'Pending snags', type: 'textarea' }, { name: 'files', label: 'Signed documents', type: 'files' },
  ],
  rowActions: (r, ctx) => [
    openDoc(ctx, r, 'View certificate / PDF', { title: r.type, notes: r.snags && `Pending snags: ${r.snags}`, meta: [{ label: 'Handed over by', value: r.handedOverBy?.name }, { label: 'Received by', value: r.receivedBy }] }),
    ...approvalActions(r, ctx, '/handovers', 'siteRecords', r.status === 'Pending'),
  ],
};

export const milestones = {
  key: 'milestones', endpoint: '/milestones', module: 'milestones', icon: Flag, title: 'Milestones', singular: 'Milestone', description: 'Key dates of each project. An achieved milestone with an amount can be billed.',
  columns: [
    code, { key: 'title', label: 'Milestone', render: nameCell((r) => r.title, (r) => r.description), exportValue: (r) => r.title }, projectCol,
    { key: 'dueDate', label: 'Due', type: 'date', render: (r) => <span className={late(r.dueDate, r.status === 'Pending')}>{fmtDate(r.dueDate)}</span> },
    { key: 'achievedOn', label: 'Achieved', type: 'date' }, { key: 'amount', label: 'Billing amount', type: 'currency' }, { key: 'bill.code', label: 'Invoice' }, status,
  ],
  filters: [project, { name: 'status', label: 'Status', options: ['Pending', 'Achieved', 'Billed'] }], canEditRow: (r) => !r.bill,
  fields: [
    projectField(), { name: 'title', label: 'Milestone', required: true }, { name: 'dueDate', label: 'Due date', type: 'date' }, { name: 'amount', label: 'Amount to bill (before GST)', type: 'currency', default: 0 },
    { name: 'status', label: 'Status', type: 'select', options: ['Pending', 'Achieved'], default: 'Pending' }, { name: 'description', label: 'Description', type: 'textarea' },
  ],
  rowActions: (r, ctx) => [
    r.status === 'Pending' && ctx.can('milestones', 'edit') && { label: 'Mark achieved', icon: CheckCircle2, onClick: () => ctx.action.mutate({ url: `/milestones/${r._id}`, method: 'put', body: { status: 'Achieved' }, success: 'Milestone achieved' }) },
    r.status === 'Achieved' && r.amount > 0 && ctx.can('bills', 'create') && { label: 'Create invoice', icon: Receipt, onClick: () => ctx.action.mutate({ url: `/milestones/${r._id}/bill`, success: 'Invoice created' }, { onSuccess: (b) => ctx.nav(`/finance/bills/${b._id}`) }) },
    r.bill && ctx.can('bills') && { label: 'View invoice', icon: Eye, onClick: () => ctx.nav(`/finance/bills/${r.bill._id}`) },
  ],
};

/* =====================================================================
 * QUALITY & SAFETY
 * ===================================================================== */
const RESULTS = ['Pending', 'Pass', 'Fail', 'Conditional'];
export const inspections = {
  key: 'inspections', endpoint: '/inspections', module: 'quality', icon: BadgeCheck, title: 'Quality Inspections', singular: 'Inspection', createLabel: 'Schedule inspection', formWidth: 'max-w-3xl',
  description: 'Work, material and concrete tests with checklist, result and approval. A failed one raises an NCR.',
  columns: [
    code, { key: 'date', label: 'Date', type: 'date' }, { key: 'type', label: 'Type' }, { key: 'title', label: 'Inspection', render: nameCell((r) => r.title, (r) => r.location), exportValue: (r) => r.title },
    { ...place, hideWhenFixed: true }, { key: 'inspector.name', label: 'Inspector' }, checked, { key: 'result', label: 'Result', type: 'status' }, status,
  ],
  filters: [project, { name: 'type', label: 'Types', options: ['Work', 'Material', 'Concrete Test', 'Site'] }, { name: 'result', label: 'Results', options: RESULTS }, { name: 'status', label: 'Status', options: ['Scheduled', 'Completed', 'Approved', 'Rejected'] }],
  dateFilter: 'Date', canEditRow: (r) => r.status !== 'Approved', defaults: () => ({ date: now() }),
  fields: [
    { name: 'type', label: 'Type', type: 'select', options: ['Work', 'Material', 'Concrete Test', 'Site'], default: 'Work', required: true }, { name: 'date', label: 'Date', type: 'date' },
    projectField(), siteField(), { name: 'title', label: 'What is inspected', required: true, span: 2, placeholder: 'e.g. First floor slab reinforcement' }, { name: 'location', label: 'Location' }, staff('inspector', 'Inspector'),
    { name: 'material', label: 'Material', type: 'ref', ref: REF.material, showIf: (v) => ['Material', 'Concrete Test'].includes(v.type) },
    { name: 'sampleNo', label: 'Sample / cube no.', showIf: (v) => ['Material', 'Concrete Test'].includes(v.type) },
    ...[['grade', 'Grade', 'text'], ['requiredStrength', 'Required strength (N/mm²)', 'number'], ['strength7', '7-day strength (N/mm²)', 'number'], ['strength28', '28-day strength (N/mm²)', 'number']].map(([name, label, type]) => ({ name, label, type, showIf: (v) => v.type === 'Concrete Test' })),
    ...checklistFields('Quality'),
    { name: 'result', label: 'Result', type: 'select', options: RESULTS, default: 'Pending', help: 'Follows from the checklist or the 28-day strength when those are filled' }, { name: 'status', label: 'Status', type: 'select', options: ['Scheduled', 'Completed'], default: 'Scheduled' },
    { name: 'remarks', label: 'Remarks', type: 'textarea' }, photos,
  ],
  rowActions: (r, ctx) => [
    openDoc(ctx, r, r.status === 'Approved' && r.result === 'Pass' ? 'Quality certificate / PDF' : 'View report / PDF', {
      title: r.status === 'Approved' && r.result === 'Pass' ? 'Quality Certificate' : 'Inspection Report', notes: r.remarks,
      meta: [{ label: 'Inspection', value: r.title }, { label: 'Type', value: r.type }, { label: 'Result', value: r.result }, { label: 'Inspector', value: r.inspector?.name }, r.grade && { label: 'Grade', value: r.grade }, r.strength28 && { label: '28-day strength', value: `${r.strength28} / ${r.requiredStrength || '-'} N/mm2` }],
    }),
    ...approvalActions(r, ctx, '/inspections', 'quality', r.status === 'Completed'),
    ['Fail', 'Conditional'].includes(r.result) && ctx.can('quality', 'create') && { label: 'Raise NCR', icon: FileWarning, onClick: () => ctx.action.mutate({ url: `/inspections/${r._id}/ncr`, success: 'NCR created' }, { onSuccess: () => ctx.nav('/quality/ncr') }) },
  ],
};

export const ncrs = {
  key: 'ncrs', endpoint: '/ncrs', module: 'quality', icon: FileWarning, title: 'Defects & NCR', singular: 'NCR', createLabel: 'New defect / NCR', description: 'Defects and non-conformances with root cause, corrective and preventive action.',
  columns: [
    code, { key: 'type', label: 'Type' }, { key: 'title', label: 'Title', render: nameCell((r) => r.title, (r) => r.inspection?.code || r.location), exportValue: (r) => r.title }, { ...place, hideWhenFixed: true },
    { key: 'severity', label: 'Severity', type: 'status' }, { key: 'assignedTo.name', label: 'Assigned to' }, { key: 'dueDate', label: 'Due', type: 'date', render: (r) => <span className={late(r.dueDate, r.status !== 'Closed')}>{fmtDate(r.dueDate)}</span> }, status,
  ],
  filters: [project, { name: 'type', label: 'Types', options: ['Defect', 'Non-Conformance'] }, { name: 'severity', label: 'Severity', options: C.PRIORITIES }, { name: 'status', label: 'Status', options: ['Open', 'Action Taken', 'Closed'] }],
  fields: [
    { name: 'type', label: 'Type', type: 'select', options: ['Defect', 'Non-Conformance'], default: 'Defect' }, { name: 'severity', label: 'Severity', type: 'select', options: C.PRIORITIES, default: 'Medium' },
    projectField(), siteField(), { name: 'title', label: 'Title', required: true }, { name: 'location', label: 'Location' }, { name: 'description', label: 'Description', type: 'textarea' },
    staff('assignedTo', 'Assigned to'), { name: 'dueDate', label: 'Close by', type: 'date' }, { name: 'rootCause', label: 'Root cause', type: 'textarea', rows: 2 },
    { name: 'correctiveAction', label: 'Corrective action', type: 'textarea', rows: 2, help: 'Needed before closing' }, { name: 'preventiveAction', label: 'Preventive action', type: 'textarea', rows: 2 },
    { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Action Taken', 'Closed'], default: 'Open' }, photos,
  ],
};

export const checklists = {
  key: 'checklists', endpoint: '/checklists', module: 'quality', icon: ListChecks, title: 'Checklists', singular: 'Checklist', description: 'Reusable checklists for quality, safety and handover.',
  columns: [code, { key: 'name', label: 'Checklist' }, { key: 'type', label: 'Used for' }, { key: 'items', label: 'Points', render: (r) => r.items.length }], filters: [{ name: 'type', label: 'Types', options: ['Quality', 'Safety', 'Handover'] }],
  fields: [
    { name: 'name', label: 'Name', required: true }, { name: 'type', label: 'Used for', type: 'select', options: ['Quality', 'Safety', 'Handover'], default: 'Quality' },
    { name: 'items', label: 'Check points', type: 'items', itemLabel: 'point', required: true, columns: [{ name: 'item', label: 'Check point', required: true }] },
  ],
};

export const safetyInspections = {
  key: 'safety-inspections', endpoint: '/safety/inspections', module: 'safety', icon: ShieldCheck, title: 'Safety Inspections', singular: 'Safety inspection', formWidth: 'max-w-3xl',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'title', label: 'Title' }, { ...place, hideWhenFixed: true }, { key: 'inspector.name', label: 'Inspector' }, { key: 'score', label: 'Score', type: 'percent' }, wrap('hazards', 'Hazards'), status],
  filters: [project, { name: 'status', label: 'Status', options: ['Open', 'Closed'] }], dateFilter: 'Date', defaults: () => ({ date: now() }),
  fields: [
    projectField(), siteField(), { name: 'title', label: 'Title', default: 'Safety inspection' }, { name: 'date', label: 'Date', type: 'date' }, staff('inspector', 'Inspector'), { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Closed'], default: 'Open' },
    ...checklistFields('Safety'), { name: 'hazards', label: 'Hazards seen', type: 'textarea', rows: 2 }, { name: 'action', label: 'Action taken', type: 'textarea', rows: 2 }, photos,
  ],
  rowActions: (r, ctx) => [openDoc(ctx, r, 'View report / PDF', { title: 'Safety Inspection', notes: [r.hazards && `Hazards: ${r.hazards}`, r.action && `Action: ${r.action}`].filter(Boolean).join('\n'), meta: [{ label: 'Inspector', value: r.inspector?.name }, r.score != null && { label: 'Score', value: `${r.score}%` }] })],
};
export const incidents = {
  key: 'safety-incidents', endpoint: '/safety/incidents', module: 'safety', icon: ShieldAlert, title: 'Accidents, Incidents & Violations', singular: 'Incident', createLabel: 'Report incident',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'type', label: 'Type', type: 'status' }, { key: 'title', label: 'What happened', render: nameCell((r) => r.title, (r) => r.worker?.name || r.personName), exportValue: (r) => r.title }, { ...place, hideWhenFixed: true }, { key: 'severity', label: 'Severity', type: 'status' }, { key: 'lostDays', label: 'Lost days', type: 'number' }, { key: 'penalty', label: 'Penalty', type: 'currency' }, status],
  filters: [project, { name: 'type', label: 'Types', options: C.INCIDENT_TYPES }, { name: 'status', label: 'Status', options: ['Open', 'Investigating', 'Closed'] }], dateFilter: 'Date', defaults: () => ({ date: now() }),
  fields: [
    { name: 'type', label: 'Type', type: 'select', options: C.INCIDENT_TYPES, default: 'Incident' }, { name: 'severity', label: 'Severity', type: 'select', options: C.PRIORITIES, default: 'Medium' }, projectField(), siteField(),
    { name: 'title', label: 'What happened', required: true, span: 2 }, { name: 'date', label: 'Date', type: 'date' }, { name: 'worker', label: 'Worker', type: 'ref', ref: REF.worker, perm: 'workers' }, { name: 'personName', label: 'Other person', showIf: (v) => !v.worker }, { name: 'injury', label: 'Injury' },
    { name: 'lostDays', label: 'Lost days', type: 'number', default: 0 }, { name: 'penalty', label: 'Penalty', type: 'currency', default: 0 }, { name: 'description', label: 'Description', type: 'textarea' }, { name: 'action', label: 'Action taken', type: 'textarea' },
    { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Investigating', 'Closed'], default: 'Open' }, photos,
  ],
};
export const trainings = {
  key: 'safety-trainings', endpoint: '/safety/trainings', module: 'safety', icon: GraduationCap, title: 'Safety Training', singular: 'Training',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'title', label: 'Training' }, projectCol, { key: 'trainer', label: 'Trainer' }, { key: 'attendees', label: 'Attended', render: (r) => (r.attendees?.length || 0) + (r.otherAttendees || 0), exportValue: (r) => (r.attendees?.length || 0) + (r.otherAttendees || 0) }], filters: [project], dateFilter: 'Date', defaults: () => ({ date: now() }),
  fields: [projectField(), { name: 'title', label: 'Training', required: true }, { name: 'date', label: 'Date', type: 'date' }, { name: 'trainer', label: 'Trainer' }, { name: 'topics', label: 'Topics', type: 'textarea' }, { name: 'attendees', label: 'Workers who attended', type: 'multiref', ref: REF.worker, perm: 'workers', span: 2 }, { name: 'otherAttendees', label: 'Others (number)', type: 'number', default: 0 }, { name: 'files', label: 'Attendance sheet / photos', type: 'files' }],
};
export const ppe = {
  key: 'safety-ppe', endpoint: '/safety/ppe', module: 'safety', icon: HardHat, title: 'PPE Issue', singular: 'PPE issue', createLabel: 'Issue PPE',
  columns: [code, { key: 'date', label: 'Issued', type: 'date' }, { key: 'worker.name', label: 'Worker' }, { key: 'item', label: 'Item' }, { key: 'size', label: 'Size' }, { key: 'quantity', label: 'Qty', type: 'number' }, projectCol, { key: 'returnedOn', label: 'Returned', type: 'date' }], filters: [project, { name: 'worker', label: 'Worker', ref: REF.worker }], dateFilter: 'Issued', defaults: () => ({ date: now() }),
  fields: [{ name: 'worker', label: 'Worker', type: 'ref', ref: REF.worker, required: true, onSelect: (w, v) => (w ? { project: v.project || w.currentProject?._id || '' } : {}) }, projectField({ required: false }), { name: 'item', label: 'Item', required: true, placeholder: 'Helmet, safety shoes, harness…' }, { name: 'size', label: 'Size' }, { name: 'quantity', label: 'Quantity', type: 'number', default: 1, min: 1 }, { name: 'date', label: 'Issued on', type: 'date' }, { name: 'returnedOn', label: 'Returned on', type: 'date' }, { name: 'remarks', label: 'Remarks', type: 'textarea' }],
  rowActions: (r, ctx) => [!r.returnedOn && ctx.can('safety', 'edit') && { label: 'Mark returned today', icon: Undo2, onClick: () => ctx.action.mutate({ url: `/safety/ppe/${r._id}`, method: 'put', body: { returnedOn: today() }, success: 'Marked returned' }) }],
};
const SCALE = [1, 2, 3, 4, 5].map((v) => ({ value: v, label: `${v} · ${['Very low', 'Low', 'Medium', 'High', 'Very high'][v - 1]}` }));
export const risks = {
  key: 'safety-risks', endpoint: '/safety/risks', module: 'safety', icon: AlertTriangle, title: 'Risk Assessment', singular: 'Risk',
  columns: [code, { key: 'activity', label: 'Activity' }, wrap('hazard', 'Hazard'), projectCol, { key: 'score', label: 'Score', type: 'number' }, { key: 'level', label: 'Level', type: 'status' }, wrap('controls', 'Controls'), { key: 'reviewDate', label: 'Review', type: 'date' }, status], filters: [project, { name: 'level', label: 'Levels', options: C.PRIORITIES }, { name: 'status', label: 'Status', options: ['Open', 'Controlled', 'Closed'] }],
  fields: [projectField(), { name: 'activity', label: 'Activity', required: true, placeholder: 'e.g. Work at height' }, { name: 'hazard', label: 'Hazard', type: 'textarea', rows: 2, required: true }, { name: 'likelihood', label: 'Likelihood', type: 'select', options: SCALE, default: 3 }, { name: 'impact', label: 'Impact', type: 'select', options: SCALE, default: 3 }, { name: 'controls', label: 'Control measures', type: 'textarea' }, staff('responsible', 'Responsible'), { name: 'reviewDate', label: 'Review date', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: ['Open', 'Controlled', 'Closed'], default: 'Open' }],
};
export const contacts = {
  key: 'emergency-contacts', endpoint: '/safety/contacts', module: 'safety', icon: PhoneCall, title: 'Emergency Contacts', singular: 'Contact',
  columns: [{ key: 'type', label: 'Type' }, { key: 'name', label: 'Name' }, { key: 'phone', label: 'Phone', render: (r) => <a className="font-medium text-brand-700" href={`tel:${r.phone}`} onClick={(e) => e.stopPropagation()}>{r.phone}</a> }, { key: 'altPhone', label: 'Other phone' }, { ...projectCol, render: (r) => r.project?.name || 'All projects' }, wrap('address', 'Address')], filters: [project],
  fields: [{ name: 'type', label: 'Type', type: 'select', options: ['Hospital', 'Ambulance', 'Fire', 'Police', 'Safety officer', 'Electricity', 'Other'], default: 'Hospital' }, { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Phone', type: 'tel', required: true }, { name: 'altPhone', label: 'Other phone', type: 'tel' }, projectField({ required: false, help: 'Blank = all projects' }), { name: 'address', label: 'Address', type: 'textarea', rows: 2 }],
};

/* =====================================================================
 * EQUIPMENT
 * ===================================================================== */
export const equipment = {
  key: 'equipment', endpoint: '/equipment', module: 'equipment', icon: Tractor, title: 'Equipment', singular: 'Equipment', description: 'Owned and rented machines: where they are, hours run, service dates.',
  columns: [
    code, { key: 'name', label: 'Equipment', render: nameCell((r) => r.name, (r) => [r.make, r.model, r.regNo].filter(Boolean).join(' · ')), exportValue: (r) => r.name }, { key: 'category', label: 'Category' }, { key: 'ownership', label: 'Owned / rented' },
    { key: 'currentProject', label: 'Location', render: (r) => r.currentProject?.name || 'Yard', exportValue: (r) => r.currentProject?.name || 'Yard' }, { key: 'totalHours', label: 'Hours', type: 'number' },
    { key: 'nextServiceDate', label: 'Next service', type: 'date', render: (r) => <span className={late(r.nextServiceDate, r.status !== 'Retired')}>{fmtDate(r.nextServiceDate)}</span>, sort: true }, status,
  ],
  filters: [{ name: 'status', label: 'Status', options: C.EQUIPMENT_STATUS }, { name: 'category', label: 'Categories', options: C.EQUIPMENT_CATEGORIES }, { name: 'ownership', label: 'Ownership', options: ['Owned', 'Rented'] }, { name: 'currentProject', label: 'At project', ref: REF.project }],
  fields: [
    { name: 'name', label: 'Name', required: true, span: 2 }, { name: 'category', label: 'Category', type: 'select', options: C.EQUIPMENT_CATEGORIES, default: 'Other' }, { name: 'ownership', label: 'Ownership', type: 'select', options: ['Owned', 'Rented'], default: 'Owned' },
    { name: 'regNo', label: 'Registration no.' }, { name: 'serialNo', label: 'Serial no.' }, { name: 'make', label: 'Make' }, { name: 'model', label: 'Model' },
    { name: 'purchaseDate', label: 'Purchased on', type: 'date', showIf: (v) => v.ownership !== 'Rented' }, { name: 'purchaseCost', label: 'Purchase cost', type: 'currency', showIf: (v) => v.ownership !== 'Rented' },
    { name: 'vendor', label: 'Rented from', type: 'ref', ref: REF.vendor, perm: 'vendors', showIf: (v) => v.ownership === 'Rented' }, { name: 'rentalRate', label: 'Rent', type: 'currency', showIf: (v) => v.ownership === 'Rented' }, { name: 'rentalUnit', label: 'Rent per', type: 'select', options: ['Hour', 'Day', 'Month'], default: 'Day', showIf: (v) => v.ownership === 'Rented' },
    { name: 'nextServiceDate', label: 'Next service', type: 'date' }, { name: 'insuranceExpiry', label: 'Insurance expiry', type: 'date' }, { name: 'status', label: 'Status', type: 'select', options: C.EQUIPMENT_STATUS, default: 'Available' }, { name: 'notes', label: 'Notes', type: 'textarea' }, { name: 'files', label: 'RC, insurance, photos', type: 'files' },
  ],
  onRowClick: (r, ctx) => ctx.dialog.show({ title: `${r.code} · ${r.name}`, size: 'xl', render: () => <EquipmentHistory id={r._id} /> }),
  rowActions: (r, ctx) => [
    { label: 'History', icon: Eye, onClick: () => equipment.onRowClick(r, ctx) },
    ctx.can('equipment', 'edit') && !['Maintenance', 'Retired'].includes(r.status) && {
      label: r.currentProject ? 'Transfer to another site' : 'Allocate to a project', icon: ArrowLeftRight, onClick: () => ctx.dialog.form({
        title: `${r.currentProject ? 'Transfer' : 'Allocate'} ${r.name}`, url: `/equipment/${r._id}/move`, success: 'Location updated', defaults: { date: now(), operator: r.operator },
        fields: [{ name: 'toProject', label: 'To project', type: 'ref', ref: REF.project, required: true, span: 2 }, { name: 'date', label: 'Date', type: 'date' }, { name: 'expectedReturn', label: 'Expected return', type: 'date' }, { name: 'operator', label: 'Operator' }, { name: 'remarks', label: 'Remarks', type: 'textarea', rows: 2 }],
      }),
    },
    r.currentProject && ctx.can('equipment', 'edit') && { label: 'Return to yard', icon: Undo2, onClick: () => ctx.dialog.form({ title: `Return ${r.name} to the yard`, url: `/equipment/${r._id}/move`, extra: { toProject: null }, success: 'Returned to the yard', defaults: { date: now() }, fields: [{ name: 'date', label: 'Date', type: 'date' }, { name: 'remarks', label: 'Remarks' }] }) },
    ctx.can('equipmentLogs', 'create') && { label: 'Log hours / fuel / service', icon: Wrench, onClick: () => ctx.nav(`/equipment/logs?create=1&equipment=${r._id}${r.currentProject ? `&project=${r.currentProject._id}` : ''}`) },
  ],
};
export const equipmentLogs = {
  key: 'equipment-logs', endpoint: '/equipment-logs', module: 'equipmentLogs', icon: Wrench, title: 'Usage, Fuel & Maintenance', singular: 'Entry', createLabel: 'New entry', description: 'Hours run, fuel, service, repairs and rent. Costs become project expenses automatically.',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'type', label: 'Type', type: 'status' }, { key: 'equipment', label: 'Equipment', render: nameCell((r) => r.equipment?.name, (r) => r.equipment?.code) }, projectCol, { key: 'hours', label: 'Hours', type: 'number' }, { key: 'fuelLitres', label: 'Fuel (L)', type: 'number' }, { key: 'cost', label: 'Cost', type: 'currency' }, { key: 'expense.code', label: 'Expense' }, wrap('description', 'Details')],
  filters: [{ name: 'equipment', label: 'Equipment', ref: REF.equipment }, project, { name: 'type', label: 'Types', options: C.EQUIPMENT_LOG_TYPES }], dateFilter: 'Date', defaults: () => ({ date: now() }), canEditRow: (r) => !r.dailyReport,
  fields: [
    { name: 'equipment', label: 'Equipment', type: 'ref', ref: REF.equipment, required: true, onSelect: (e) => ({ project: e?.currentProject?._id || '' }) }, { name: 'type', label: 'Type', type: 'select', options: C.EQUIPMENT_LOG_TYPES, default: 'Usage', required: true },
    projectField({ required: false }), { name: 'date', label: 'Date', type: 'date' }, { name: 'hours', label: 'Hours run', type: 'number', min: 0, default: 0, showIf: (v) => ['Usage', 'Rental'].includes(v.type) }, { name: 'fuelLitres', label: 'Fuel (litres)', type: 'number', min: 0, default: 0, showIf: (v) => v.type === 'Fuel' },
    { name: 'cost', label: 'Cost', type: 'currency', min: 0, required: true, showIf: (v) => v.type !== 'Usage' }, { name: 'paidTo', label: 'Paid to', showIf: (v) => v.type !== 'Usage' }, { name: 'operator', label: 'Operator', showIf: (v) => v.type === 'Usage' },
    { name: 'nextServiceDate', label: 'Next service due', type: 'date', showIf: (v) => ['Maintenance', 'Repair'].includes(v.type) }, { name: 'description', label: 'Details', type: 'textarea' },
  ],
};

/* =====================================================================
 * STOCK CONTROL, WORK ITEM MASTER
 * ===================================================================== */
export const stockChecks = {
  key: 'stock-checks', endpoint: '/stock/checks', module: 'stock', icon: ClipboardCheck, title: 'Physical Verification', singular: 'Verification', createLabel: 'New count', formWidth: 'max-w-4xl',
  formDescription: 'Enter what you counted. The book quantity and the difference are worked out on saving; posting corrects the stock.',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { ...projectCol, label: 'Location' }, { key: 'items', label: 'Differences', render: (r) => `${r.items.filter((i) => i.difference).length} of ${r.items.length}`, exportValue: (r) => r.items.filter((i) => i.difference).length }, { key: 'checkedBy.name', label: 'Counted by' }, { key: 'remarks', label: 'Remarks' }, status],
  filters: [{ name: 'status', label: 'Status', options: ['Draft', 'Posted'] }], canEditRow: (r) => r.status === 'Draft', defaults: () => ({ date: now() }),
  fields: [
    { name: 'project', label: 'Location', type: 'ref', ref: STOCK_LOC, default: null }, { name: 'date', label: 'Date', type: 'date' },
    { name: 'items', label: 'Count', type: 'items', itemLabel: 'material', required: true, columns: [{ name: 'material', label: 'Material', type: 'ref', ref: REF.material, required: true, width: '40%' }, { name: 'countedQty', label: 'Counted', type: 'number', width: 110 }, { name: 'sys', label: 'Books', computed: (r) => r.systemQty ?? 0, format: 'number', width: 80 }, { name: 'diff', label: 'Diff.', computed: (r) => r.difference ?? 0, format: 'number', width: 80 }, { name: 'remarks', label: 'Remarks' }] },
    { name: 'remarks', label: 'Remarks', type: 'textarea', rows: 2 },
  ],
  rowActions: (r, ctx) => [
    r.status === 'Draft' && ctx.can('stock', 'approve') && { label: 'Post correction', icon: CheckCircle2, onClick: async () => (await ctx.confirm({ title: 'Correct the stock?', message: `${r.items.filter((i) => i.difference).length} difference(s) will be posted as adjustments. This cannot be undone.`, confirmText: 'Post', danger: false })) && go(ctx, `/stock/checks/${r._id}/post`, null, 'Stock corrected') },
  ],
};
export const reservations = {
  key: 'stock-reservations', endpoint: '/stock/reservations', module: 'stock', icon: Lock, title: 'Reserved Stock', singular: 'Reservation', createLabel: 'Reserve stock',
  columns: [code, { key: 'material.name', label: 'Material' }, { key: 'location', label: 'Kept at', render: (r) => r.location?.name || 'Main Warehouse', exportValue: (r) => r.location?.name || 'Main Warehouse' }, { key: 'forProject.name', label: 'For project' }, { key: 'quantity', label: 'Reserved', type: 'number' }, { key: 'issued', label: 'Issued', type: 'number' }, { key: 'requiredDate', label: 'Needed by', type: 'date' }, status],
  filters: [{ name: 'forProject', label: 'For project', ref: REF.project }, { name: 'status', label: 'Status', options: ['Active', 'Issued', 'Released'] }], canEditRow: (r) => r.status === 'Active',
  fields: [{ name: 'material', label: 'Material', type: 'ref', ref: REF.material, required: true, span: 2 }, { name: 'location', label: 'Kept at', type: 'ref', ref: STOCK_LOC, default: null }, { name: 'forProject', label: 'For project', type: 'ref', ref: REF.project, required: true }, { name: 'quantity', label: 'Quantity', type: 'number', required: true }, { name: 'requiredDate', label: 'Needed by', type: 'date' }, { name: 'remarks', label: 'Remarks', type: 'textarea', rows: 2 }],
  rowActions: (r, ctx) => [r.status === 'Active' && ctx.can('stock', 'edit') && { label: 'Release', icon: XCircle, onClick: () => go(ctx, `/stock/reservations/${r._id}/release`, null, 'Reservation released') }],
};
export const workItems = {
  key: 'work-items', endpoint: '/work-items', module: 'boq', icon: ListTree, title: 'Work Item Master', singular: 'Work item', description: 'Standard items with rates. Pick them while preparing a BOQ.', pageSize: 50,
  columns: [code, { key: 'description', label: 'Work item' }, { key: 'category', label: 'Category' }, { key: 'unit', label: 'Unit' }, { key: 'materialRate', label: 'Material', type: 'currency' }, { key: 'labourRate', label: 'Labour', type: 'currency' }, { key: 'equipmentRate', label: 'Equipment', type: 'currency' }, { key: 'subcontractRate', label: 'Subcontract', type: 'currency' }],
  fields: [{ name: 'description', label: 'Work item', required: true, span: 2 }, { name: 'category', label: 'Category', placeholder: 'e.g. Earthwork, Concrete, Finishing' }, { name: 'unit', label: 'Unit', type: 'select', options: C.UNITS, default: 'Sqft' }, ...[['materialRate', 'Material rate'], ['labourRate', 'Labour rate'], ['equipmentRate', 'Equipment rate'], ['subcontractRate', 'Subcontractor rate']].map(([name, label]) => ({ name, label, type: 'currency', default: 0 })), { name: 'active', label: 'Active', type: 'checkbox', default: true }],
};

/* =====================================================================
 * ACCOUNTS
 * ===================================================================== */
const BILL_REF = { module: 'bills', endpoint: '/bills', label: (o) => `${o.code} · ${o.client?.name || o.vendor?.name || o.subcontractor?.name || ''} · ${money(o.total)}`, sub: (o) => `${o.billType} · balance ${money(o.balance)}`, params: { status: 'Issued,Partially Paid,Paid' } };
const partyOf = (r) => r.client || r.vendor || r.subcontractor || {};
export const notes = {
  key: 'notes', endpoint: '/notes', module: 'notes', icon: ReceiptText, title: 'Credit & Debit Notes', singular: 'Note', createLabel: 'New note', description: 'Corrections against an issued bill. The bill balance and the ledger change with the note.', formWidth: 'max-w-3xl',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'noteType', label: 'Type', type: 'status' }, { key: 'bill.code', label: 'Against bill' }, { key: 'party', label: 'Party', render: (r) => partyOf(r).name || '—', exportValue: (r) => partyOf(r).name }, wrap('reason', 'Reason'), { key: 'total', label: 'Total', type: 'currency' }, status],
  filters: [{ name: 'noteType', label: 'Types', options: ['Credit', 'Debit'] }, { name: 'status', label: 'Status', options: ['Issued', 'Cancelled'] }, project], dateFilter: 'Date', canEditRow: (r) => r.status !== 'Cancelled', defaults: () => ({ date: now(), items: [{ description: '', unit: 'Nos', quantity: 1, rate: '' }] }),
  fields: [
    { name: 'noteType', label: 'Type', type: 'select', options: ['Credit', 'Debit'], default: 'Credit', required: true, help: 'Client: credit reduces the bill. Supplier / contractor: debit reduces the bill.' }, { name: 'date', label: 'Date', type: 'date' },
    { name: 'bill', label: 'Against bill', type: 'ref', ref: BILL_REF, required: true, span: 2, onSelect: (b) => (b ? { gstPercent: b.gstPercent } : {}) }, { name: 'reason', label: 'Reason', required: true, span: 2 },
    { name: 'items', label: 'Items', type: 'items', required: true, columns: itemsBase(), total: lineTotal }, { name: 'gstPercent', label: 'GST', type: 'percent', default: () => C.DEFAULTS.gst },
  ],
  summary: (v) => gstSummary(v),
  rowActions: (r, ctx) => [
    {
      label: 'View / PDF', icon: Eye, onClick: () => ctx.dialog.show({
        title: r.code, size: 'xl', render: () => (
          <PrintDocument docTitle={`${r.noteType} Note`} code={r.code} status={r.status} partyLabel="To" notes={r.reason} party={<PartyBlock name={partyOf(r).name} lines={[partyOf(r).address, partyOf(r).phone, partyOf(r).gstin && `GSTIN: ${partyOf(r).gstin}`]} />}
            meta={[{ label: 'Date', value: fmtDate(r.date) }, { label: 'Against bill', value: r.bill?.code }]} items={r.items}
            columns={[{ key: 'description', label: 'Description' }, { key: 'unit', label: 'Unit' }, { key: 'quantity', label: 'Qty', num: true }, { key: 'rate', label: 'Rate', num: true, money: true }, { key: 'amount', label: 'Amount', num: true, money: true }]}
            totals={[{ label: 'Subtotal', value: money(r.subtotal, true) }, { label: `GST (${r.gstPercent}%)`, value: money(r.gstAmount, true) }, { label: 'Total', value: money(r.total, true), strong: true }]} footer={<p>{r.reason}</p>} />
        ),
      }),
    },
    r.status === 'Issued' && ctx.can('notes', 'edit') && { label: 'Cancel note', icon: XCircle, onClick: async () => (await ctx.confirm({ title: `Cancel ${r.code}?`, message: 'The bill goes back to its earlier balance.', confirmText: 'Cancel note' })) && go(ctx, `/notes/${r._id}/cancel`, null, 'Note cancelled') },
  ],
};

export const LEDGER = { module: 'accounts', endpoint: '/accounts/chart', label: (o) => `${o.code} · ${o.name}`, sub: (o) => [o.type, o.group].filter(Boolean).join(' · '), params: { active: true } };
const sum = (v, k) => (v.lines || []).reduce((s, l) => s + (Number(l[k]) || 0), 0);
export const journals = {
  key: 'journals', endpoint: '/accounts/journals', module: 'accounts', icon: ScrollText, title: 'Journal & Contra Entries', singular: 'Entry', createLabel: 'New entry', formWidth: 'max-w-3xl',
  columns: [code, { key: 'date', label: 'Date', type: 'date' }, { key: 'voucherType', label: 'Type' }, wrap('narration', 'Narration'), { key: 'lines', label: 'Accounts', render: (r) => <span className="line-clamp-2 max-w-sm whitespace-normal text-slate-500">{r.lines.map((l) => `${l.debit ? 'Dr' : 'Cr'} ${l.account?.name}`).join(', ')}</span>, exportValue: (r) => r.lines.map((l) => `${l.debit ? 'Dr' : 'Cr'} ${l.account?.name} ${l.debit || l.credit}`).join('; ') }, { key: 'total', label: 'Amount', type: 'currency' }, { key: 'createdBy.name', label: 'By' }],
  filters: [{ name: 'voucherType', label: 'Types', options: ['Journal', 'Contra'] }, project], dateFilter: 'Date', defaults: () => ({ date: now(), lines: [{ account: '', debit: '', credit: '' }, { account: '', debit: '', credit: '' }] }),
  fields: [
    { name: 'voucherType', label: 'Type', type: 'select', options: ['Journal', 'Contra'], default: 'Journal', required: true, help: 'Contra moves money between cash and bank' }, { name: 'date', label: 'Date', type: 'date' },
    { name: 'lines', label: 'Debit and credit lines', type: 'items', itemLabel: 'line', columns: [{ name: 'account', label: 'Account', type: 'ref', ref: LEDGER, required: true, width: '55%' }, { name: 'debit', label: 'Debit', type: 'number', width: 130 }, { name: 'credit', label: 'Credit', type: 'number', width: 130 }] },
    { name: 'narration', label: 'Narration', type: 'textarea', rows: 2, required: true }, projectField({ required: false }), { name: 'reference', label: 'Reference' },
  ],
  summary: (v) => [{ label: 'Total debit', value: money(sum(v, 'debit'), true) }, { label: 'Total credit', value: money(sum(v, 'credit'), true) }, { label: 'Difference', value: money(sum(v, 'debit') - sum(v, 'credit'), true), strong: true }],
};
export const accountFields = [
  { name: 'code', label: 'Account code', required: true, disabledIf: (v) => !!v.key }, { name: 'name', label: 'Account name', required: true }, { name: 'type', label: 'Type', type: 'select', options: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'], required: true, default: 'Asset', disabledIf: (v) => !!v.key }, { name: 'group', label: 'Group', placeholder: 'e.g. Fixed Assets, Loans' },
  { name: 'key', hidden: true }, { name: 'isCash', label: 'Cash account', type: 'checkbox', checkboxLabel: 'Used for cash payments', default: false }, { name: 'isBank', label: 'Bank account', type: 'checkbox', checkboxLabel: 'Used for bank payments', default: false },
  ...[['bankName', 'Bank'], ['accountNo', 'Account no.'], ['ifsc', 'IFSC'], ['branch', 'Branch']].map(([name, label]) => ({ name, label, showIf: (v) => v.isBank })),
  { name: 'openingBalance', label: 'Opening balance', type: 'currency', default: 0 }, { name: 'openingSide', label: 'Opening side', type: 'select', options: [{ value: 'Dr', label: 'Debit' }, { value: 'Cr', label: 'Credit' }], default: 'Dr' }, { name: 'active', label: 'Active', type: 'checkbox', default: true },
];

/* =====================================================================
 * COMMUNICATION
 * ===================================================================== */
export const meetings = {
  key: 'meetings', endpoint: '/meetings', module: 'meetings', icon: CalendarDays, title: 'Meetings', singular: 'Meeting', createLabel: 'Schedule meeting', description: 'Schedule, record the minutes and turn action items into tasks.', formWidth: 'max-w-3xl',
  columns: [code, { key: 'date', label: 'Date', type: 'date', render: (r) => <>{fmtDate(r.date)}{r.time && <span className="text-slate-500"> · {r.time}</span>}</>, sort: true }, { key: 'title', label: 'Meeting', render: nameCell((r) => r.title, (r) => r.location || r.link || r.mode), exportValue: (r) => r.title }, { ...place, hideWhenFixed: true }, { key: 'attendees', label: 'Attendees', render: (r) => <span className="line-clamp-1 max-w-xs whitespace-normal">{r.attendees.map((a) => a.name).join(', ') || '—'}</span> }, { key: 'actionItems', label: 'Actions', render: (r) => r.actionItems.length || '—', exportValue: (r) => r.actionItems.length }, status],
  filters: [project, { name: 'status', label: 'Status', options: ['Scheduled', 'Completed', 'Cancelled'] }], dateFilter: 'Date', defaults: () => ({ date: now() }),
  fields: [
    { name: 'title', label: 'Title', required: true, span: 2 }, { name: 'date', label: 'Date', type: 'date', required: true }, { name: 'time', label: 'Time', type: 'time' }, projectField({ required: false }), siteField(), { name: 'mode', label: 'Mode', type: 'select', options: ['In person', 'Online', 'Phone'], default: 'In person' }, { name: 'location', label: 'Place', showIf: (v) => v.mode === 'In person' }, { name: 'link', label: 'Meeting link', type: 'url', showIf: (v) => v.mode === 'Online' },
    { name: 'attendees', label: 'Staff attending', type: 'multiref', ref: REF.staff, span: 2 }, { name: 'externalAttendees', label: 'Others attending', span: 2 }, { name: 'agenda', label: 'Agenda', type: 'textarea' }, { name: 'status', label: 'Status', type: 'select', options: ['Scheduled', 'Completed', 'Cancelled'], default: 'Scheduled' },
    { name: 'minutes', label: 'Minutes', type: 'textarea', rows: 4 }, { name: 'decisions', label: 'Decisions', type: 'textarea' }, { name: 'actionItems', label: 'Action items', type: 'items', itemLabel: 'action', columns: [{ name: 'item', label: 'Action', required: true, width: '50%' }, { name: 'owner', label: 'Owner', type: 'ref', ref: REF.staff }, { name: 'dueDate', label: 'Due', type: 'date', width: 150 }] },
  ],
  rowActions: (r, ctx) => [
    {
      label: 'Minutes / PDF', icon: Eye, onClick: () => ctx.dialog.show({
        title: r.code, size: 'xl', render: () => (
          <PrintDocument docTitle="Minutes of Meeting" code={r.code} status={r.status} partyLabel="Meeting" party={<PartyBlock name={r.title} lines={[siteLine(r), r.location || r.link]} />} meta={[{ label: 'Date', value: `${fmtDate(r.date)} ${r.time || ''}` }, { label: 'Organiser', value: r.organiser?.name }]}
            columns={[{ key: 'item', label: 'Action item' }, { key: 'owner', label: 'Owner', text: (i) => i.owner?.name || '-', render: (i) => i.owner?.name || '—' }, { key: 'dueDate', label: 'Due', text: (i) => fmtDate(i.dueDate), render: (i) => fmtDate(i.dueDate) }]} items={r.actionItems}
            sections={[{ title: 'Attendees', text: [...r.attendees.map((a) => a.name), r.externalAttendees].filter(Boolean).join(', ') }, { title: 'Agenda', text: r.agenda }, { title: 'Minutes', text: r.minutes }, { title: 'Decisions', text: r.decisions }]}>
            {[['Attendees', [...r.attendees.map((a) => a.name), r.externalAttendees].filter(Boolean).join(', ')], ['Agenda', r.agenda], ['Minutes', r.minutes], ['Decisions', r.decisions]].filter(([, t]) => t).map(([h, t]) => <div key={h} className="mt-4 text-sm"><p className="font-semibold">{h}</p><p className="whitespace-pre-line text-slate-600 dark:text-slate-300">{t}</p></div>)}
          </PrintDocument>
        ),
      }),
    },
    r.project && r.actionItems.some((a) => !a.task) && ctx.can('tasks', 'create') && { label: 'Create tasks from actions', icon: ListChecks, onClick: () => go(ctx, `/meetings/${r._id}/tasks`, null, 'Tasks created') },
  ],
};
export const notices = {
  key: 'notices', endpoint: '/notices', module: 'notices', icon: Megaphone, title: 'Notice Board', singular: 'Notice', createLabel: 'Post notice', description: 'Announcements for staff, or for everyone including clients and contractors.', columns: [], params: { current: 'true' },
  filters: [{ name: 'type', label: 'Types', options: ['Notice', 'Announcement', 'Holiday', 'Urgent'] }], defaults: () => ({ publishDate: now() }),
  fields: [{ name: 'title', label: 'Title', required: true, span: 2 }, { name: 'body', label: 'Message', type: 'textarea', rows: 6, required: true }, { name: 'type', label: 'Type', type: 'select', options: ['Notice', 'Announcement', 'Holiday', 'Urgent'], default: 'Notice' }, { name: 'audience', label: 'For', type: 'select', options: [{ value: 'Staff', label: 'Staff only' }, { value: 'Everyone', label: 'Everyone (clients & contractors too)' }], default: 'Staff' }, { name: 'publishDate', label: 'Show from', type: 'date' }, { name: 'expiryDate', label: 'Show until', type: 'date' }, { name: 'pinned', label: 'Pin to top', type: 'checkbox', default: false }, { name: 'files', label: 'Attachments', type: 'files' }],
};

/* =====================================================================
 * COMPANY & ADMINISTRATION
 * ===================================================================== */
const activeCol = { key: 'active', label: 'Status', render: (r) => <Badge tone={r.active ? 'green' : 'slate'} dot>{r.active ? 'Active' : 'Inactive'}</Badge> };
export const branches = {
  key: 'branches', endpoint: '/branches', module: 'company', icon: Building, title: 'Branches', singular: 'Branch', description: 'Offices of the company. Projects and employees can belong to a branch.',
  columns: [code, { key: 'name', label: 'Branch' }, { key: 'city', label: 'City' }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN' }, { key: 'manager.name', label: 'Manager' }, activeCol],
  fields: [{ name: 'name', label: 'Branch name', required: true }, staff('manager', 'Manager'), { name: 'address', label: 'Address', type: 'textarea', rows: 2 }, { name: 'city', label: 'City' }, { name: 'state', label: 'State' }, { name: 'phone', label: 'Phone', type: 'tel' }, { name: 'email', label: 'Email', type: 'email' }, { name: 'gstin', label: 'GSTIN' }, { name: 'active', label: 'Active', type: 'checkbox', default: true }],
};
export const departments = {
  key: 'departments', endpoint: '/departments', module: 'company', icon: Users, title: 'Departments', singular: 'Department', description: 'New departments appear in the employee form after the next sign-in.',
  columns: [code, { key: 'name', label: 'Department' }, { key: 'branch.name', label: 'Branch' }, { key: 'head.name', label: 'Head' }, { key: 'description', label: 'Description' }, activeCol],
  fields: [{ name: 'name', label: 'Department', required: true }, { name: 'branch', label: 'Branch', type: 'ref', ref: REF.branch }, { name: 'head', label: 'Head', type: 'ref', ref: REF.employee, perm: 'employees' }, { name: 'active', label: 'Active', type: 'checkbox', default: true }, { name: 'description', label: 'Description', type: 'textarea', rows: 2 }],
};
export const audit = {
  key: 'audit-log', endpoint: '/audit', module: 'audit', icon: KeyRound, title: 'Audit Log', singular: 'Entry', description: 'Who created, changed, approved or deleted what. It cannot be edited.', editable: false, history: false, pageSize: 50, dateFilter: 'Date',
  columns: [{ key: 'createdAt', label: 'When', render: (r) => fmtDateTime(r.createdAt), exportValue: (r) => fmtDateTime(r.createdAt), sort: true }, { key: 'userName', label: 'User', render: nameCell((r) => r.userName, (r) => r.role), exportValue: (r) => r.userName }, { key: 'action', label: 'Action' }, { key: 'module', label: 'Module' }, { key: 'record', label: 'Record' }, { key: 'changes', label: 'Changes', render: (r) => <span className="line-clamp-2 max-w-md text-xs whitespace-normal text-slate-500">{(r.changes || []).map((c) => `${c.field}: ${c.from || '—'} → ${c.to || '—'}`).join('; ') || '—'}</span>, exportValue: (r) => (r.changes || []).map((c) => `${c.field}: ${c.from || '-'} -> ${c.to || '-'}`).join('; ') }, { key: 'ip', label: 'IP' }],
  filters: [{ name: 'user', label: 'User', ref: REF.staff }, { name: 'role', label: 'Roles', options: C.ROLES }], fields: [],
  onRowClick: (r, ctx) => r.changes?.length && ctx.dialog.show({ title: `${r.action} · ${r.record || ''}`, render: () => <ul className="space-y-2 text-sm">{r.changes.map((c) => <li key={c.field}><b>{c.field}</b>: {c.from || '—'} → {c.to || '—'}</li>)}</ul> }),
};
