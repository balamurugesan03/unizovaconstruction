import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import RefSelect from '../components/data/RefSelect';
import { REF } from '../config/resources';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, PieChart, Pie, Cell, Legend } from 'recharts';
import {
  FolderKanban, Activity, CheckCircle2, PauseCircle, IndianRupee, Wallet, Hourglass, Package, HardHat, TrendingUp,
  TrendingDown, AlertTriangle, CalendarClock, ClipboardList, ArrowRight, Boxes, Briefcase, LayoutGrid, CheckCheck, Clock, Flag, History, Store, Users, X,
} from 'lucide-react';
import { NAV } from '../config/nav';
import { useApi } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { Card, CardHeader, PageHeader, StatCard, Progress, StatusBadge, PageLoader, EmptyState, Avatar, Badge, Button, Input } from '../components/ui';
import { money, moneyShort, fmtDate, ago, cn } from '../lib/format';

const STATUS_COLORS = { Planning: '#6366f1', Ongoing: '#3b82f6', 'On Hold': '#f59e0b', Completed: '#10b981', Cancelled: '#94a3b8' };

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <p className="mb-1 font-semibold">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: p.color }} />{p.name}: <b>{money(p.value)}</b></p>
      ))}
    </div>
  );
}

function TaskList({ tasks, overdue }) {
  if (!tasks?.length) return <EmptyState icon={overdue ? CheckCircle2 : CalendarClock} title={overdue ? 'No overdue tasks 🎉' : 'Nothing due this week'} className="py-8" />;
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {tasks.map((t) => (
        <li key={t._id}>
          <Link to={`/projects/${t.project?._id}?tab=tasks`} className="flex items-center gap-3 px-5 py-3 transition hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <div className={cn('size-2 shrink-0 rounded-full', overdue ? 'bg-red-500' : t.priority === 'Critical' ? 'bg-red-400' : t.priority === 'High' ? 'bg-amber-400' : 'bg-blue-400')} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">{t.title}</p>
              <p className="truncate text-xs text-slate-500">{t.project?.code} · {t.area || 'General'} · {t.assignedTo?.name || 'Unassigned'}</p>
            </div>
            <div className="text-right">
              <p className={cn('text-xs font-medium', overdue ? 'text-red-600' : 'text-slate-600 dark:text-slate-400')}>{fmtDate(t.dueDate, 'dd MMM')}</p>
              <p className="text-[11px] text-slate-400">{t.progress}%</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function QuickAccess({ can }) {
  const items = NAV.flatMap((g) => g.items).filter((i) => i.module && i.module !== "dashboard" && can(i.module, "menu"));
  if (!items.length) return null;
  return (
    <Card>
      <CardHeader title="Your modules" subtitle="Everything available to your role" icon={LayoutGrid} />
      <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 xl:grid-cols-6">
        {items.map((i) => (
          <Link key={i.to} to={i.to} className="flex items-center gap-2.5 rounded-lg border border-slate-200 px-3 py-3 text-sm font-medium transition hover:border-brand-400 hover:bg-brand-50/40 dark:border-slate-800 dark:hover:bg-slate-800/40">
            <i.icon className="size-4 shrink-0 text-brand-500" />
            <span className="truncate">{i.label}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

/** Second row of figures: schedule, dues, stock value and who is at work today. */
function Today({ data, k, can, fin }) {
  const a = data.attendance;
  const s = data.staffAttendance;
  const cards = [
    can('projects', 'menu') && k.upcoming !== undefined && <StatCard key="up" label="Upcoming projects" value={k.upcoming} icon={CalendarClock} tone="slate" />,
    can('projects', 'menu') && k.delayed !== undefined && <StatCard key="late" label="Delayed projects" value={k.delayed} icon={Clock} tone={k.delayed ? 'red' : 'slate'} />,
    fin && <StatCard key="cl" label="Client dues on bills" value={moneyShort(k.clientOutstanding)} icon={Wallet} tone="amber" to={can('reports', 'menu') ? '/reports?r=client-outstanding' : undefined} />,
    fin && <StatCard key="su" label="Supplier dues" value={moneyShort(k.supplierOutstanding)} icon={Store} tone="amber" to={can('reports', 'menu') ? '/reports?r=vendor-outstanding' : undefined} hint={`+ Contractors ${moneyShort(k.contractorOutstanding)}`} />,
    k.stockValue !== undefined && <StatCard key="st" label="Stock value" value={moneyShort(k.stockValue)} icon={Boxes} tone="blue" hint={`${k.materialsInStock} materials in stock`} />,
    a && <StatCard key="at" label="Labour today" value={a.present + a.halfDay} icon={HardHat} tone="cyan" hint={`${a.halfDay} half day · ${a.absent} absent`} to={can('attendance', 'menu') ? '/workforce/attendance' : undefined} />,
    s && <StatCard key="sa" label="Staff today" value={s.present} icon={Users} tone="violet" hint={`${s.absent} absent · ${s.leave} on leave`} to={can('staffAttendance', 'menu') ? '/hr/attendance' : undefined} />,
    data.pendingApprovals && <StatCard key="ap" label="Waiting for approval" value={data.pendingApprovals.total} icon={CheckCheck} tone={data.pendingApprovals.total ? 'amber' : 'slate'} to="/approvals" />,
  ].filter(Boolean);
  return cards.length > 0 && <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{cards}</div>;
}

const AXIS = { tickLine: false, axisLine: false };
function Trends({ data, fin }) {
  const hasProgress = data.monthly?.some((m) => m.progress != null);
  if (!fin && !hasProgress) return null;
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      {fin && (
        <Card>
          <CardHeader title="Revenue and expense" subtitle="Billed to clients and cost booked, by month, without GST" icon={TrendingUp} />
          <div className="h-64 p-4">
            <ResponsiveContainer>
              <BarChart data={data.monthly} margin={{ left: 8, right: 8, top: 8 }} barGap={2}>
                <CartesianGrid stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                <XAxis dataKey="month" {...AXIS} tick={{ fontSize: 12, fill: '#94a3b8' }} /><YAxis {...AXIS} tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={moneyShort} width={64} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(148,163,184,.12)' }} />
                <Legend iconType="circle" iconSize={8} formatter={(v) => <span className="text-slate-600 dark:text-slate-300">{v}</span>} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenue" name="Revenue" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={24} /><Bar dataKey="expense" name="Expense" fill="#d97706" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
      {hasProgress && (
        <Card>
          <CardHeader title="Work progress" subtitle="Average of the daily reports at the end of each month" icon={Activity} />
          <div className="h-64 p-4">
            <ResponsiveContainer>
              <LineChart data={data.monthly} margin={{ left: 0, right: 16, top: 8 }}>
                <CartesianGrid stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                <XAxis dataKey="month" {...AXIS} tick={{ fontSize: 12, fill: '#94a3b8' }} /><YAxis domain={[0, 100]} {...AXIS} tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => `${v}%`} width={44} />
                <Tooltip formatter={(v) => [`${v}%`, 'Progress']} /><Line dataKey="progress" name="Progress" stroke="#3b82f6" strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}
    </div>
  );
}

/** One line per record; a missing list means the role has no right to see it. */
function Feed({ title, icon, rows, action, empty }) {
  return (
    <Card>
      <CardHeader title={title} icon={icon} action={action} />
      {rows.length ? (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => {
            const body = <><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{r.title}</p><p className="truncate text-xs text-slate-500">{r.sub}</p></div>{r.right}</>;
            return <li key={r.id}>{r.to ? <Link to={r.to} className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40">{body}</Link> : <div className="flex items-center gap-3 px-5 py-2.5">{body}</div>}</li>;
          })}
        </ul>
      ) : <EmptyState title={empty} className="py-8" />}
    </Card>
  );
}
function Feeds({ data }) {
  const line = (...p) => p.filter(Boolean).join(' · ');
  const cards = [
    data.pendingApprovals && <Feed key="a" title="Pending approvals" icon={CheckCheck} empty="Nothing waits for you" action={<Button size="sm" variant="ghost" to="/approvals">All</Button>}
      rows={data.pendingApprovals.items.map((a) => ({ id: a._id, title: a.title, sub: line(a.label, a.code, a.by), to: '/approvals', right: a.amount != null && <b className="text-sm tabular-nums">{moneyShort(a.amount)}</b> }))} />,
    data.todayReports && <Feed key="r" title="Site progress today" icon={ClipboardList} empty="No report yet today"
      rows={data.todayReports.map((r) => ({ id: r._id, title: line(r.project?.name, r.site?.name), sub: r.workDone, to: `/daily-reports/${r._id}`, right: r.progress != null && <Badge>{r.progress}%</Badge> }))} />,
    data.milestones && <Feed key="m" title="Coming deadlines" icon={Flag} empty="No open milestones"
      rows={data.milestones.map((m) => ({ id: m._id, title: m.title, sub: m.project?.name, to: '/milestones', right: <span className={cn('text-xs', new Date(m.dueDate) < new Date() ? 'font-semibold text-red-600' : 'text-slate-500')}>{fmtDate(m.dueDate, 'dd MMM')}</span> }))} />,
    data.recentTransactions && <Feed key="t" title="Recent transactions" icon={IndianRupee} empty="No payments yet"
      rows={data.recentTransactions.map((p) => ({ id: p._id, title: (p.client || p.vendor || p.subcontractor || p.worker || p.employee)?.name || p.category, sub: line(p.code, p.category, fmtDate(p.date, 'dd MMM')), to: '/finance/payments', right: <b className={cn('text-sm tabular-nums', p.direction === 'In' ? 'text-emerald-700 dark:text-emerald-400' : '')}>{p.direction === 'In' ? '+' : '−'}{money(p.amount)}</b> }))} />,
    data.recentActivity && <Feed key="l" title="Recent activity" icon={History} empty="No activity yet" action={<Button size="sm" variant="ghost" to="/audit">All</Button>}
      rows={data.recentActivity.map((a) => ({ id: a._id, title: line(a.action, a.record), sub: line(a.userName, a.module), right: <span className="text-xs text-slate-400">{ago(a.createdAt)}</span> }))} />,
  ].filter(Boolean);
  return cards.length > 0 && <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2 xl:grid-cols-3">{cards}</div>;
}

export default function Dashboard() {
  const { user, isExternal, can } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({});
  const { data, isLoading } = useApi('/dashboard', f, { placeholderData: (p) => p });
  if (isLoading || !data) return <PageLoader />;
  const set = (key, v) => setF((s) => ({ ...s, [key]: v || undefined }));
  const k = data.kpis;
  const profitUp = k.profit >= 0;
  const fin = !!data.finance;
  const showProjects = can("projects", "menu");
  const showStock = k.lowStock !== undefined && can("stock", "menu");
  const showTasks = can("tasks", "menu");
  const showReports = can("dailyReports", "menu");

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${greeting()}, ${user.name.split(' ')[0]} 👋`}
        description={isExternal ? 'Here is the latest on your projects.' : "Here's what's happening across your projects today."}
        actions={!isExternal && can('leads', 'edit') && <><Button variant="secondary" to="/workflow">View business flow</Button><Button to="/leads?create=1">New lead</Button></>}
      />

      {showProjects && !isExternal && (
        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-56"><RefSelect {...REF.project} labelOf={REF.project.label} placeholder="All projects" value={f.project || ''} onChange={(v) => set('project', v)} /></div>
          {can('company') && <div className="w-full sm:w-48"><RefSelect {...REF.branch} labelOf={REF.branch.label} placeholder="All branches" value={f.branch || ''} onChange={(v) => set('branch', v)} /></div>}
          <Input type="date" className="w-40" aria-label="Charts from" title="Charts from" value={f.from || ''} onChange={(e) => set('from', e.target.value)} />
          <Input type="date" className="w-40" aria-label="Charts to" title="Charts to" value={f.to || ''} onChange={(e) => set('to', e.target.value)} />
          {Object.values(f).some(Boolean) && <Button size="sm" variant="ghost" icon={X} onClick={() => setF({})}>Clear</Button>}
          <span className="text-xs text-slate-500">Dates apply to the monthly charts</span>
        </div>
      )}

      {/* Quick access to the modules of this role (the only content for roles without projects, e.g. HR) */}
      {!showProjects && <QuickAccess can={can} />}

      {/* KPI row 1: projects */}
      {showProjects && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatCard label="Total Projects" value={k.totalProjects} icon={FolderKanban} tone="slate" to="/projects" />
          <StatCard label="Ongoing" value={k.Ongoing} icon={Activity} tone="blue" to="/projects?status=Ongoing" />
          <StatCard label="Completed" value={k.Completed} icon={CheckCircle2} tone="green" to="/projects?status=Completed" />
          <StatCard label="On Hold" value={k['On Hold']} icon={PauseCircle} tone="amber" to="/projects?status=On Hold" />
          <StatCard label="Avg. Progress" value={`${k.avgProgress}%`} icon={TrendingUp} tone="violet" />
          {fin
            ? <StatCard label="Total Project Value" value={moneyShort(k.contractValue)} icon={IndianRupee} tone="brand" hint={money(k.contractValue)} />
            : showStock && <StatCard label="Low-stock Items" value={k.lowStock} icon={Boxes} tone={k.lowStock ? 'red' : 'slate'} to="/inventory/stock" />}
        </div>
      )}

      {/* KPI row 2: money */}
      {fin && (
      <div className={cn('grid grid-cols-2 gap-3 md:grid-cols-3', isExternal ? 'xl:grid-cols-3' : 'xl:grid-cols-6')}>
        <StatCard label="Payment Received" value={moneyShort(k.received)} icon={Wallet} tone="green" hint={`${k.contractValue ? Math.round((k.received / k.contractValue) * 100) : 0}% of value`} />
        <StatCard label="Pending Payment" value={moneyShort(k.pending)} icon={Hourglass} tone="amber" hint={`Billed ${moneyShort(k.billed)}`} />
        {!isExternal && (
          <>
            <StatCard label="Material Purchase" value={moneyShort(k.material)} icon={Package} tone="blue" to={can('reports') ? '/reports?r=material-consumption' : undefined} />
            <StatCard label="Labour Cost" value={moneyShort(k.labour)} icon={HardHat} tone="cyan" hint={`+ Subcontract ${moneyShort(k.subcontract)}`} />
            <StatCard label="Profit / Loss" value={moneyShort(k.profit)} icon={profitUp ? TrendingUp : TrendingDown} tone={profitUp ? 'green' : 'red'} hint={`Billed − cost (${moneyShort(k.totalCost)})`} />
            {showStock && <StatCard label="Low-stock Items" value={k.lowStock} icon={Boxes} tone={k.lowStock ? 'red' : 'slate'} to="/inventory/stock" />}
          </>
        )}
        {isExternal && <StatCard label="Billed to date" value={moneyShort(k.billed)} icon={Briefcase} tone="blue" />}
      </div>
      )}

      <Today data={data} k={k} can={can} fin={fin && !isExternal} />

      {showProjects && (
      <div className="grid gap-6 xl:grid-cols-3">
        {fin && (
        <Card className="xl:col-span-2">
          <CardHeader title="Cash flow" subtitle="Money in vs money out · last 6 months" icon={IndianRupee} />
          <div className="h-72 p-4">
            <ResponsiveContainer>
              <BarChart data={data.cashflow} margin={{ left: 8, right: 8, top: 8 }} barGap={4}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-slate-200 dark:text-slate-800" vertical={false} />
                <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#94a3b8' }} />
                <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={moneyShort} width={64} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(148,163,184,.12)' }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="inflow" name="Received" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={28} />
                {!isExternal && <Bar dataKey="outflow" name="Spent" fill="#c99a1e" radius={[6, 6, 0, 0]} maxBarSize={28} />}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        )}
        <Card className={fin ? undefined : 'xl:col-span-3'}>
          <CardHeader title="Project status" subtitle={`${k.totalProjects} projects`} icon={FolderKanban} />
          <div className="relative h-52">
            <ResponsiveContainer>
              <PieChart>
                <Pie data={data.projectStatus.filter((s) => s.value)} dataKey="value" nameKey="name" innerRadius={58} outerRadius={84} paddingAngle={3} stroke="none">
                  {data.projectStatus.filter((s) => s.value).map((s) => <Cell key={s.name} fill={STATUS_COLORS[s.name]} />)}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold">{k.avgProgress}%</span>
              <span className="text-xs text-slate-500">avg progress</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 px-5 pb-5">
            {data.projectStatus.map((s) => (
              <div key={s.name} className="flex items-center gap-2 text-xs">
                <span className="size-2.5 rounded-sm" style={{ background: STATUS_COLORS[s.name] }} />
                <span className="text-slate-600 dark:text-slate-400">{s.name}</span>
                <span className="ml-auto font-semibold">{s.value}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
      )}

      {showProjects && !isExternal && <Trends data={data} fin={fin} />}
      {!isExternal && <Feeds data={data} />}

      {/* Site-wise summary */}
      {showProjects && (
      <Card className="overflow-hidden">
        <CardHeader title="Site-wise summary" subtitle={fin ? "Progress, value and spend per project" : "Progress per project"} icon={Activity} action={<Button variant="ghost" size="sm" to="/projects">All projects <ArrowRight className="size-3.5" /></Button>} />
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50/70 dark:bg-slate-800/30">
              <tr>
                <th className="th">Project</th><th className="th">Status</th><th className="th">Progress</th>
                {fin && <th className="th text-right">Value</th>}
                {fin && !isExternal && <th className="th text-right">Cost</th>}
                {fin && !isExternal && <th className="th">Budget used</th>}
                {fin && <th className="th text-right">Received</th>}
                <th className="th">Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.sites.map((s) => {
                const used = s.budget ? Math.round((s.cost / s.budget) * 100) : 0;
                return (
                  <tr key={s._id} onClick={() => nav(`/projects/${s._id}`)} className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="td"><p className="font-medium text-slate-900 dark:text-white">{s.name}</p><p className="text-xs text-slate-500">{s.code} · {s.client}</p></td>
                    <td className="td"><StatusBadge value={s.status} /></td>
                    <td className="td"><Progress value={s.progress} className="w-32" size="sm" /></td>
                    {fin && <td className="td text-right tabular-nums">{moneyShort(s.contractValue)}</td>}
                    {fin && !isExternal && <td className="td text-right tabular-nums">{moneyShort(s.cost)}</td>}
                    {fin && !isExternal && <td className="td"><Progress value={used} className="w-28" size="sm" tone={used > 100 ? 'bg-red-500' : used > 85 ? 'bg-amber-500' : 'bg-emerald-500'} /></td>}
                    {fin && <td className="td text-right tabular-nums">{moneyShort(s.received)}</td>}
                    <td className="td text-slate-500">{fmtDate(s.endDate)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!data.sites.length && <EmptyState title="No projects yet" />}
        </div>
      </Card>
      )}

      {(showTasks || showReports) && (
      <div className={cn("grid gap-6", showTasks && showReports ? "lg:grid-cols-3" : showTasks ? "lg:grid-cols-2" : "")}>
        {showTasks && (
        <>
        <Card>
          <CardHeader title="Overdue tasks" subtitle={`${data.overdueTasks.length} need attention`} icon={AlertTriangle} />
          <TaskList tasks={data.overdueTasks} overdue />
        </Card>
        <Card>
          <CardHeader title="Upcoming tasks" subtitle="Due in the next 7 days" icon={CalendarClock} />
          <TaskList tasks={data.upcomingTasks} />
        </Card>
        </>
        )}
        {showReports && (
        <Card>
          <CardHeader title="Latest site reports" icon={ClipboardList} />
          {data.recentReports.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.recentReports.map((r) => (
                <li key={r._id} className="flex gap-3 px-5 py-3">
                  <Avatar name={r.submittedBy?.name} className="size-7 text-[10px]" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm"><span className="font-medium">{r.project?.code}</span> <span className="text-slate-500">· {fmtDate(r.date, 'dd MMM')}</span></p>
                    <p className="line-clamp-2 text-xs text-slate-500">{r.workDone}</p>
                    {r.issues && <p className="mt-1 line-clamp-1 text-xs text-red-600">⚠ {r.issues}</p>}
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400">{ago(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : <EmptyState title="No reports yet" className="py-8" />}
        </Card>
        )}
      </div>
      )}
    </div>
  );
}
