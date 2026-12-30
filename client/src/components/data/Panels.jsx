import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, CheckCircle2, Send } from 'lucide-react';
import { useApi, useAction } from '../../lib/hooks';
import { useAuth } from '../../context/AuthContext';
import { Avatar, Badge, Button, EmptyState, KeyValue, PageLoader, StatusBadge, Textarea, useConfirm } from '../ui';
import PrintDocument, { PartyBlock } from './PrintDocument';
import { ago, cn, fmtDate, fmtDateTime, money, number } from '../../lib/format';

/** Approvals so far and the last rejection reason of a document. */
export function ApprovalTrail({ doc }) {
  if (!doc.approvals?.length && !doc.rejectReason) return null;
  return (
    <div className="no-print mb-4 flex flex-wrap items-center gap-2 text-sm">
      {doc.approvals?.map((a) => <Badge key={a._id || a.at} tone="green"><CheckCircle2 className="size-3" /> Level {a.level} · {a.name} · {fmtDateTime(a.at)}{a.remarks ? ` · ${a.remarks}` : ''}</Badge>)}
      {doc.rejectReason && !doc.approvals?.length && <Badge tone="red">Rejected: {doc.rejectReason}</Badge>}
    </div>
  );
}

const Table = ({ head, children }) => (
  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
    <table className="w-full"><thead className="bg-slate-50 dark:bg-slate-800/50"><tr>{head.map((h, i) => <th key={i} className={cn('th', h?.right && 'text-right')}>{h?.right || h}</th>)}</tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{children}</tbody></table>
  </div>
);

/* ---------------- Tasks ---------------- */
export function TaskComments({ task }) {
  const { data, isLoading } = useApi(`/tasks/${task._id}/comments`);
  const [text, setText] = useState('');
  const action = useAction();
  const send = (e) => {
    e.preventDefault();
    if (text.trim()) action.mutate({ url: `/tasks/${task._id}/comments`, body: { text }, success: false }, { onSuccess: () => setText('') });
  };
  return (
    <div className="space-y-4">
      {task.reschedules?.length > 0 && (
        <div className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
          <p className="mb-1 font-semibold">Schedule changes</p>
          {task.reschedules.map((r) => <p key={r._id}>{fmtDate(r.from)} → {fmtDate(r.to)}{r.reason ? ` · ${r.reason}` : ''} <span className="opacity-70">({fmtDate(r.at)})</span></p>)}
        </div>
      )}
      {isLoading ? <PageLoader /> : data?.items?.length ? data.items.map((c) => (
        <div key={c._id} className="flex gap-3">
          <Avatar name={c.by?.name} className="size-7 text-[10px]" />
          <div className="min-w-0"><p className="text-xs text-slate-500"><b className="text-slate-800 dark:text-slate-200">{c.by?.name}</b> · {ago(c.createdAt)}</p><p className="text-sm whitespace-pre-line">{c.text}</p></div>
        </div>
      )) : <EmptyState title="No comments yet" className="py-6" />}
      <form onSubmit={send} className="flex items-end gap-2">
        <Textarea rows={2} placeholder="Write a comment…" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" icon={Send} loading={action.isPending}>Send</Button>
      </form>
    </div>
  );
}

/* ---------------- BOQ ---------------- */
export function BoqDocument({ id }) {
  const { data: b } = useApi(`/boq/${id}`);
  if (!b) return <PageLoader />;
  return (
    <>
      <ApprovalTrail doc={b} />
      <PrintDocument
        docTitle="Bill of Quantities" code={`${b.code} v${b.version || 1}`} status={b.status} partyLabel="Client" notes={b.notes}
        party={<PartyBlock name={b.client?.name || '—'} lines={[b.title]} />}
        meta={[{ label: 'Date', value: fmtDate(b.createdAt) }, { label: 'Type', value: b.projectType }, b.project && { label: 'Project', value: b.project.code }]}
        columns={[
          { key: 'description', label: 'Item', text: (i) => [i.category, i.area, i.description].filter(Boolean).join(' - '), render: (i) => <><p className="font-medium">{i.description}</p><p className="text-xs text-slate-500">{[i.category, i.area].filter(Boolean).join(' · ')}</p></> },
          { key: 'unit', label: 'Unit' }, { key: 'quantity', label: 'Qty', num: true },
          { key: 'materialAmount', label: 'Material', num: true, money: true }, { key: 'labourAmount', label: 'Labour', num: true, money: true },
          { key: 'equipmentAmount', label: 'Equipment', num: true, money: true }, { key: 'subcontractAmount', label: 'Subcontract', num: true, money: true },
          { key: 'amount', label: 'Amount', num: true, money: true },
        ]}
        items={b.items}
        totals={[
          { label: 'Cost of items', value: money(b.costTotal - (b.otherExpenses || 0), true) },
          b.otherExpenses > 0 && { label: 'Overheads', value: money(b.otherExpenses, true) },
          { label: `Margin (${b.profitMargin}%)`, value: money(b.profitAmount, true) },
          b.gstAmount > 0 && { label: `GST (${b.gstPercent}%)`, value: money(b.gstAmount, true) },
          { label: 'Total', value: money(b.grandTotal ?? b.total, true), strong: true },
        ]}
      />
    </>
  );
}

