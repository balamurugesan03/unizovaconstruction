import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, KeyRound, Plus, Search, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { post } from '../api';
import { useFetch, fmtDate, licence, genPassword } from '../lib';
import { Badge, Button, Card, CompanyAvatar, Empty, Field, Input, Modal, PageHeader, Select, Spinner } from '../ui';
import { BrandingFields } from './companyParts';

export default function Companies() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const { data, loading, reload } = useFetch(`/companies?search=${encodeURIComponent(q)}&status=${status}`);
  const [creating, setCreating] = useState(params.get('new') === '1');
  const [created, setCreated] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const closeCreate = () => {
    setCreating(false);
    if (params.get('new')) setParams({});
  };

  return (
    <>
      <PageHeader title="Companies" description="Client companies using Unizova ERP, their licence and logins"
        actions={<Button icon={Plus} onClick={() => setCreating(true)}>New company</Button>} />

      <Card className="overflow-hidden">
        <div className="flex flex-wrap gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-60 flex-1">
            <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Search name, code, contact…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)} placeholder="All statuses" options={['Active', 'Suspended']} />
        </div>
        {loading && !data ? <Spinner /> : !data?.items.length ? <Empty>No companies found</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-slate-200 bg-slate-50/70">
                <tr><th className="th">Company</th><th className="th">Contact</th><th className="th">Plan</th><th className="th">Licence</th><th className="th">Expires</th><th className="th">Users</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((t) => {
                  const l = licence(t);
                  return (
                    <tr key={t._id} className="hover:bg-slate-50/60">
                      <td className="td">
                        <Link to={`/companies/${t._id}`} className="flex items-center gap-3">
                          <CompanyAvatar company={t} />
                          <div>
                            <p className="font-medium text-slate-900 hover:text-brand-700">{t.name}</p>
                            <p className="font-mono text-xs text-slate-400">{t.code}</p>
                          </div>
                        </Link>
                      </td>
                      <td className="td text-xs"><p className="text-slate-700">{t.contactName || '—'}</p><p className="text-slate-400">{t.contactPhone || t.contactEmail}</p></td>
                      <td className="td">{t.plan?.name || '—'}</td>
                      <td className="td"><Badge tone={l.tone}>{l.label}</Badge></td>
                      <td className="td">{t.licenseType === 'Lifetime' ? 'Never' : fmtDate(t.expiresAt)}</td>
                      <td className="td">{t.users}{t.maxUsers ? ` / ${t.maxUsers}` : ''}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {creating && <CreateCompany onClose={closeCreate} onCreated={(c) => { closeCreate(); setCreated(c); reload(); }} />}
      {created && <Credentials data={created} onClose={() => setCreated(null)} />}
    </>
  );
}

const BLANK = {
  name: '', contactName: '', contactEmail: '', contactPhone: '', address: '', gstin: '',
  logo: '', themeColor: '#16a34a', plan: '', licenseType: 'Trial', trialDays: 14, expiresAt: '',
  admin: { name: '', email: '', phone: '', password: '' },
};

function CreateCompany({ onClose, onCreated }) {
  const { data: plans } = useFetch('/plans');
  const [f, setF] = useState(() => ({ ...BLANK, admin: { ...BLANK.admin, password: genPassword() } }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setAdmin = (k) => (e) => setF({ ...f, admin: { ...f.admin, [k]: e.target.value } });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...f, trialDays: Number(f.trialDays) || 14 };
      if (f.licenseType !== 'Subscription' || !f.expiresAt) delete body.expiresAt;
      const company = await post('/companies', body);
      toast.success(`${company.name} created`);
      onCreated({ company, email: f.admin.email.trim().toLowerCase(), password: f.admin.password });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open wide onClose={onClose} title="New company" subtitle="Creates the company workspace and its first admin login">
      <form onSubmit={submit} className="space-y-6">
        <Section title="Company">
          <Field label="Company name *" className="sm:col-span-2"><Input required autoFocus value={f.name} onChange={set('name')} /></Field>
          <Field label="Contact person"><Input value={f.contactName} onChange={set('contactName')} /></Field>
          <Field label="Contact phone"><Input value={f.contactPhone} onChange={set('contactPhone')} /></Field>
          <Field label="Contact email"><Input type="email" value={f.contactEmail} onChange={set('contactEmail')} /></Field>
          <Field label="GSTIN"><Input value={f.gstin} onChange={set('gstin')} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
        </Section>

        <Section title="Branding" single>
          <BrandingFields value={f} onChange={(patch) => setF((cur) => ({ ...cur, ...patch }))} />
        </Section>

        <Section title="Plan & licence">
          <Field label="Plan"><Select value={f.plan} onChange={set('plan')} placeholder="No plan yet" options={(plans?.items || []).filter((p) => p.active).map((p) => ({ value: p._id, label: p.name }))} /></Field>
          <Field label="Licence"><Select value={f.licenseType} onChange={set('licenseType')} options={['Trial', 'Subscription', 'Lifetime']} /></Field>
          {f.licenseType === 'Trial' && <Field label="Trial days"><Input type="number" min="1" value={f.trialDays} onChange={set('trialDays')} /></Field>}
          {f.licenseType === 'Subscription' && <Field label="Valid till" hint="Or record a payment later to set it"><Input type="date" value={f.expiresAt} onChange={set('expiresAt')} /></Field>}
          {f.licenseType === 'Lifetime' && <p className="self-end pb-2 text-xs text-slate-500">No expiry. Record the one-time settlement payment from the company page.</p>}
        </Section>

        <Section title="Admin login" note="This person logs in to the company ERP with full access (role: Super Admin) and can create the company's other users.">
          <Field label="Name *"><Input required value={f.admin.name} onChange={setAdmin('name')} /></Field>
          <Field label="Phone"><Input value={f.admin.phone} onChange={setAdmin('phone')} /></Field>
          <Field label="Login email *"><Input type="email" required value={f.admin.email} onChange={setAdmin('email')} /></Field>
          <Field label="Password *">
            <div className="flex gap-2">
              <Input required minLength={6} value={f.admin.password} onChange={setAdmin('password')} className="font-mono" />
              <Button variant="secondary" title="Generate" onClick={() => setF({ ...f, admin: { ...f.admin, password: genPassword() } })}><Wand2 className="size-4" /></Button>
            </div>
          </Field>
        </Section>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={busy}>Create company</Button>
        </div>
      </form>
    </Modal>
  );
}

const Section = ({ title, note, single, children }) => (
  <div>
    <h3 className="text-xs font-bold tracking-wider text-brand-800 uppercase">{title}</h3>
    {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
    <div className={single ? 'mt-3' : 'mt-3 grid gap-4 sm:grid-cols-2'}>{children}</div>
  </div>
);

/** Shown once after creating a company: login details to hand over to the client. */
export function Credentials({ data, onClose }) {
  const navigate = useNavigate();
  const loginUrl = `${window.location.origin}${import.meta.env.BASE_URL.replace(/admin\/$/, '')}`;
  const text = `Unizova ERP login for ${data.company?.name || ''}\nURL: ${loginUrl}\nEmail: ${data.email}\nPassword: ${data.password}`;
  const copy = async () => {
    await navigator.clipboard.writeText(text);
    toast.success('Login details copied');
  };
  return (
    <Modal open onClose={onClose} title="Login details" subtitle="Share these with the client. The password is not shown again."
      footer={<>
        {data.company && <Button variant="secondary" onClick={() => { onClose(); navigate(`/companies/${data.company._id}`); }}>Open company</Button>}
        <Button icon={Copy} onClick={copy}>Copy</Button>
      </>}>
      <div className="space-y-2 rounded-lg border border-brand-200 bg-brand-50 p-4 text-sm">
        <p className="flex items-center gap-2 font-semibold text-brand-900"><KeyRound className="size-4" />{data.company?.name}</p>
        <p><span className="inline-block w-20 text-slate-500">URL</span><span className="font-mono">{loginUrl}</span></p>
        <p><span className="inline-block w-20 text-slate-500">Email</span><span className="font-mono">{data.email}</span></p>
        <p><span className="inline-block w-20 text-slate-500">Password</span><span className="font-mono">{data.password}</span></p>
      </div>
    </Modal>
  );
}
