import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Flag, GanttChart, ListChecks, MoreHorizontal, Plus } from 'lucide-react';
import { useApi, useAction, useLocalStorage } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../components/data/Dialogs';
import RefSelect from '../components/data/RefSelect';
import ExportMenu from '../components/data/ExportMenu';
import { REF, tasks as tasksConfig } from '../config/resources';
import { Badge, Button, Card, EmptyState, Menu, PageHeader, PageLoader, Segmented, StatCard, StatusBadge } from '../components/ui';
import { cn, fmtDate } from '../lib/format';

const DAY = 86_400_000;
const day = (d) => { const x = new Date(d); return new Date(x.getFullYear(), x.getMonth(), x.getDate()); };
const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const diff = (a, b) => Math.round((b - a) / DAY);
const now = () => day(new Date());
const isLate = (t) => t.status !== 'Done' && t.dueDate && day(t.dueDate) < now();
const span = (t) => {
  const e = t.dueDate || t.startDate;
  if (!e) return null;
  const s = day(t.startDate || t.dueDate);
  return [s, day(e) < s ? s : day(e)];
};
// Bars carry the status by colour and by the label in the first column
const BAR = { 'To Do': 'bg-slate-400', 'In Progress': 'bg-blue-500', 'On Hold': 'bg-amber-500', Done: 'bg-emerald-500' };

/** Work breakdown structure: tasks under their parent, numbered 1, 1.1, 1.1.1 */
function outline(tasks) {
  const ids = new Set(tasks.map((t) => t._id));
  const kids = new Map();
  for (const t of tasks) {
    const p = t.parent && ids.has(t.parent._id) ? t.parent._id : '';
    kids.set(p, [...(kids.get(p) || []), t]);
  }
  const out = [];
  const walk = (p, no, level) => (kids.get(p) || [])
    .sort((a, b) => new Date(a.startDate || a.dueDate || 0) - new Date(b.startDate || b.dueDate || 0))
    .forEach((t, i) => {
      const wbs = no ? `${no}.${i + 1}` : `${i + 1}`;
      out.push({ ...t, wbs, level, group: kids.has(t._id) });
      walk(t._id, wbs, level + 1);
    });
  walk('', '', 0);
  return out;
}

const tip = (t) => [`${t.title} (${t.status}, ${t.progress || 0}%)`, `${fmtDate(t.startDate)} to ${fmtDate(t.dueDate)}`, t.assignedTo?.name, t.dependsOn?.length && `After: ${t.dependsOn.map((d) => d.title).join(', ')}`, isLate(t) && `Late by ${diff(day(t.dueDate), now())} days`].filter(Boolean).join('\n');