/** Item by item difference between two versions of an estimate. */
export function BoqCompare({ baseCode }) {
  const { data } = useApi('/boq', { baseCode, sort: 'version', limit: 100 });
  const [pick, setPick] = useState(null);
  if (!data) return <PageLoader />;
  const list = data.items;
  if (list.length < 2) return <EmptyState title="There is only one version" />;
  const [ai, bi] = pick || [list.length - 2, list.length - 1];
  const [a, b] = [list[ai], list[bi]];
  // Items are matched by name and area; repeated names are matched in order
  const keyed = (boq) => {
    const seen = {};
    return new Map(boq.items.map((i) => {
      const k = `${i.area || ''}|${i.description}`.toLowerCase();
      seen[k] = (seen[k] || 0) + 1;
      return [`${k}#${seen[k]}`, i];
    }));
  };
  const [am, bm] = [keyed(a), keyed(b)];
  const keys = [...new Set([...am.keys(), ...bm.keys()])];
  const Pick = ({ at }) => (
    <select className="input w-auto" aria-label="Version" value={at === 0 ? ai : bi} onChange={(e) => setPick(at === 0 ? [Number(e.target.value), bi] : [ai, Number(e.target.value)])}>
      {list.map((v, i) => <option key={v._id} value={i}>v{v.version} · {v.status}</option>)}
    </select>
  );
  const Diff = ({ v }) => <td className={cn('td text-right font-medium tabular-nums', v > 0 ? 'text-red-600' : v < 0 && 'text-emerald-600')}>{v > 0 ? '+' : ''}{money(v)}</td>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2"><Pick at={0} /> → <Pick at={1} /></div>
      <Table head={['Item', { right: `Qty v${a.version}` }, { right: `Qty v${b.version}` }, { right: `Cost v${a.version}` }, { right: `Cost v${b.version}` }, { right: 'Difference' }]}>
        {keys.map((k) => {
          const [x, y] = [am.get(k), bm.get(k)];
          const d = (y?.amount || 0) - (x?.amount || 0);
          return (
            <tr key={k} className={cn(!x && 'bg-emerald-50/60 dark:bg-emerald-500/5', !y && 'bg-red-50/60 dark:bg-red-500/5')}>
              <td className="td !whitespace-normal">{(x || y).description} {!x && <Badge tone="green">New</Badge>}{!y && <Badge tone="red">Removed</Badge>}</td>
              <td className="td text-right">{number(x?.quantity)}</td><td className="td text-right">{number(y?.quantity)}</td>
              <td className="td text-right">{money(x?.amount)}</td><td className="td text-right">{money(y?.amount)}</td><Diff v={d} />
            </tr>
          );
        })}
        {[['Total cost', 'costTotal'], ['Margin', 'profitAmount'], ['Value incl. GST', 'grandTotal']].map(([l, k]) => (
          <tr key={k} className="bg-slate-50 font-semibold dark:bg-slate-800/50"><td className="td" colSpan={3}>{l}</td><td className="td text-right">{money(a[k])}</td><td className="td text-right">{money(b[k])}</td><Diff v={(b[k] || 0) - (a[k] || 0)} /></tr>
        ))}
      </Table>
    </div>
  );
}

