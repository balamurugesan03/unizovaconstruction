import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { del } from '../api';
import { useFetch, money, fmtDate } from '../lib';
import { Badge, Card, Empty, PageHeader, Select, Spinner } from '../ui';

export default function Payments() {
  const [kind, setKind] = useState('');
  const { data, loading, reload } = useFetch(`/payments${kind ? `?kind=${encodeURIComponent(kind)}` : ''}`);

  const remove = async (p) => {
    if (!window.confirm(`Delete payment ${p.code}? The company's expiry date is NOT changed automatically.`)) return;
    try {
      const r = await del(`/payments/${p._id}`);
      toast.success(r.message);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <>
      <PageHeader title="Payments" description="Subscription and one-time settlement payments received from companies"
        actions={<Select value={kind} onChange={(e) => setKind(e.target.value)} placeholder="All types" options={['Subscription', 'One-time']} className="w-40" />} />
      <Card className="overflow-hidden">
        {loading && !data ? <Spinner /> : !data?.items.length ? <Empty>No payments recorded</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr><th className="th">Receipt</th><th className="th">Company</th><th className="th">Type</th><th className="th">Plan</th><th className="th">Valid</th><th className="th">Mode / Ref</th><th className="th">Paid on</th><th className="th text-right">Amount</th><th className="th" /></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => (
                  <tr key={p._id} className="hover:bg-slate-50/60">
                    <td className="td font-mono text-xs">{p.code}</td>
                    <td className="td">{p.tenant ? <Link to={`/companies/${p.tenant._id}`} className="font-medium text-brand-700 hover:underline">{p.tenant.name}</Link> : '—'}</td>
                    <td className="td"><Badge tone={p.kind === 'One-time' ? 'brand' : 'blue'}>{p.kind}</Badge></td>
                    <td className="td">{p.plan?.name || '—'}{p.kind === 'Subscription' && p.periods > 1 ? ` × ${p.periods}` : ''}</td>
                    <td className="td text-xs text-slate-500">{p.kind === 'One-time' ? 'Lifetime' : `${fmtDate(p.validFrom)} → ${fmtDate(p.validTo)}`}</td>
                    <td className="td text-xs">{p.mode}{p.reference ? ` · ${p.reference}` : ''}</td>
                    <td className="td">{fmtDate(p.paidOn)}</td>
                    <td className="td text-right font-semibold">{money(p.amount)}</td>
                    <td className="td text-right"><button type="button" onClick={() => remove(p)} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50/70">
                <tr><td className="td font-semibold" colSpan={7}>Total</td><td className="td text-right font-bold text-brand-800">{money(data.total)}</td><td /></tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
