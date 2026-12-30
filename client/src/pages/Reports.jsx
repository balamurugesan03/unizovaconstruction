import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, X } from 'lucide-react';
import { useApi, useDebounce } from '../lib/hooks';
import { Card, PageHeader, Button, Input, EmptyState, PageLoader, SearchInput, Select } from '../components/ui';
import RefSelect from '../components/data/RefSelect';
import ExportMenu from '../components/data/ExportMenu';
import { renderCell } from '../components/data/DataTable';
import { REF } from '../config/resources';
import { LEDGER } from '../config/modules';
import * as C from '../lib/constants';
import { fmtDate, money, number, cn } from '../lib/format';

const NUM = ['currency', 'number', 'percent'];
const CASH = { endpoint: '/accounts/cash-bank', lookup: true, label: (o) => o.name };
// Filter of a report -> query field and the picker for it
const PICK = {
  project: ['project', REF.project, 'All projects'], site: ['site', REF.site, 'All sites'], vendor: ['vendor', REF.vendor, 'Supplier'], client: ['client', REF.client, 'Client'], material: ['material', REF.material, 'Material'],
  account: ['account', LEDGER, 'Account'], cashAccount: ['account', CASH, 'Cash account'], bankAccount: ['account', CASH, 'Bank account'],
};
const STATUS = {
  Project: C.PROJECT_STATUS, Purchase: [...new Set([...(C.PO_STATUS || []), ...C.BILL_STATUS])], Billing: C.BILL_STATUS, Labour: ['Present', 'Half Day', 'Absent'], Site: ['Pending', 'Approved', 'Rejected'],
  'Quality & Safety': ['Scheduled', 'Completed', 'Approved', 'Rejected', 'Open', 'Investigating', 'Closed'],
};

