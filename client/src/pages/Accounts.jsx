import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Landmark, Pencil, Plus, ScrollText, Trash2 } from 'lucide-react';
import { useApi, useAction } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../components/data/Dialogs';
import ModuleTabs from '../components/data/ModuleTabs';
import ExportMenu from '../components/data/ExportMenu';
import { accountFields, journals } from '../config/modules';
import { Badge, Button, Card, EmptyState, IconButton, Input, PageLoader, SearchInput, Select, StatCard, useConfirm } from '../components/ui';
import { cn, dateInput, fmtDate, money, today } from '../lib/format';
import { del, toastError } from '../lib/api';
import { useQueryClient } from '@tanstack/react-query';

const TYPES = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'];
const BOOKS = [['cash-book', 'Cash book'], ['bank-book', 'Bank book'], ['general-ledger', 'General ledger'], ['trial-balance', 'Trial balance'], ['profit-loss-statement', 'Profit & loss'], ['balance-sheet', 'Balance sheet'], ['cash-flow', 'Cash flow'], ['gst', 'GST'], ['tds', 'TDS']];
const side = (v) => `${money(Math.abs(v), true)} ${v < 0 ? 'Cr' : 'Dr'}`;

function Chart() {
  const { data, isLoading } = useApi('/accounts/balances');
  const { data: reports } = useApi('/reports');
  const { can } = useAuth();
  const dialog = useDialog();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  if (isLoading) return <PageLoader />;
  const rows = (data?.items || []).filter((a) => `${a.code} ${a.name} ${a.group || ''}`.toLowerCase().includes(q.toLowerCase()));
  const open = (a) => dialog.form({ title: a ? `Edit ${a.name}` : 'New account', url: a ? `/accounts/chart/${a._id}` : '/accounts/chart', method: a ? 'put' : 'post', defaults: a || {}, fields: accountFields, size: 'lg', success: 'Account saved' });
  const remove = async (a) => {
    if (!(await confirm({ title: `Delete ${a.name}?`, message: 'Only accounts without entries can be deleted.', confirmText: 'Delete' }))) return;
    try {
      await del(`/accounts/chart/${a._id}`);
      qc.invalidateQueries();
    } catch (e) {
      toastError(e);
    }
  };
  const have = new Set((Array.isArray(reports) ? reports : []).map((r) => r.key));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {BOOKS.filter(([k]) => have.has(k)).map(([k, l]) => <Button key={k} size="sm" variant="secondary" icon={BookOpen} to={`/reports?r=${k}`}>{l}</Button>)}
      </div>
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3 dark:border-slate-800">
          <SearchInput value={q} onChange={setQ} placeholder="Search account…" className="w-full sm:max-w-xs" />
          <div className="ml-auto flex gap-2">
            <ExportMenu module="accounts" size="sm" load={async () => ({ title: 'Chart of accounts', filename: 'chart-of-accounts', columns: [{ key: 'code', label: 'Code' }, { key: 'name', label: 'Account' }, { key: 'type', label: 'Type' }, { key: 'group', label: 'Group' }, { key: 'balance', label: 'Balance (Dr +)', type: 'currency' }], rows })} />
            {can('accounts', 'create') && <Button size="sm" icon={Plus} onClick={() => open()}>New account</Button>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-slate-50/70 dark:bg-slate-800/30"><tr><th className="th">Code</th><th className="th">Account</th><th className="th">Group</th><th className="th text-right">Balance today</th><th className="th w-24" /></tr></thead>
            {TYPES.map((t) => {
              const list = rows.filter((a) => a.type === t);
              return list.length > 0 && (
                <tbody key={t} className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr className="bg-slate-50 dark:bg-slate-800/50"><td colSpan={5} className="td text-xs font-semibold tracking-wide text-slate-500 uppercase">{t}</td></tr>
                  {list.map((a) => (
                    <tr key={a._id} className={cn(!a.active && 'opacity-50')}>
                      <td className="td font-mono text-xs">{a.code}</td>
                      <td className="td font-medium"><Link className="hover:text-brand-700 hover:underline" to={`/reports?r=general-ledger&account=${a._id}`}>{a.name}</Link> {a.isBank && <Badge tone="blue">Bank</Badge>} {a.isCash && <Badge tone="green">Cash</Badge>}</td>
                      <td className="td text-slate-500">{a.group || '—'}</td><td className="td text-right tabular-nums">{side(a.balance)}</td>
                      <td className="td text-right">{can('accounts', 'edit') && <IconButton icon={Pencil} label={`Edit ${a.name}`} onClick={() => open(a)} />}{!a.key && can('accounts', 'delete') && <IconButton icon={Trash2} label={`Delete ${a.name}`} onClick={() => remove(a)} />}</td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      </Card>
    </div>
  );
}

function Reconciliation() {
  const { data: chart } = useApi('/accounts/chart', { isBank: true, active: true, limit: 200 });
  const banks = chart?.items || [];
  const [picked, setPicked] = useState('');
  const [to, setTo] = useState(today());
  const [onlyOpen, setOnlyOpen] = useState(true);
  const account = picked || banks[0]?._id;
  const { data } = useApi(account ? '/accounts/reconciliation' : null, { account, to: to || undefined });
  const action = useAction();
  const { can } = useAuth();
  if (chart && !banks.length) return <Card><EmptyState icon={Landmark} title="No bank account" description="Mark an account as a bank account in the chart of accounts." /></Card>;
  const clear = (key, clearedOn) => action.mutate({ url: '/accounts/reconciliation', body: { account, key, clearedOn }, success: false });
  const rows = (data?.items || []).filter((r) => !onlyOpen || !r.clearedOn);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select className="w-64" aria-label="Bank account" value={account || ''} options={banks.map((b) => ({ value: b._id, label: b.name }))} onChange={(e) => setPicked(e.target.value)} />
        <Input type="date" className="w-40" aria-label="Up to" value={to} onChange={(e) => setTo(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />Only entries not in the bank statement</label>
      </div>
      {!data ? <PageLoader /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Balance in our books" value={side(data.bookBalance)} />
            <StatCard label="Deposits not yet credited" value={money(data.uncreditedDeposits, true)} />
            <StatCard label="Payments not yet cleared" value={money(data.unpresentedPayments, true)} />
            <StatCard label="Bank statement should show" value={side(data.bankBalance)} tone="green" />
          </div>
          <Card className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50/70 dark:bg-slate-800/30"><tr><th className="th">Date</th><th className="th">Entry</th><th className="th text-right">In</th><th className="th text-right">Out</th><th className="th">Date in bank statement</th></tr></thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td className="td">{fmtDate(r.date)}</td><td className="td !whitespace-normal">{[r.voucher || r.code, r.narration].filter(Boolean).join(' · ')}</td>
                    <td className="td text-right tabular-nums">{r.dr ? money(r.dr, true) : ''}</td><td className="td text-right tabular-nums">{r.cr ? money(r.cr, true) : ''}</td>
                    <td className="td"><Input type="date" className="w-40" aria-label="Cleared on" disabled={!can('accounts', 'edit')} value={dateInput(r.clearedOn) || ''} onChange={(e) => (!e.target.value || e.target.value > '2000') && clear(r.key, e.target.value || null)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!rows.length && <EmptyState title="Everything is matched" className="py-10" />}
          </Card>
        </>
      )}
    </div>
  );
}

export default function Accounts() {
  return (
    <ModuleTabs title="Accounts" description="Bills, payments, wages and expenses post here on their own. Add journal and contra entries for the rest."
      tabs={[
        { to: '/accounts', label: 'Chart of accounts', icon: BookOpen, module: 'accounts', element: <Chart /> },
        { to: '/accounts/journals', label: 'Journal & contra', icon: ScrollText, config: journals },
        { to: '/accounts/reconciliation', label: 'Bank reconciliation', icon: Landmark, module: 'accounts', element: <Reconciliation /> },
      ]} />
  );
}
