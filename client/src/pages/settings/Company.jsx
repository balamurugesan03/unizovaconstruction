import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Hash, ListPlus, Building2, X } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { put, errMsg } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { BUILT_IN, MASTERS } from '../../lib/constants';
import { Badge, Button, Card, CardHeader, Field, Input, PageLoader, Select, Textarea } from '../../components/ui';

const SERIES = {
  Sales: { LD: 'Lead', CL: 'Client', SV: 'Site visit', BOQ: 'BOQ', QT: 'Quotation' },
  Projects: { PRJ: 'Project', SITE: 'Site', TSK: 'Task', DPR: 'Daily report', MB: 'Measurement', WO: 'Work order' },
  Purchase: { MR: 'Material request', RFQ: 'RFQ', PO: 'Purchase order', STK: 'Stock movement', MAT: 'Material', VEN: 'Vendor' },
  Finance: { INV: 'Invoice', PI: 'Proforma invoice', PB: 'Purchase bill', CB: 'Contractor bill', RCPT: 'Receipt', PAY: 'Payment', EXP: 'Expense', CN: 'Credit note', DN: 'Debit note', JV: 'Journal', CV: 'Contra' },
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((label, i) => ({ value: i + 1, label }));

function useSave() {
  const { refetch } = useApi('/settings');
  const { reload } = useAuth();
  const [busy, setBusy] = useState(false);
  const save = async (body, message) => {
    setBusy(true);
    try {
      await put('/settings', body);
      await refetch();
      reload(); // lists, taxes and currency are used by every form
      toast.success(message);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return [busy, save];
}

export function CompanyForm() {
  const { data } = useApi('/settings');
  const [v, setV] = useState(null);
  const [busy, save] = useSave();
  useEffect(() => { if (data) setV((s) => s || data); }, [data]);
  if (!v) return <PageLoader />;
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  const { numberSeries, masters, ...details } = v;
  return (
    <Card>
      <CardHeader title="Company details" subtitle="Printed on quotations, purchase orders, invoices and reports" icon={Building2} />
      <form className="grid gap-4 p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(details, 'Company details saved'); }}>
        <Field label="Company name"><Input {...bind('companyName')} /></Field><Field label="Tagline"><Input {...bind('tagline')} /></Field>
        <Field label="Phone"><Input {...bind('phone')} /></Field><Field label="Email"><Input {...bind('email')} /></Field>
        <Field label="Website"><Input {...bind('website')} /></Field><Field label="Registration no."><Input {...bind('registrationNo')} /></Field>
        <Field label="GSTIN"><Input {...bind('gstin')} /></Field><Field label="PAN"><Input {...bind('pan')} /></Field>
        <Field label="Address" className="sm:col-span-2"><Textarea {...bind('address')} rows={2} /></Field>
        <Field label="State"><Input {...bind('state')} /></Field><Field label="Bank details"><Input {...bind('bankDetails')} /></Field>
        <Field label="Financial year starts in"><Select {...bind('fyStartMonth')} options={MONTHS} /></Field>
        <Field label="Currency"><Select {...bind('currency')} options={['INR', 'USD', 'EUR', 'GBP', 'AED', 'SAR', 'QAR', 'SGD', 'MYR', 'LKR']} /></Field>
        <Field label="Usual GST %"><Input type="number" min={0} max={100} step="any" {...bind('defaultGst')} /></Field><Field label="Usual TDS %"><Input type="number" min={0} max={100} step="any" {...bind('defaultTds')} /></Field>
        <p className="text-xs text-slate-500 sm:col-span-2">The company logo is set by your software provider.</p>
        <div className="flex justify-end sm:col-span-2"><Button type="submit" loading={busy}>Save company</Button></div>
      </form>
    </Card>
  );
}

export function Masters() {
  const { data } = useApi('/settings');
  const [m, setM] = useState(null);
  const [draft, setDraft] = useState({});
  const [busy, save] = useSave();
  useEffect(() => { if (data) setM((s) => s || data.masters || {}); }, [data]);
  if (!m) return <PageLoader />;
  const add = (k) => {
    const v = (draft[k] || '').trim();
    if (!v) return;
    if ([...BUILT_IN[k], ...(m[k] || [])].some((x) => x.toLowerCase() === v.toLowerCase())) return toast.error(`"${v}" is already in the list`);
    setM({ ...m, [k]: [...(m[k] || []), v] });
    setDraft({ ...draft, [k]: '' });
  };
  return (
    <Card>
      <CardHeader title="Units, categories and other lists" subtitle="Add your own values. They appear in every form." icon={ListPlus} />
      <div className="grid gap-6 p-5 md:grid-cols-2">
        {Object.entries(MASTERS).filter(([k]) => k !== 'departments').map(([k, [label]]) => (
          <div key={k}>
            <p className="label">{label}</p>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {BUILT_IN[k].map((x) => <Badge key={x}>{x}</Badge>)}
              {(m[k] || []).map((x) => <Badge key={x} tone="green">{x}<button type="button" aria-label={`Remove ${x}`} onClick={() => setM({ ...m, [k]: m[k].filter((y) => y !== x) })}><X className="size-3" /></button></Badge>)}
            </div>
            <div className="flex gap-2"><Input placeholder="Add new…" value={draft[k] || ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(k); } }} /><Button type="button" variant="secondary" onClick={() => add(k)}>Add</Button></div>
          </div>
        ))}
      </div>
      <div className="flex justify-end border-t border-slate-100 p-4 dark:border-slate-800"><Button loading={busy} onClick={() => save({ masters: m }, 'Lists saved')}>Save lists</Button></div>
    </Card>
  );
}

export function NumberSeries() {
  const { data } = useApi('/settings');
  const [s, setS] = useState(null);
  const [busy, save] = useSave();
  useEffect(() => { if (data) setS((x) => x || data.numberSeries || {}); }, [data]);
  if (!s) return <PageLoader />;
  const of = (c) => ({ prefix: c, digits: 4, fy: false, ...s[c] });
  const set = (c, patch) => setS({ ...s, [c]: { ...of(c), ...patch } });
  const start = data?.fyStartMonth || 4;
  const y = new Date().getFullYear() - (new Date().getMonth() + 1 < start ? 1 : 0);
  const year = start === 1 ? String(y) : `${String(y).slice(2)}-${String(y + 1).slice(2)}`;
  return (
    <Card>
      <CardHeader title="Document numbers" subtitle="New documents use these numbers. Existing documents keep theirs." icon={Hash} />
      <div className="grid gap-6 p-5 lg:grid-cols-2">
        {Object.entries(SERIES).map(([group, list]) => (
          <div key={group} className="space-y-2">
            <p className="label">{group}</p>
            {Object.entries(list).map(([c, label]) => {
              const v = of(c);
              return (
                <div key={c} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-32">{label}</span>
                  <Input className="w-24" aria-label={`${label} prefix`} value={v.prefix} onChange={(e) => set(c, { prefix: e.target.value })} />
                  <Input type="number" className="w-16" min={3} max={8} aria-label={`${label} digits`} value={v.digits} onChange={(e) => set(c, { digits: Number(e.target.value) })} />
                  <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" className="size-4 accent-brand-600" checked={!!v.fy} onChange={(e) => set(c, { fy: e.target.checked })} />Restart yearly</label>
                  <code className="text-xs text-slate-500">{v.prefix}-{v.fy ? `${year}-` : ''}{'1'.padStart(Math.max(3, v.digits || 4), '0')}</code>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex justify-end border-t border-slate-100 p-4 dark:border-slate-800"><Button loading={busy} onClick={() => save({ numberSeries: s }, 'Number series saved')}>Save numbers</Button></div>
    </Card>
  );
}
