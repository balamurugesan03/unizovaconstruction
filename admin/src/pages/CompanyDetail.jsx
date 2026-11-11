import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Building2, CheckCircle2, CreditCard, KeyRound, Palette, Plus, ShieldCheck, Trash2, UserPlus, Users, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { put, post, del } from '../api';
import { useFetch, fmtDate, money, licence, toInputDate, genPassword, daysLeft } from '../lib';
import { Badge, Button, Card, CardHeader, CompanyAvatar, Empty, ErrorBox, Field, Input, Modal, Select, Spinner, Textarea } from '../ui';
import { BrandingFields, PaymentModal } from './companyParts';
import { Credentials } from './Companies';

const EDITABLE = ['name', 'logo', 'themeColor', 'contactName', 'contactEmail', 'contactPhone', 'address', 'gstin', 'notes', 'plan', 'licenseType', 'expiresAt', 'maxUsers'];

export default function CompanyDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: c, loading, error, reload } = useFetch(`/companies/${id}`);
  const { data: plans } = useFetch('/plans');
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState('');
  const [paying, setPaying] = useState(false);
  const [addingUser, setAddingUser] = useState(false);
  const [resetUser, setResetUser] = useState(null);
  const [creds, setCreds] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (c) setF(Object.fromEntries(EDITABLE.map((k) => [k, k === 'plan' ? c.plan?._id || '' : k === 'expiresAt' ? toInputDate(c.expiresAt) : c[k] ?? ''])));
  }, [c]);

  if (loading && !c) return <Spinner />;
  if (error) return <ErrorBox>{error}</ErrorBox>;
  if (!c || !f) return null;

  const l = licence(c);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const run = async (key, fn, msg) => {
    setBusy(key);
    try {
      await fn();
      if (msg) toast.success(msg);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };
  const save = (key, fields, msg) => run(key, () => put(`/companies/${id}`, Object.fromEntries(fields.map((k) => [k, k === 'maxUsers' ? Number(f[k]) || 0 : f[k]]))), msg);
  const toggleStatus = () => run('status', () => put(`/companies/${id}`, { status: c.status === 'Active' ? 'Suspended' : 'Active' }), c.status === 'Active' ? 'Company suspended' : 'Company activated');
  const d = daysLeft(c.expiresAt);

  return (
    <>
      <Link to="/companies" className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-brand-700"><ArrowLeft className="size-4" />Companies</Link>

      <Card className="mb-6 p-5">
        <div className="flex flex-wrap items-center gap-4">
          <CompanyAvatar company={c} className="size-14 text-xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">{c.name}</h1>
              <Badge tone={l.tone}>{l.label}</Badge>
            </div>
            <p className="text-sm text-slate-500"><span className="font-mono">{c.code}</span> · {c.plan?.name || 'No plan'} · since {fmtDate(c.createdAt)}</p>
            {c.blocked && <p className="mt-1 text-xs font-medium text-red-600">{c.blocked}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant={c.status === 'Active' ? 'secondary' : 'primary'} icon={c.status === 'Active' ? Ban : CheckCircle2} loading={busy === 'status'} onClick={toggleStatus}>{c.status === 'Active' ? 'Suspend' : 'Activate'}</Button>
            <Button icon={CreditCard} onClick={() => setPaying(true)}>Record payment</Button>
          </div>
        </div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Branding" subtitle="Name, logo and theme colour of this company's ERP" icon={Palette} />
            <div className="space-y-4 p-5">
              <Field label="Company name"><Input value={f.name} onChange={set('name')} /></Field>
              <BrandingFields value={f} onChange={(patch) => setF((cur) => ({ ...cur, ...patch }))} />
              <div className="flex justify-end"><Button loading={busy === 'brand'} onClick={() => save('brand', ['name', 'logo', 'themeColor'], 'Branding saved')}>Save branding</Button></div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Logins" subtitle={`${c.users.length} user(s)${c.maxUsers ? ` · plan limit ${c.maxUsers} active` : ''}`} icon={Users}
              action={<Button size="sm" variant="soft" icon={UserPlus} onClick={() => setAddingUser(true)}>Add admin</Button>} />
            {c.users.length ? (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="border-b border-slate-100 bg-slate-50/70"><tr><th className="th">Name</th><th className="th">Email</th><th className="th">Role</th><th className="th">Last login</th><th className="th" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {c.users.map((u) => (
                      <tr key={u._id} className={u.active ? '' : 'opacity-50'}>
                        <td className="td font-medium text-slate-900">{u.name}</td>
                        <td className="td font-mono text-xs">{u.email}</td>
                        <td className="td"><Badge tone={u.role === 'Super Admin' ? 'brand' : 'slate'}>{u.role}</Badge></td>
                        <td className="td text-xs text-slate-500">{u.lastLogin ? fmtDate(u.lastLogin) : 'Never'}</td>
                        <td className="td text-right">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" icon={KeyRound} onClick={() => setResetUser(u)}>Reset</Button>
                            <Button size="sm" variant="ghost" loading={busy === `u${u._id}`} onClick={() => run(`u${u._id}`, () => put(`/companies/${id}/users/${u._id}`, { active: !u.active }), u.active ? 'Login disabled' : 'Login enabled')}>{u.active ? 'Disable' : 'Enable'}</Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty>No logins</Empty>}
          </Card>

          <Card>
            <CardHeader title="Payments" subtitle={`Total received ${money(c.payments.reduce((s, p) => s + p.amount, 0))}`} icon={CreditCard}
              action={<Button size="sm" variant="soft" icon={Plus} onClick={() => setPaying(true)}>Record payment</Button>} />
            {c.payments.length ? (
              <ul className="divide-y divide-slate-100">
                {c.payments.map((p) => (
                  <li key={p._id} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {p.kind === 'One-time' ? 'One-time settlement' : `Subscription${p.plan ? ` · ${p.plan.name}` : ''}${p.periods > 1 ? ` × ${p.periods}` : ''}`}
                      </p>
                      <p className="text-xs text-slate-500">{p.code} · {fmtDate(p.paidOn)} · {p.mode}{p.reference ? ` · ${p.reference}` : ''} · {p.kind === 'One-time' ? 'Lifetime' : `valid ${fmtDate(p.validFrom)} → ${fmtDate(p.validTo)}`}</p>
                    </div>
                    <span className="font-semibold text-brand-700">{money(p.amount)}</span>
                  </li>
                ))}
              </ul>
            ) : <Empty>No payments yet</Empty>}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Licence" icon={ShieldCheck} />
            <div className="space-y-4 p-5">
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="text-slate-500">Status</p>
                <p className="font-semibold text-slate-900">
                  {c.licenseType === 'Lifetime' ? 'Lifetime licence (one-time settlement)' : c.expiresAt ? `${c.licenseType} ${d < 0 ? 'expired' : 'valid till'} ${fmtDate(c.expiresAt)}` : c.licenseType}
                </p>
                {c.licenseType !== 'Lifetime' && d !== null && d >= 0 && <p className="text-xs text-slate-500">{d} day(s) left</p>}
              </div>
              <Field label="Plan"><Select value={f.plan} onChange={set('plan')} placeholder="No plan" options={(plans?.items || []).map((p) => ({ value: p._id, label: p.name + (p.active ? '' : ' (inactive)') }))} /></Field>
              <Field label="Licence type"><Select value={f.licenseType} onChange={set('licenseType')} options={['Trial', 'Subscription', 'Lifetime']} /></Field>
              {f.licenseType !== 'Lifetime' && <Field label="Valid till" hint="Manual override; recording a payment sets this automatically"><Input type="date" value={f.expiresAt} onChange={set('expiresAt')} /></Field>}
              <Field label="Max active users" hint="0 = unlimited"><Input type="number" min="0" value={f.maxUsers} onChange={set('maxUsers')} /></Field>
              <div className="flex justify-end"><Button loading={busy === 'lic'} onClick={() => save('lic', ['plan', 'licenseType', 'expiresAt', 'maxUsers'], 'Licence updated')}>Save licence</Button></div>
            </div>
          </Card>

          <Card>
            <CardHeader title="Company details" icon={Building2} />
            <div className="space-y-3 p-5">
              <Field label="Contact person"><Input value={f.contactName} onChange={set('contactName')} /></Field>
              <Field label="Phone"><Input value={f.contactPhone} onChange={set('contactPhone')} /></Field>
              <Field label="Email"><Input type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
              <Field label="GSTIN"><Input value={f.gstin} onChange={set('gstin')} /></Field>
              <Field label="Address"><Textarea rows={2} value={f.address} onChange={set('address')} /></Field>
              <Field label="Internal notes"><Textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
              <div className="flex justify-end"><Button loading={busy === 'det'} onClick={() => save('det', ['contactName', 'contactPhone', 'contactEmail', 'gstin', 'address', 'notes'], 'Details saved')}>Save details</Button></div>
            </div>
          </Card>

          <Card className="border-red-200">
            <div className="p-5">
              <h3 className="text-sm font-semibold text-red-700">Danger zone</h3>
              <p className="mt-1 text-xs text-slate-500">Deletes the company with all its projects, bills, users and files records. Cannot be undone.</p>
              <Button className="mt-3" variant="danger" size="sm" icon={Trash2} onClick={() => setDeleting(true)}>Delete company</Button>
            </div>
          </Card>
        </div>
      </div>

      {paying && <PaymentModal company={c} plans={plans?.items || []} onClose={() => setPaying(false)} onSaved={reload} />}
      {addingUser && <AddUser companyId={id} onClose={() => setAddingUser(false)} onDone={(cr) => { setAddingUser(false); setCreds({ ...cr, company: c }); reload(); }} />}
      {resetUser && <ResetPassword companyId={id} user={resetUser} onClose={() => setResetUser(null)} onDone={(cr) => { setResetUser(null); setCreds({ ...cr, company: c }); }} />}
      {creds && <Credentials data={creds} onClose={() => setCreds(null)} />}
      {deleting && <DeleteCompany company={c} onClose={() => setDeleting(false)} onDeleted={() => navigate('/companies')} />}
    </>
  );
}

function AddUser({ companyId, onClose, onDone }) {
  const [f, setF] = useState(() => ({ name: '', email: '', phone: '', role: 'Super Admin', password: genPassword() }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post(`/companies/${companyId}/users`, f);
      toast.success('Login created');
      onDone({ email: f.email.trim().toLowerCase(), password: f.password });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Add admin login">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name *"><Input required value={f.name} onChange={set('name')} /></Field>
        <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Login email *" className="sm:col-span-2"><Input type="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="Role"><Select value={f.role} onChange={set('role')} options={['Super Admin', 'Admin']} /></Field>
        <Field label="Password *"><PasswordInput value={f.password} onChange={(password) => setF({ ...f, password })} /></Field>
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Create login</Button>
        </div>
      </form>
    </Modal>
  );
}

function ResetPassword({ companyId, user, onClose, onDone }) {
  const [password, setPassword] = useState(genPassword);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await put(`/companies/${companyId}/users/${user._id}`, { password });
      toast.success('Password reset');
      onDone({ email: user.email, password });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Reset password" subtitle={`${user.name} · ${user.email}`}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password"><PasswordInput value={password} onChange={setPassword} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Reset password</Button>
        </div>
      </form>
    </Modal>
  );
}

const PasswordInput = ({ value, onChange }) => (
  <div className="flex gap-2">
    <Input required minLength={6} value={value} onChange={(e) => onChange(e.target.value)} className="font-mono" />
    <Button variant="secondary" title="Generate" onClick={() => onChange(genPassword())}><Wand2 className="size-4" /></Button>
  </div>
);

function DeleteCompany({ company, onClose, onDeleted }) {
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await del(`/companies/${company._id}`, { confirm });
      toast.success('Company deleted');
      onDeleted();
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Delete ${company.name}?`} subtitle="All data of this company is permanently erased.">
      <form onSubmit={submit} className="space-y-4">
        <Field label={`Type ${company.code} to confirm`}><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} className="font-mono" /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="danger" loading={busy} disabled={confirm !== company.code}>Delete permanently</Button>
        </div>
      </form>
    </Modal>
  );
}
