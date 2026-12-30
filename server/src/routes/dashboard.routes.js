import express from 'express';
import { guard } from '../middleware/auth.js';
import { hasPermission } from '../config/permissions.js';
import { visibleProjectIds } from '../services/scope.js';
import { projectFinancials, finFor, totalsOf, COUNTED_EXPENSE } from '../services/finance.js';
import { pendingApprovals } from './admin.routes.js';
import { stockLevels } from '../services/stock.js';
import {
  Project, Task, Payment, Expense, DailyReport, Lead, Client, SiteVisit, Boq, Quotation, Material, Bill, Measurement,
  Activity, Ticket, Employee, Leave, Payroll, Attendance, StaffAttendance, AuditLog, Milestone,
} from '../models/index.js';
import { startOfDay, endOfDay, addDays, round2, dayKey, isValidId } from '../utils/helpers.js';

const router = express.Router();

router.get('/dashboard', guard('dashboard'), async (req, res) => {
  let ids = await visibleProjectIds(req.user);
  const external = ids !== null;
  // Filters: one project, one branch, and a period for the money charts
  const { project, branch, from, to } = req.query;
  const narrowed = isValidId(project) || isValidId(branch);
  if (narrowed) {
    const found = await Project.find({ ...(isValidId(project) && project ? { _id: project } : {}), ...(branch && isValidId(branch) ? { branch } : {}) }).distinct('_id');
    ids = external ? found.filter((f) => ids.some((i) => String(i) === String(f))) : found;
  }
  const scoped = external || narrowed;
  const pFilter = scoped ? { _id: { $in: ids } } : {};
  const tFilter = scoped ? { project: { $in: ids } } : {};
  if (req.user.role === 'Worker') tFilter.assignedTo = req.user._id;
  const today = startOfDay();

  const projects = await Project.find(pFilter).populate('client', 'name').populate('manager', 'name').sort('-createdAt').lean();
  const fin = await projectFinancials(projects.map((p) => p._id));
  const totals = totalsOf(fin);

  const end = to && !Number.isNaN(+new Date(to)) ? endOfDay(to) : endOfDay();
  const start = from && !Number.isNaN(+new Date(from)) ? startOfDay(from) : new Date(end.getFullYear(), end.getMonth() - 5, 1);
  const monthCount = Math.min(Math.max((end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth() + 1, 1), 36);
  const payMatch = { date: { $gte: start, $lte: end }, ...(scoped ? { project: { $in: ids } } : {}) };
  const [upcomingTasks, overdueTasks, cashIn, cashOut, monthlyExpenses, recentReports, taskStatus] = await Promise.all([
    Task.find({ ...tFilter, status: { $ne: 'Done' }, dueDate: { $gte: today, $lte: addDays(today, 7) } })
      .populate('project', 'name code').populate('assignedTo', 'name').sort('dueDate').limit(8).lean(),
    Task.find({ ...tFilter, status: { $ne: 'Done' }, dueDate: { $lt: today } })
      .populate('project', 'name code').populate('assignedTo', 'name').sort('dueDate').limit(8).lean(),
    Payment.aggregate([
      { $match: { ...payMatch, direction: 'In' } },
      { $group: { _id: { y: { $year: '$date' }, m: { $month: '$date' } }, sum: { $sum: '$amount' } } },
    ]),
    Payment.aggregate([
      { $match: { ...payMatch, direction: 'Out' } },
      { $group: { _id: { y: { $year: '$date' }, m: { $month: '$date' } }, sum: { $sum: '$amount' } } },
    ]),
    Expense.aggregate([
      { $match: { ...payMatch, ...COUNTED_EXPENSE } },
      { $group: { _id: { y: { $year: '$date' }, m: { $month: '$date' } }, sum: { $sum: '$amount' } } },
    ]),
    DailyReport.find(tFilter).populate('project', 'name code').populate('submittedBy', 'name').sort('-date').limit(5).lean(),
    Task.aggregate([{ $match: tFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const months = [];
  for (let i = monthCount - 1; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth() - i, 1);
    const k = (arr) => arr.find((x) => x._id.y === d.getFullYear() && x._id.m === d.getMonth() + 1)?.sum || 0;
    months.push({
      month: d.toLocaleString('en-US', { month: 'short', ...(monthCount > 12 ? { year: '2-digit' } : {}) }),
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      inflow: round2(k(cashIn)),
      outflow: round2(k(cashOut) + k(monthlyExpenses)),
    });
  }

  const status = { Planning: 0, Ongoing: 0, 'On Hold': 0, Completed: 0, Cancelled: 0 };
  for (const p of projects) status[p.status]++;
  const contractValue = round2(projects.reduce((s, p) => s + (p.contractValue || 0), 0));
  const active = projects.filter((p) => p.status !== 'Cancelled');

  // Low stock count (internal users only)
  let lowStock = 0;
  let stockValue = 0;
  let materialsInStock = 0;
  if (!external) {
    const [materials, levels] = await Promise.all([Material.find().select('minStock rate').lean(), stockLevels()]);
    const tot = new Map();
    const inScope = new Set((ids || []).map(String));
    const here = new Map();
    for (const l of levels) {
      tot.set(l.material, (tot.get(l.material) || 0) + l.quantity);
      if (!narrowed || inScope.has(l.location)) here.set(l.material, (here.get(l.material) || 0) + l.quantity);
    }
    lowStock = materials.filter((m) => m.minStock > 0 && (tot.get(String(m._id)) || 0) < m.minStock).length;
    for (const m of materials) {
      const q = here.get(String(m._id)) || 0;
      if (q > 0) materialsInStock += 1;
      stockValue += q * (m.rate || 0);
    }
  }

  // Money figures only for roles that work with finance (accounts, PM, admins; billed portal users).
  const finance = hasPermission(req.user.role, external ? 'bills' : 'payments');
  const money = (v) => (finance ? v : undefined);

  const can = (m, a) => hasPermission(req.user.role, m, a);
  const none = Promise.resolve(undefined);
  const billMatch = { ...(scoped ? { project: { $in: ids } } : {}), status: { $nin: ['Draft', 'Cancelled'] } };
  const extra = !external;
  const [muster, staff, owed, invoiced, costMonths, reportsToday, transactions, activity, approvals, progressTrend, milestones] = await Promise.all([
    extra && can('attendance') ? Attendance.aggregate([{ $match: { ...tFilter, date: dayKey() } }, { $group: { _id: '$status', n: { $sum: 1 } } }]) : none,
    extra && can('staffAttendance') ? StaffAttendance.aggregate([{ $match: { date: dayKey() } }, { $group: { _id: '$status', n: { $sum: 1 } } }]) : none,
    extra && finance ? Bill.aggregate([{ $match: billMatch }, { $group: { _id: '$billType', sum: { $sum: '$balance' } } }]) : none,
    extra && finance ? Bill.aggregate([{ $match: { ...billMatch, billType: 'Client', billDate: { $gte: start, $lte: end } } }, { $group: { _id: { y: { $year: '$billDate' }, m: { $month: '$billDate' } }, sum: { $sum: '$subtotal' } } }]) : none,
    extra && finance ? monthlyCost(scoped ? { project: { $in: ids } } : {}, start, end) : none,
    extra && can('dailyReports') ? DailyReport.find({ ...tFilter, date: { $gte: today, $lte: endOfDay() } }).populate('project', 'name code').populate('site', 'name').populate('submittedBy', 'name').sort('-createdAt').limit(20).lean() : none,
    extra && finance ? Payment.find(scoped ? { project: { $in: ids } } : {}).populate('client vendor subcontractor worker employee', 'name').populate('project', 'name code').sort('-date -createdAt').limit(8).lean() : none,
    extra && can('audit') ? AuditLog.find().sort('-createdAt').limit(10).select('userName action module record createdAt').lean() : none,
    extra && can('approvals') ? pendingApprovals(req.user) : none,
    DailyReport.aggregate([{ $match: { ...tFilter, date: { $gte: start, $lte: end }, progress: { $ne: null } } }, { $group: { _id: { p: '$project', y: { $year: '$date' }, m: { $month: '$date' } }, progress: { $max: '$progress' } } }]),
    can('milestones') ? Milestone.find({ ...tFilter, status: 'Pending', dueDate: { $ne: null } }).populate('project', 'name code').sort('dueDate').limit(6).lean() : none,
  ]);
  const count = (rows, ...names) => (rows || []).filter((r) => names.includes(r._id)).reduce((s, r) => s + r.n, 0);
  const at = (rows, key) => rows?.find((x) => `${x._id.y}-${String(x._id.m).padStart(2, '0')}` === key)?.sum || 0;
  // Progress: each project carries its last reported figure forward; the line is the average
  const last = new Map();
  const monthly = months.map((m) => {
    for (const r of progressTrend) if (`${r._id.y}-${String(r._id.m).padStart(2, '0')}` === m.key) last.set(String(r._id.p), r.progress);
    const v = [...last.values()];
    return { month: m.month, revenue: money(round2(at(invoiced, m.key))), expense: money(round2(costMonths?.get(m.key) || 0)), progress: v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null };
  });

  res.json({
    finance,
    monthly,
    attendance: muster && { present: count(muster, 'Present'), halfDay: count(muster, 'Half Day'), absent: count(muster, 'Absent') },
    staffAttendance: staff && { present: count(staff, 'Present', 'Half Day'), absent: count(staff, 'Absent'), leave: count(staff, 'Leave') },
    todayReports: reportsToday,
    recentTransactions: transactions,
    recentActivity: activity,
    pendingApprovals: approvals && { total: approvals.length, items: approvals.slice(0, 5) },
    milestones,
    kpis: {
      totalProjects: projects.length,
      upcoming: projects.filter((p) => p.status === 'Planning' || (p.startDate > endOfDay() && !['Completed', 'Cancelled'].includes(p.status))).length,
      delayed: projects.filter((p) => ['Planning', 'Ongoing', 'On Hold'].includes(p.status) && p.endDate && p.endDate < today).length,
      supplierOutstanding: owed && round2(owed.filter((o) => o._id === 'Vendor').reduce((s, o) => s + o.sum, 0)),
      contractorOutstanding: owed && round2(owed.filter((o) => o._id === 'Contractor').reduce((s, o) => s + o.sum, 0)),
      clientOutstanding: owed && round2(owed.filter((o) => o._id === 'Client').reduce((s, o) => s + o.sum, 0)),
      stockValue: extra && can('stock') ? round2(stockValue) : undefined,
      materialsInStock: extra && can('stock') ? materialsInStock : undefined,
      ...status,
      avgProgress: active.length ? Math.round(active.reduce((s, p) => s + (p.progress || 0), 0) / active.length) : 0,
      contractValue: money(contractValue),
      received: money(totals.received),
      pending: money(round2(contractValue - totals.received)),
      billed: money(totals.billed),
      material: money(totals.material),
      labour: money(totals.labour),
      subcontract: money(totals.subcontract),
      expenses: money(totals.expenses),
      totalCost: money(totals.totalCost),
      profit: money(round2(totals.billed - totals.totalCost)),
      lowStock: hasPermission(req.user.role, 'stock') ? lowStock : undefined,
    },
    projectStatus: Object.entries(status).map(([name, value]) => ({ name, value })),
    taskStatus: taskStatus.map((t) => ({ name: t._id, value: t.count })),
    cashflow: finance ? months : [],
    upcomingTasks,
    overdueTasks,
    recentReports,
    sites: projects.map((p) => {
      const f = finFor(fin, p._id);
      return {
        _id: p._id,
        code: p.code,
        name: p.name,
        client: p.client?.name,
        manager: p.manager?.name,
        projectType: p.projectType,
        status: p.status,
        progress: p.progress,
        endDate: p.endDate,
        contractValue: money(p.contractValue),
        budget: money(p.budget),
        cost: money(f.totalCost),
        received: money(f.received),
        billed: money(f.billed),
      };
    }),
  });
});

/** Cost per month (bills from vendors & contractors, wages, expenses, salaries): key "2026-10" -> amount. */
async function monthlyCost(pf, start, end) {
  const range = { $gte: start, $lte: end };
  const by = (Model, match, field, value) => Model.aggregate([{ $match: match }, { $group: { _id: { y: { $year: field }, m: { $month: field } }, sum: { $sum: value } } }]);
  const lists = await Promise.all([
    by(Bill, { ...pf, billType: { $in: ['Vendor', 'Contractor'] }, kind: { $ne: 'Retention Release' }, status: { $nin: ['Draft', 'Cancelled'] }, billDate: range }, '$billDate', '$subtotal'),
    by(Attendance, { ...pf, date: range }, '$date', '$wage'),
    by(Expense, { ...pf, ...COUNTED_EXPENSE, date: range }, '$date', '$amount'),
  ]);
  const map = new Map();
  const add = (k, v) => map.set(k, (map.get(k) || 0) + v);
  for (const r of lists.flat()) add(`${r._id.y}-${String(r._id.m).padStart(2, '0')}`, r.sum);
  if (!pf.project) for (const p of await Payroll.find({ status: { $in: ['Approved', 'Paid'] } }).select('month gross').lean()) add(p.month, p.gross || 0);
  return map;
}

/* Funnel counts for the core business flow */
router.get('/dashboard/pipeline', guard('pipeline'), async (req, res) => {
  const [leads, leadStatus, clients, visits, boqs, quotes, approved, projects, ongoing, measurements, invoices, receipts, completed,
    followUps, tickets, employees, pendingLeaves, payrolls, unpaidWages] =
    await Promise.all([
      Lead.countDocuments(),
      Lead.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Client.countDocuments(),
      SiteVisit.countDocuments(),
      Boq.countDocuments(),
      Quotation.countDocuments({ status: { $ne: 'Revised' } }),
      Quotation.countDocuments({ status: { $in: ['Approved', 'Converted'] } }),
      Project.countDocuments(),
      Project.countDocuments({ status: 'Ongoing' }),
      Measurement.countDocuments(),
      Bill.countDocuments({ billType: 'Client', status: { $nin: ['Draft', 'Cancelled'] } }),
      Payment.countDocuments({ direction: 'In' }),
      Project.countDocuments({ status: 'Completed' }),
      Activity.countDocuments({ status: 'Open' }),
      Ticket.countDocuments({ status: { $in: ['Open', 'In Progress'] } }),
      Employee.countDocuments({ status: { $ne: 'Exited' } }),
      Leave.countDocuments({ status: 'Pending' }),
      Payroll.countDocuments({ status: 'Paid' }),
      Attendance.aggregate([{ $match: { payment: null } }, { $group: { _id: null, sum: { $sum: '$wage' } } }]),
    ]);
  const fin = totalsOf(await projectFinancials());
  res.json({
    leadStatus: leadStatus.map((s) => ({ name: s._id, value: s.count })),
    stages: [
      { key: 'leads', label: 'Leads', count: leads, to: '/leads' },
      { key: 'followups', label: 'Follow-ups due', count: followUps, to: '/crm/activities?status=Open' },
      { key: 'clients', label: 'Clients', count: clients, to: '/clients' },
      { key: 'visits', label: 'Site Visits', count: visits, to: '/site-visits' },
      { key: 'boq', label: 'Estimation / BOQ', count: boqs, to: '/boq' },
      { key: 'quotes', label: 'Quotations', count: quotes, to: '/quotations' },
      { key: 'approved', label: 'Client Approval', count: approved, to: '/quotations?status=Approved' },
      { key: 'projects', label: 'Projects', count: projects, to: '/projects' },
      { key: 'execution', label: 'Site Execution', count: ongoing, to: '/projects?status=Ongoing' },
      { key: 'measurement', label: 'Measurement', count: measurements, to: '/measurements' },
      { key: 'billing', label: 'Client Billing', count: invoices, to: '/finance/bills?billType=Client' },
      { key: 'payment', label: 'Payments', count: receipts, to: '/finance/payments' },
      { key: 'completed', label: 'Completed', count: completed, to: '/projects?status=Completed' },
      { key: 'tickets', label: 'Open service tickets', count: tickets, to: '/crm/tickets?status=Open' },
    ],
    finance: { ...fin, profit: round2(fin.billed - fin.totalCost) },
    hr: { employees, pendingLeaves, payrolls, unpaidWages: round2(unpaidWages[0]?.sum || 0) },
  });
});

export default router;