function Gantt({ rows, milestones, actions }) {
  const [px, setPx] = useLocalStorage('gantt-zoom', 12);
  const dated = rows.map(span).filter(Boolean);
  const marks = milestones.filter((m) => m.dueDate);
  if (!dated.length && !marks.length) return <EmptyState icon={GanttChart} title="No dated tasks" description="Give the tasks a start and due date to see the schedule." />;
  const starts = [...dated.map((d) => d[0]), ...marks.map((m) => day(m.dueDate)), now()];
  const ends = [...dated.map((d) => d[1]), ...marks.map((m) => day(m.dueDate)), now()];
  const from = add(new Date(Math.min(...starts)), -3);
  const days = Math.min(Math.max(diff(from, new Date(Math.max(...ends))) + 8, Math.ceil(1100 / px)), 1500);
  const x = (d) => diff(from, d) * px;
  const months = [];
  for (let d = from; diff(from, d) < days; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) months.push(d);
  const width = days * px;
  const grid = { backgroundImage: 'linear-gradient(to right, rgba(148,163,184,.18) 1px, transparent 1px)', backgroundSize: `${px * 7}px 100%` };
  return (
    <>
      <div className="flex justify-end p-3"><Segmented value={px} onChange={setPx} options={[{ value: 28, label: 'Days' }, { value: 12, label: 'Weeks' }, { value: 4, label: 'Months' }]} /></div>
      <div className="max-h-[70vh] overflow-auto border-t border-slate-100 dark:border-slate-800">
        <div style={{ width: width + 280 }} className="relative">
          <div className="sticky top-0 z-20 flex h-9 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            <div className="sticky left-0 z-10 w-[280px] shrink-0 border-r border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-900">Task</div>
            <div className="relative flex-1">{months.map((m) => <span key={+m} className="absolute top-2.5 border-l border-slate-300 pl-1.5 whitespace-nowrap dark:border-slate-600" style={{ left: x(m) }}>{fmtDate(m, 'MMM yy')}</span>)}</div>
          </div>
          <div className="pointer-events-none absolute top-9 bottom-0 z-[5] w-0.5 bg-red-500/70" style={{ left: 280 + x(now()) }} title="Today" />
          {marks.length > 0 && (
            <div className="flex h-9 border-b border-slate-100 dark:border-slate-800">
              <div className="sticky left-0 z-10 flex w-[280px] shrink-0 items-center gap-2 border-r border-slate-200 bg-white px-3 text-sm font-medium dark:border-slate-700 dark:bg-slate-900"><Flag className="size-3.5" />Milestones</div>
              <div className="relative flex-1" style={grid}>{marks.map((m) => <span key={m._id} title={`${m.title}\n${fmtDate(m.dueDate)} · ${m.status}`} className={cn('absolute top-2.5 size-4 rotate-45 rounded-sm', m.status === 'Pending' ? 'bg-violet-500' : 'bg-emerald-500')} style={{ left: x(day(m.dueDate)) - 4 }} />)}</div>
            </div>
          )}
          {rows.map((t) => {
            const s = span(t);
            const w = s && (diff(s[0], s[1]) + 1) * px;
            return (
              <div key={t._id} className="group flex h-10 border-b border-slate-100 dark:border-slate-800">
                <div className="sticky left-0 z-10 flex w-[280px] shrink-0 items-center gap-2 border-r border-slate-200 bg-white pr-1 text-sm dark:border-slate-700 dark:bg-slate-900" style={{ paddingLeft: 12 + t.level * 14 }}>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400">{t.wbs}</span>
                  <span className={cn('min-w-0 flex-1 truncate', t.group && 'font-semibold')} title={tip(t)}>{t.title}</span>
                  {isLate(t) && <AlertTriangle className="size-3.5 shrink-0 text-red-600" aria-label="Late" />}
                  <Menu items={actions(t)} trigger={<button type="button" aria-label={`Actions for ${t.title}`} className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"><MoreHorizontal className="size-4" /></button>} />
                </div>
                <div className="relative flex-1" style={grid}>
                  {s && (
                    <div title={tip(t)} className={cn('absolute top-2.5 h-5 overflow-hidden rounded', BAR[t.status], isLate(t) && 'ring-2 ring-red-500')} style={{ left: x(s[0]), width: Math.max(w, 6) }}>
                      <div className="h-full bg-black/25" style={{ width: `${t.progress || 0}%` }} />
                    </div>
                  )}
                  {s && <span className="absolute top-3 pl-2 text-[11px] whitespace-nowrap text-slate-500" style={{ left: x(s[0]) + Math.max(w, 6) }}>{t.progress ? `${t.progress}%` : ''} {t.assignedTo?.name}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap gap-4 p-3 text-xs text-slate-500">
        {Object.entries(BAR).map(([k, c]) => <span key={k} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-sm', c)} />{k}</span>)}
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm ring-2 ring-red-500" />Late</span><span>Darker part = work completed</span>
      </div>
    </>
  );
}

function Calendar({ rows, milestones, open }) {
  const [month, setMonth] = useState(() => new Date(now().getFullYear(), now().getMonth(), 1));
  const first = add(month, -((month.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => add(first, i));
  const on = (d) => rows.filter((t) => t.dueDate && +day(t.dueDate) === +d);
  const move = (n) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <div className="p-3">
      <div className="mb-3 flex items-center gap-2"><Button size="sm" variant="secondary" icon={ChevronLeft} aria-label="Previous month" onClick={() => move(-1)} /><b className="w-40 text-center">{fmtDate(month, 'MMMM yyyy')}</b><Button size="sm" variant="secondary" icon={ChevronRight} aria-label="Next month" onClick={() => move(1)} /><span className="text-xs text-slate-500">Tasks on their due date</span></div>
      <div className="overflow-x-auto">
        <div className="grid min-w-[760px] grid-cols-7 gap-px overflow-hidden rounded-lg bg-slate-200 dark:bg-slate-700">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="bg-slate-50 p-2 text-center text-xs font-semibold text-slate-500 dark:bg-slate-800">{d}</div>)}
          {cells.map((d) => {
            const list = on(d);
            return (
              <div key={+d} className={cn('min-h-24 bg-white p-1.5 dark:bg-slate-900', d.getMonth() !== month.getMonth() && 'opacity-50')}>
                <p className={cn('mb-1 inline-flex size-6 items-center justify-center rounded-full text-xs', +d === +now() && 'bg-brand-600 font-bold text-white')}>{d.getDate()}</p>
                {milestones.filter((m) => m.dueDate && +day(m.dueDate) === +d).map((m) => <p key={m._id} className="mb-0.5 flex items-center gap-1 truncate rounded bg-violet-100 px-1.5 py-0.5 text-[11px] text-violet-900 dark:bg-violet-500/20 dark:text-violet-200"><Flag className="size-3 shrink-0" />{m.title}</p>)}
                {list.slice(0, 4).map((t) => <button key={t._id} type="button" title={tip(t)} onClick={() => open(t)} className={cn('mb-0.5 block w-full truncate rounded bg-slate-100 px-1.5 py-0.5 text-left text-[11px] hover:bg-slate-200 dark:bg-slate-800', isLate(t) && '!bg-red-100 text-red-800 dark:!bg-red-500/20 dark:text-red-200', t.status === 'Done' && 'line-through opacity-60')}>{t.title}</button>)}
                {list.length > 4 && <p className="px-1.5 text-[11px] text-slate-500">+{list.length - 4} more</p>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const PERIODS = {
  day: (d) => [d, d],
  week: (d) => { const s = add(d, -((d.getDay() + 6) % 7)); return [s, add(s, 6)]; },
  month: (d) => [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 0)],
};

/** What should be worked on in a day, week or month: every open task whose dates touch the period. */
function WorkPlan({ rows, actions, title }) {
  const [period, setPeriod] = useState('week');
  const [at, setAt] = useState(now());
  const [s, e] = PERIODS[period](at);
  const step = (n) => setAt(period === 'month' ? new Date(at.getFullYear(), at.getMonth() + n, 1) : add(at, n * (period === 'week' ? 7 : 1)));
  const list = rows.filter((t) => { const r = span(t); return r && r[0] <= e && (r[1] >= s || (t.status !== 'Done' && s <= now())); });
  const label = period === 'day' ? fmtDate(s, 'EEE, dd MMM yyyy') : `${fmtDate(s)} – ${fmtDate(e)}`;
  const columns = [{ key: 'title', label: 'Task' }, { key: 'project.name', label: 'Project' }, { key: 'area', label: 'Area' }, { key: 'assignedTo.name', label: 'Assigned to' }, { key: 'startDate', label: 'Start', type: 'date' }, { key: 'dueDate', label: 'Due', type: 'date' }, { key: 'progress', label: 'Progress', type: 'percent' }, { key: 'status', label: 'Status' }];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 p-3">
        <Segmented value={period} onChange={setPeriod} options={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />
        <Button size="sm" variant="secondary" icon={ChevronLeft} aria-label="Earlier" onClick={() => step(-1)} /><b className="text-sm">{label}</b><Button size="sm" variant="secondary" icon={ChevronRight} aria-label="Later" onClick={() => step(1)} />
        <Button size="sm" variant="ghost" onClick={() => setAt(now())}>Today</Button>
        <span className="ml-auto"><ExportMenu size="sm" module="tasks" load={async () => ({ title: `Work plan · ${title}`, subtitle: label, filename: 'work-plan', columns, rows: list })} /></span>
      </div>
      {list.length ? (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800">
          {list.map((t) => (
            <li key={t._id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-56"><p className="truncate font-medium">{t.title}</p><p className="truncate text-xs text-slate-500">{[t.project?.name, t.area, t.assignedTo?.name || 'Not assigned'].filter(Boolean).join(' · ')}</p></div>
              <span className={cn('text-xs text-slate-500', isLate(t) && 'font-semibold text-red-600')}>{fmtDate(t.startDate, 'dd MMM')} – {fmtDate(t.dueDate, 'dd MMM')}{isLate(t) && ` · ${diff(day(t.dueDate), now())} days late`}</span>
              <Badge>{t.progress || 0}%</Badge><StatusBadge value={t.status} />
              <Menu items={actions(t)} trigger={<button type="button" aria-label={`Actions for ${t.title}`} className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"><MoreHorizontal className="size-4" /></button>} />
            </li>
          ))}
        </ul>
      ) : <EmptyState title="No work planned for this period" />}
    </div>
  );
}

function Delays({ rows, actions }) {
  const late = rows.filter(isLate).sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const moved = rows.filter((t) => t.reschedules?.length);
  const Row = ({ t, children }) => (
    <li className="flex items-center gap-3 px-4 py-3 text-sm"><div className="min-w-0 flex-1"><p className="font-medium">{t.title}</p><p className="text-xs text-slate-500">{[t.project?.name, t.assignedTo?.name].filter(Boolean).join(' · ')}</p>{children}</div><Menu items={actions(t)} trigger={<button type="button" aria-label={`Actions for ${t.title}`} className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"><MoreHorizontal className="size-4" /></button>} /></li>
  );
  return (
    <div className="grid divide-slate-100 lg:grid-cols-2 lg:divide-x dark:divide-slate-800">
      <div><h3 className="px-4 pt-4 font-semibold">Late now ({late.length})</h3>{late.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{late.map((t) => <Row key={t._id} t={t}><p className="text-xs text-red-600">{diff(day(t.dueDate), now())} days late · due {fmtDate(t.dueDate)}{t.delayReason ? ` · ${t.delayReason}` : ''}</p></Row>)}</ul> : <EmptyState title="Nothing is late" className="py-10" />}</div>
      <div><h3 className="px-4 pt-4 font-semibold">Schedule changes ({moved.length})</h3>{moved.length ? <ul className="divide-y divide-slate-100 dark:divide-slate-800">{moved.map((t) => <Row key={t._id} t={t}>{t.reschedules.map((r) => <p key={r._id} className="text-xs text-slate-500">{fmtDate(r.from)} → {fmtDate(r.to)} ({r.from && r.to ? `${diff(day(r.from), day(r.to))} days` : ''}){r.reason ? ` · ${r.reason}` : ''}</p>)}</Row>)}</ul> : <EmptyState title="No dates were changed" className="py-10" />}</div>
    </div>
  );
}

export default function Planning() {
  const [params, setParams] = useSearchParams();
  const project = params.get('project') || '';
  const view = params.get('view') || 'gantt';
  const set = (k, v) => setParams((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const { can } = useAuth();
  const nav = useNavigate();
  const action = useAction();
  const dialog = useDialog();
  const { data, isLoading } = useApi('/tasks', { project: project || undefined, limit: 1000, sort: 'startDate' });
  const { data: ms } = useApi(can('milestones') ? '/milestones' : null, { project: project || undefined, limit: 500 });
  const rows = useMemo(() => outline(data?.items || []), [data]);
  const milestones = ms?.items || [];
  const ctx = { nav, action, dialog, can };
  const actions = (t) => tasksConfig.rowActions(t, ctx).filter(Boolean);
  const comments = (t) => actions(t).at(-1).onClick();
  const late = rows.filter(isLate).length;
  return (
    <div>
      <PageHeader title="Planning" description="Work breakdown, Gantt chart, calendar and daily, weekly or monthly work plan."
        actions={<>{can('projects') && <div className="w-64"><RefSelect {...REF.project} labelOf={REF.project.label} placeholder="All projects" value={project} onChange={(v) => set('project', v)} /></div>}{can('tasks', 'create') && <Button icon={Plus} onClick={() => nav(`/tasks?create=1${project ? `&project=${project}` : ''}`)}>New task</Button>}</>} />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tasks" value={rows.length} /><StatCard label="Completed" value={rows.filter((t) => t.status === 'Done').length} tone="green" />
        <StatCard label="Late" value={late} tone={late ? 'red' : 'slate'} /><StatCard label="Milestones pending" value={milestones.filter((m) => m.status === 'Pending').length} tone="violet" />
      </div>
      <div className="mb-3 overflow-x-auto"><Segmented value={view} onChange={(v) => set('view', v)} options={[{ value: 'gantt', label: 'Gantt', icon: GanttChart }, { value: 'calendar', label: 'Calendar', icon: CalendarDays }, { value: 'plan', label: 'Work plan', icon: ListChecks }, { value: 'delays', label: 'Delays', icon: AlertTriangle }]} /></div>
      {data?.total > 1000 && <p className="mb-3 text-sm text-amber-700">Showing the first 1,000 tasks. Select a project to see all of its tasks.</p>}
      <Card className="overflow-hidden">
        {isLoading ? <PageLoader /> : view === 'gantt' ? <Gantt rows={rows} milestones={milestones} actions={actions} /> : view === 'calendar' ? <Calendar rows={rows} milestones={milestones} open={comments} />
          : view === 'plan' ? <WorkPlan rows={rows} actions={actions} title={rows[0] && project ? rows[0].project?.name : 'All projects'} /> : <Delays rows={rows} actions={actions} />}
      </Card>
    </div>
  );
}
