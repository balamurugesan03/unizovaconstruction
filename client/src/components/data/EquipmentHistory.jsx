import { useApi } from '../../lib/hooks';
import { Badge, EmptyState, KeyValue, PageLoader, StatusBadge } from '../ui';
import { fmtDate, money, number } from '../../lib/format';

export function EquipmentHistory({ id }) {
  const { data } = useApi(`/equipment/${id}/history`);
  if (!data) return <PageLoader />;
  const { equipment: e, moves, logs } = data;
  const cost = (t) => logs.filter((l) => t.includes(l.type)).reduce((s, l) => s + (l.cost || 0), 0);
  const where = (p) => p?.name || 'Yard';
  return (
    <div className="space-y-6">
      <KeyValue cols={4} items={[
        { label: 'Status', value: <StatusBadge value={e.status} /> }, { label: 'Location', value: where(e.currentProject) }, { label: 'Operator', value: e.operator }, { label: 'Hours run', value: number(e.totalHours) },
        { label: 'Next service', value: fmtDate(e.nextServiceDate) }, { label: 'Insurance expiry', value: fmtDate(e.insuranceExpiry) }, { label: 'Fuel cost', value: money(cost(['Fuel'])) }, { label: 'Service & repair cost', value: money(cost(['Maintenance', 'Repair'])) },
      ]} />
      <section>
        <h4 className="mb-2 text-sm font-semibold">Allocation history</h4>
        {moves.length ? <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
          {moves.map((m) => <li key={m._id} className="flex flex-wrap items-center gap-2 px-3 py-2"><StatusBadge value={m.type} /><span>{where(m.fromProject)} → {where(m.toProject)}</span><span className="ml-auto text-xs text-slate-500">{fmtDate(m.date)} · {m.by?.name}{m.expectedReturn ? ` · back by ${fmtDate(m.expectedReturn)}` : ''}</span></li>)}
        </ul> : <EmptyState title="Never moved" className="py-6" />}
      </section>
      <section>
        <h4 className="mb-2 text-sm font-semibold">Usage, fuel and service</h4>
        {logs.length ? <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-700">
          {logs.map((l) => <li key={l._id} className="flex flex-wrap items-center gap-2 px-3 py-2"><Badge>{l.type}</Badge><span>{[l.hours > 0 && `${number(l.hours)} h`, l.fuelLitres > 0 && `${number(l.fuelLitres)} L`, l.cost > 0 && money(l.cost), l.description].filter(Boolean).join(' · ')}</span><span className="ml-auto text-xs text-slate-500">{fmtDate(l.date)} · {where(l.project)}</span></li>)}
        </ul> : <EmptyState title="No entries yet" className="py-6" />}
      </section>
    </div>
  );
}
