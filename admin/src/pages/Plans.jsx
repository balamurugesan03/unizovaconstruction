import { useState } from 'react';
import { Check, Package, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { post, put, del } from '../api';
import { useAuth } from '../auth';
import { useFetch, money } from '../lib';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Textarea } from '../ui';

const BLANK = { name: '', description: '', billingCycle: 'Monthly', price: 0, oneTimePrice: 0, maxUsers: 0, features: '', active: true };

export default function Plans() {
  const { meta } = useAuth();
  const { data, loading, reload } = useFetch('/plans');
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);

  const open = (p) => setEdit(p ? { ...p, features: (p.features || []).join('\n') } : { ...BLANK });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...edit, price: Number(edit.price) || 0, oneTimePrice: Number(edit.oneTimePrice) || 0, maxUsers: Number(edit.maxUsers) || 0, features: edit.features.split('\n').map((s) => s.trim()).filter(Boolean) };
      if (edit._id) await put(`/plans/${edit._id}`, body);
      else await post('/plans', body);
      toast.success('Plan saved');
      setEdit(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (p) => {
    if (!window.confirm(`Delete plan "${p.name}"?`)) return;
    try {
      await del(`/plans/${p._id}`);
      toast.success('Plan deleted');
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };
  const set = (k) => (e) => setEdit({ ...edit, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  return (
    <>
      <PageHeader title="Plans" description="Subscription prices per billing cycle, one-time (lifetime) settlement price and user limits"
        actions={<Button icon={Plus} onClick={() => open()}>New plan</Button>} />
      {loading && !data ? <Spinner /> : !data?.items.length ? (
        <Card><Empty>No plans yet. Create one to start selling subscriptions.</Empty></Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {data.items.map((p) => (
            <Card key={p._id} className="flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700"><Package className="size-4" /></div>
                  <div>
                    <h3 className="font-semibold text-slate-900">{p.name}</h3>
                    <p className="text-xs text-slate-500">{p.companies} {p.companies === 1 ? 'company' : 'companies'}</p>
                  </div>
                </div>
                {!p.active && <Badge tone="slate">Inactive</Badge>}
              </div>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-2xl font-bold text-slate-900">{money(p.price)}</span>
                <span className="text-sm text-slate-500">/ {p.billingCycle.toLowerCase()}</span>
              </div>
              <p className="text-sm text-slate-600">One-time settlement: <b>{money(p.oneTimePrice)}</b></p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600"><Users className="size-3.5" />{p.maxUsers ? `Up to ${p.maxUsers} users` : 'Unlimited users'}</p>
              {p.description && <p className="mt-2 text-sm text-slate-500">{p.description}</p>}
              {!!p.features?.length && (
                <ul className="mt-3 space-y-1">
                  {p.features.map((f) => <li key={f} className="flex items-start gap-1.5 text-sm text-slate-600"><Check className="mt-0.5 size-3.5 shrink-0 text-brand-600" />{f}</li>)}
                </ul>
              )}
              <div className="mt-auto flex justify-end gap-2 pt-4">
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => remove(p)}>Delete</Button>
                <Button size="sm" variant="soft" icon={Pencil} onClick={() => open(p)}>Edit</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?._id ? 'Edit plan' : 'New plan'}>
        {edit && (
          <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
            <Field label="Plan name *" className="sm:col-span-2"><Input required value={edit.name} onChange={set('name')} placeholder="e.g. Standard" /></Field>
            <Field label="Billing cycle"><Select value={edit.billingCycle} onChange={set('billingCycle')} options={meta.billingCycles || []} /></Field>
            <Field label="Price per cycle (₹)"><Input type="number" min="0" value={edit.price} onChange={set('price')} /></Field>
            <Field label="One-time settlement price (₹)" hint="Lifetime licence, no expiry"><Input type="number" min="0" value={edit.oneTimePrice} onChange={set('oneTimePrice')} /></Field>
            <Field label="Max active users" hint="0 = unlimited"><Input type="number" min="0" value={edit.maxUsers} onChange={set('maxUsers')} /></Field>
            <Field label="Description" className="sm:col-span-2"><Input value={edit.description || ''} onChange={set('description')} /></Field>
            <Field label="Features (one per line)" className="sm:col-span-2"><Textarea rows={4} value={edit.features} onChange={set('features')} /></Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={edit.active} onChange={set('active')} className="accent-brand-600" />Active (available for new sales)</label>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button variant="secondary" onClick={() => setEdit(null)}>Cancel</Button>
              <Button type="submit" loading={busy}>Save plan</Button>
            </div>
          </form>
        )}
      </Modal>
    </>
  );
}