export default function Reports() {
  const [params, setParams] = useSearchParams();
  const { data: list } = useApi('/reports');
  const reports = list || [];
  const wanted = params.get('r');
  const meta = reports.find((r) => r.key === wanted) || (!wanted && (reports.find((r) => r.key === 'profit-loss') || reports[0])) || null;
  const [f, setF] = useState(() => Object.fromEntries([...params.entries()].filter(([k]) => k !== 'r')));
  const [q, setQ] = useState('');
  const dq = useDebounce(q);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v || undefined }));
  const has = (k) => meta?.filters.includes(k);
  const query = { q: dq || undefined };
  if (has('period')) query.from = f.from;
  if (has('period') || has('to')) query.to = f.to;
  for (const k of ['status', 'every']) if (has(k)) query[k] = f[k];
  for (const [k, [field]] of Object.entries(PICK)) if (has(k)) query[field] = f[field];
  const ready = meta && (!meta.needs || query[meta.needs]);
  const { data, isLoading, error } = useApi(ready ? `/reports/${meta.key}` : null, query);

  if (!list) return <PageLoader />;
  if (!meta) return <EmptyState title="Report not available" description="Your role cannot open this report." action={<Button to="/reports">All reports</Button>} />;
  const groups = [...new Set(reports.map((r) => r.group))];
  const picked = Object.entries(PICK).filter(([k, [, ref]]) => has(k) && ref);
  const statusOptions = meta.key === 'site-performance' ? C.PROJECT_STATUS : STATUS[meta.group];
  const active = Object.values(query).some(Boolean);
  const choose = (key) => { setParams({ r: key }); setQ(''); setF((s) => ({ from: s.from, to: s.to, project: s.project })); };
  const subtitle = [query.from || query.to ? `${query.from ? fmtDate(query.from) : 'Start'} – ${query.to ? fmtDate(query.to) : 'today'}` : '', data?.note].filter(Boolean).join(' · ');

  return (
    <div>
      <PageHeader title="Reports" description="Live figures from your records. Filter, then print or export to PDF and Excel."
        actions={data && <ExportMenu module="reports" load={async () => ({ title: data.title, subtitle, filename: meta.key, columns: data.columns, rows: data.rows, totals: Object.keys(data.totals || {}).length ? data.totals : undefined })} />} />
      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <div className="no-print lg:hidden"><Select aria-label="Report" value={meta.key} options={reports.map((r) => ({ value: r.key, label: `${r.group} · ${r.title}` }))} onChange={(e) => choose(e.target.value)} /></div>
        <Card className="no-print hidden h-fit max-h-[80vh] overflow-y-auto p-2 lg:block">
          {groups.map((g) => (
            <div key={g} className="mb-2">
              <p className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{g}</p>
              {reports.filter((r) => r.group === g).map((r) => (
                <button key={r.key} type="button" onClick={() => choose(r.key)}
                  className={cn('w-full rounded-lg px-3 py-1.5 text-left text-sm transition', r.key === meta.key ? 'bg-brand-50 font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-300' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800')}>{r.title}</button>
              ))}
            </div>
          ))}
        </Card>

        <Card className="print-area min-w-0 overflow-hidden">
          <div className="space-y-3 border-b border-slate-100 p-4 dark:border-slate-800">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold"><BarChart3 className="size-4 text-brand-600" />{data?.title || meta.title}</h2>
              <p className="text-xs text-slate-500">{data ? [`${data.rows.length} rows`, subtitle, `generated ${fmtDate(data.generatedAt, 'dd MMM yyyy, hh:mm a')}`].filter(Boolean).join(' · ') : ''}</p>
            </div>
            <div className="no-print flex flex-wrap items-center gap-2">
              <SearchInput value={q} onChange={setQ} placeholder="Search in report…" className="w-full sm:w-48" />
              {has('period') && <Input type="date" className="w-40" value={f.from || ''} onChange={(e) => set('from', e.target.value)} title="From" aria-label="From" />}
              {(has('period') || has('to')) && <Input type="date" className="w-40" value={f.to || ''} onChange={(e) => set('to', e.target.value)} title="To" aria-label="To" />}
              {picked.map(([k, [field, ref, label]]) => (
                <div key={k} className="w-52"><RefSelect endpoint={ref.endpoint} lookup={ref.lookup} labelOf={ref.label} sub={ref.sub} params={k === 'site' ? { project: f.project } : typeof ref.params === 'object' ? ref.params : undefined} placeholder={label} value={f[field] || ''} onChange={(v) => set(field, v)} /></div>
              ))}
              {has('every') && <Select className="w-36" aria-label="Group by" value={f.every || (meta.key === 'wage-register' ? 'monthly' : 'daily')} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]} onChange={(e) => set('every', e.target.value)} />}
              {has('status') && statusOptions && <Select className="w-40" aria-label="Status" value={f.status || ''} placeholder="All status" options={statusOptions} onChange={(e) => set('status', e.target.value)} />}
              {active && <Button variant="ghost" size="sm" icon={X} onClick={() => { setF({}); setQ(''); }}>Clear</Button>}
            </div>
          </div>
          {!ready ? <EmptyState title={`Select ${{ account: 'an account', material: 'a material', vendor: 'a supplier', client: 'a client' }[meta.needs] || 'a filter'} to see this report`} />
            : error ? <EmptyState title="Report could not be loaded" description={error.response?.data?.message} />
              : isLoading || !data ? <PageLoader /> : data.rows.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-slate-50/70 dark:bg-slate-800/30">
                      <tr>{data.columns.map((c) => <th key={c.key} className={cn('th', NUM.includes(c.type) && 'text-right')}>{c.label}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.rows.map((r, i) => (
                        <tr key={i} className={cn('hover:bg-slate-50/60 dark:hover:bg-slate-800/30', r.bold && 'bg-slate-50 font-semibold dark:bg-slate-800/50')}>
                          {data.columns.map((c) => (
                            <td key={c.key} className={cn('td', NUM.includes(c.type) && 'text-right', c.type === 'currency' && Number(r[c.key]) < 0 && 'text-red-600')}>
                              {r[c.key] == null && NUM.includes(c.type) ? '' : renderCell(c, r)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    {Object.keys(data.totals || {}).length > 0 && (
                      <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold dark:border-slate-700 dark:bg-slate-800/50">
                        <tr>
                          {data.columns.map((c, i) => (
                            <td key={c.key} className={cn('td', NUM.includes(c.type) && 'text-right', Number(data.totals[c.key]) < 0 && 'text-red-600')}>
                              {i === 0 ? 'Total' : c.key in data.totals ? (c.type === 'currency' ? money(data.totals[c.key]) : number(data.totals[c.key])) : ''}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              ) : <EmptyState title="No data for the selected filters" />}
        </Card>
      </div>
    </div>
  );
}
