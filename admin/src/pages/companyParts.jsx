import { useRef, useState } from 'react';
import { ImageUp, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { post, uploadFile } from '../api';
import { useAuth } from '../auth';
import { THEME_PRESETS, cn, money, toInputDate } from '../lib';
import { Button, Field, Input, Modal, Select, Textarea } from '../ui';

/** Logo upload + theme colour picker with a live preview of the company's ERP sidebar. */
export function BrandingFields({ value, onChange }) {
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const color = value.themeColor || '#16a34a';

  const pickLogo = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Choose an image file (PNG, JPG, SVG)');
    setUploading(true);
    try {
      onChange({ logo: await uploadFile(file) });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="grid gap-5 sm:grid-cols-[1fr_200px]">
      <div className="space-y-4">
        <Field label="Logo" hint="Square PNG/SVG works best. Shown in the sidebar and on printed documents.">
          <div className="flex items-center gap-3">
            <div className="flex size-16 items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 bg-slate-50">
              {value.logo ? <img src={value.logo} alt="" className="size-full object-contain p-1" /> : <ImageUp className="size-5 text-slate-400" />}
            </div>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickLogo} />
            <Button size="sm" variant="secondary" loading={uploading} onClick={() => fileRef.current?.click()}>{value.logo ? 'Change' : 'Upload'}</Button>
            {value.logo && <Button size="sm" variant="ghost" icon={Trash2} onClick={() => onChange({ logo: '' })}>Remove</Button>}
          </div>
        </Field>
        <Field label="Theme colour">
          <div className="flex flex-wrap items-center gap-2">
            {THEME_PRESETS.map((c) => (
              <button key={c} type="button" title={c} onClick={() => onChange({ themeColor: c })}
                className={cn('size-7 rounded-full ring-offset-2 transition', color.toLowerCase() === c ? 'ring-2 ring-slate-900' : 'hover:scale-110')} style={{ background: c }} />
            ))}
            <label className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-600">
              <input type="color" value={color} onChange={(e) => onChange({ themeColor: e.target.value })} className="size-5 cursor-pointer border-0 bg-transparent p-0" />
              {color}
            </label>
          </div>
        </Field>
      </div>
      <ThemePreview name={value.name} logo={value.logo} color={color} />
    </div>
  );
}

/** Mini mock of the company's ERP sidebar + a button in the chosen colour. */
function ThemePreview({ name, logo, color }) {
  const mix = (p, base) => `color-mix(in oklab, ${color} ${p}%, ${base})`;
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 text-[10px] shadow-sm">
      <div className="p-3" style={{ background: `linear-gradient(to bottom, ${mix(64, 'black')}, ${mix(30, 'black')})` }}>
        <div className="flex items-center gap-2">
          {logo ? <img src={logo} alt="" className="size-7 rounded-md bg-white object-contain p-0.5" /> : <div className="flex size-7 items-center justify-center rounded-md bg-white/20 font-bold text-white">{(name || 'C')[0]}</div>}
          <span className="truncate text-xs font-bold text-white">{name || 'Company name'}</span>
        </div>
        <div className="mt-3 space-y-1">
          <div className="rounded-md bg-white px-2 py-1 font-semibold" style={{ color: mix(64, 'black') }}>Dashboard</div>
          <div className="px-2 py-1 text-white/80">Projects</div>
          <div className="px-2 py-1 text-white/80">Quotations</div>
        </div>
      </div>
      <div className="space-y-2 bg-white p-3">
        <div className="rounded-md px-2 py-1.5 text-center font-semibold text-white" style={{ background: color }}>Primary button</div>
        <div className="rounded-md px-2 py-1 text-center font-medium" style={{ background: mix(14, 'white'), color: mix(64, 'black') }}>Badge</div>
      </div>
    </div>
  );
}

/** Record a subscription or one-time settlement payment for a company. Render only while open. */
export function PaymentModal({ company, plans, onClose, onSaved }) {
  const { meta } = useAuth();
  const initialPlan = company.plan?._id || company.plan || '';
  const [f, setF] = useState(() => {
    const p = plans.find((x) => x._id === initialPlan);
    return { kind: 'Subscription', plan: initialPlan, periods: 1, amount: p?.price || 0, mode: 'UPI', reference: '', paidOn: toInputDate(new Date()), notes: '' };
  });
  const [busy, setBusy] = useState(false);
  const activePlans = plans.filter((p) => p.active || p._id === initialPlan);

  const plan = plans.find((p) => p._id === f.plan);
  const suggest = (next) => {
    const p = plans.find((x) => x._id === next.plan);
    return { ...next, amount: p ? (next.kind === 'One-time' ? p.oneTimePrice : p.price * (Number(next.periods) || 1)) : next.amount };
  };
  const set = (k, recalc) => (e) => setF((cur) => (recalc ? suggest({ ...cur, [k]: e.target.value }) : { ...cur, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post(`/companies/${company._id}/payments`, { ...f, amount: Number(f.amount), periods: Number(f.periods) });
      toast.success(f.kind === 'One-time' ? 'Settlement recorded · lifetime licence active' : 'Payment recorded · subscription extended');
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Record payment" subtitle={company.name}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          {[['Subscription', 'Extends the expiry by the plan cycle'], ['One-time', 'Full settlement · lifetime licence']].map(([k, d]) => (
            <button key={k} type="button" onClick={() => setF((cur) => suggest({ ...cur, kind: k }))}
              className={cn('rounded-lg border p-3 text-left transition', f.kind === k ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/20' : 'border-slate-200 hover:border-slate-300')}>
              <p className="text-sm font-semibold text-slate-900">{k === 'One-time' ? 'One-time settlement' : 'Subscription'}</p>
              <p className="text-xs text-slate-500">{d}</p>
            </button>
          ))}
        </div>
        <Field label={f.kind === 'Subscription' ? 'Plan *' : 'Plan'} className={f.kind === 'Subscription' ? '' : 'sm:col-span-2'}>
          <Select required={f.kind === 'Subscription'} value={f.plan} onChange={set('plan', true)} placeholder="Select plan"
            options={activePlans.map((p) => ({ value: p._id, label: `${p.name} · ${money(p.price)}/${p.billingCycle.toLowerCase()}` }))} />
        </Field>
        {f.kind === 'Subscription' && (
          <Field label="Number of cycles" hint={plan ? `${plan.billingCycle} × ${f.periods || 1} = ${plan.months * (Number(f.periods) || 1)} month(s)` : ''}>
            <Input type="number" min="1" value={f.periods} onChange={set('periods', true)} />
          </Field>
        )}
        <Field label="Amount received (₹) *"><Input type="number" min="0" step="0.01" required value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Paid on"><Input type="date" value={f.paidOn} onChange={set('paidOn')} /></Field>
        <Field label="Mode"><Select value={f.mode} onChange={set('mode')} options={meta.paymentModes || []} /></Field>
        <Field label="Reference / UTR"><Input value={f.reference} onChange={set('reference')} /></Field>
        <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Save payment</Button>
        </div>
      </form>
    </Modal>
  );
}