/* ---------------- RFQ comparison ---------------- */
export function RfqCompare({ rfq, close }) {
  const action = useAction();
  const nav = useNavigate();
  const { can } = useAuth();
  const rows = (rfq.responses || []).filter((r) => r.vendor && r.amount > 0).sort((a, b) => a.amount - b.amount);
  if (!rows.length) return <EmptyState title="No quoted amounts yet" />;
  const fastest = Math.min(...rows.map((r) => r.deliveryDays || Infinity));
  return (
    <Table head={['Vendor', { right: 'Quoted' }, { right: 'Above lowest' }, { right: 'Delivery' }, 'Remarks', '']}>
      {rows.map((r, i) => (
        <tr key={r._id || r.vendor._id}>
          <td className="td font-medium">{r.vendor.name} {i === 0 && <Badge tone="green">Lowest</Badge>} {r.deliveryDays > 0 && r.deliveryDays === fastest && <Badge tone="blue">Fastest</Badge>}</td>
          <td className="td text-right tabular-nums">{money(r.amount)}</td>
          <td className="td text-right tabular-nums">{i ? `+${money(r.amount - rows[0].amount)} (${number(((r.amount - rows[0].amount) / rows[0].amount) * 100)}%)` : '—'}</td>
          <td className="td text-right">{r.deliveryDays ? `${r.deliveryDays} days` : '—'}</td>
          <td className="td !whitespace-normal">{r.remarks || '—'}</td>
          <td className="td">{rfq.status !== 'Closed' && can('rfqs', 'edit') && <Button size="xs" icon={Award} loading={action.isPending} onClick={() => action.mutate({ url: `/rfqs/${rfq._id}/award`, body: { vendor: r.vendor._id }, success: 'Awarded · draft PO created' }, { onSuccess: (po) => { close(); nav(`/purchase/orders/${po._id}`); } })}>Award</Button>}</td>
        </tr>
      ))}
    </Table>
  );
}

/* ---------------- Work order account & final settlement ---------------- */
export function WorkOrderAccount({ wo, close }) {
  const { data: a } = useApi(`/work-orders/${wo._id}/account`);
  const { can, isExternal } = useAuth();
  const action = useAction();
  const confirm = useConfirm();
  if (!a) return <PageLoader />;
  const settle = async () => {
    if (!(await confirm({ title: 'Final settlement?', message: 'Retention is released, advances are set off against the open bills and the work order is completed. This cannot be undone.', confirmText: 'Settle', danger: false }))) return;
    action.mutate({ url: `/work-orders/${wo._id}/settle`, success: 'Work order settled' }, { onSuccess: close });
  };
  return (
    <div className="space-y-5">
      <KeyValue cols={4} items={[
        { label: 'Contract value', value: money(a.contractAmount) }, { label: 'Measured', value: money(a.measured) }, { label: 'Billed', value: money(a.billed) }, { label: 'Paid', value: money(a.paid) },
        { label: 'Open bills', value: money(a.outstanding) }, { label: 'Retention held', value: money(a.retentionHeld) }, { label: 'Advance given', value: money(a.advance) }, { label: 'Net payable', value: <b>{money(a.netPayable)}</b> },
      ]} />
      {a.bills.length ? (
        <Table head={['Bill', 'Date', { right: 'Total' }, { right: 'Paid' }, { right: 'Balance' }, 'Status']}>
          {a.bills.map((b) => <tr key={b._id}><td className="td">{b.code}{b.kind === 'Retention Release' && ' · Retention'}</td><td className="td">{fmtDate(b.billDate)}</td><td className="td text-right">{money(b.total)}</td><td className="td text-right">{money(b.paidAmount)}</td><td className="td text-right">{money(b.balance)}</td><td className="td"><StatusBadge value={b.status} /></td></tr>)}
        </Table>
      ) : <EmptyState title="No bills yet" description="Record and verify measurements, then generate the RA bill." className="py-6" />}
      {a.settledAt ? <p className="text-sm text-emerald-700">Settled on {fmtDate(a.settledAt)}</p>
        : !isExternal && can('workOrders', 'edit') && a.bills.length > 0 && <div className="flex justify-end"><Button icon={CheckCircle2} loading={action.isPending} onClick={settle}>Final settlement</Button></div>}
    </div>
  );
}
