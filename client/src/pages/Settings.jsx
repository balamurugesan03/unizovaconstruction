import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Building2, DatabaseBackup, GitPullRequestArrow, Hash, KeyRound, ListPlus, PlugZap, Shield, ShieldCheck, UserCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { put, errMsg } from '../lib/api';
import { Button, Card, CardHeader, Field, Input, PageHeader, Avatar, Badge, Tabs } from '../components/ui';
import { NAV } from '../config/nav';
import { CompanyForm, Masters, NumberSeries } from './settings/Company';
import { ApprovalRules, RolesMatrix } from './settings/Access';
import { Backup, Import, Integrations } from './settings/Data';

function useForm(initial) {
  const [v, setV] = useState(initial);
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV((s) => ({ ...s, [k]: e.target.value })) });
  return [v, setV, bind];
}

function MyAccount() {
  const { user, setUser, can } = useAuth();
  const [profile, , bindP] = useForm({ name: user.name, phone: user.phone, designation: user.designation });
  const [pw, setPw, bindPw] = useForm({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState('');

  const run = async (k, fn, msg) => {
    setBusy(k);
    try {
      await fn();
      toast.success(msg);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  };

  const modules = NAV.flatMap((g) => g.items).filter((i) => i.module && can(i.module, 'menu'));

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Profile" icon={UserCircle} />
          <form className="space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); run('p', async () => setUser((await put('/auth/me', profile)).user), 'Profile updated'); }}>
            <div className="flex items-center gap-3">
              <Avatar name={user.name} className="size-12 text-base" />
              <div><p className="font-semibold">{user.email}</p><Badge tone="brand">{user.role}</Badge></div>
            </div>
            <Field label="Full name"><Input {...bindP('name')} required /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone"><Input {...bindP('phone')} /></Field>
              <Field label="Designation"><Input {...bindP('designation')} /></Field>
            </div>
            <div className="flex justify-end"><Button type="submit" loading={busy === 'p'}>Save profile</Button></div>
          </form>
        </Card>

        <Card>
          <CardHeader title="Change password" icon={KeyRound} />
          <form className="space-y-4 p-5" onSubmit={(e) => {
            e.preventDefault();
            if (pw.newPassword !== pw.confirm) return toast.error('Passwords do not match');
            run('pw', async () => { await put('/auth/password', pw); setPw({ currentPassword: '', newPassword: '', confirm: '' }); }, 'Password changed');
          }}>
            <Field label="Current password"><Input type="password" {...bindPw('currentPassword')} required /></Field>
            <Field label="New password" hint="Minimum 6 characters"><Input type="password" {...bindPw('newPassword')} required minLength={6} /></Field>
            <Field label="Confirm new password"><Input type="password" {...bindPw('confirm')} required /></Field>
            <div className="flex justify-end"><Button type="submit" loading={busy === 'pw'}>Update password</Button></div>
          </form>
        </Card>
      </div>
      <Card>
        <CardHeader title="Your access" subtitle={`Modules available to the ${user.role} role`} icon={Shield} />
        <div className="flex flex-wrap gap-2 p-5">
          {modules.map((m) => (
            <Badge key={m.to} tone={can(m.module, 'edit') ? 'green' : 'slate'}><m.icon className="size-3" />{m.label}{can(m.module, 'edit') ? ' · edit' : ' · view'}</Badge>
          ))}
        </div>
      </Card>
    </div>
  );
}

export default function Settings() {
  const { isAdmin, isSuperAdmin, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tabs = [
    { value: 'account', label: 'My account', icon: UserCircle, el: <MyAccount /> },
    isAdmin && { value: 'company', label: 'Company', icon: Building2, el: <CompanyForm /> },
    isAdmin && { value: 'lists', label: 'Lists', icon: ListPlus, el: <Masters /> },
    isAdmin && { value: 'numbers', label: 'Document numbers', icon: Hash, el: <NumberSeries /> },
    isAdmin && { value: 'approvals', label: 'Approval steps', icon: GitPullRequestArrow, el: <ApprovalRules /> },
    isSuperAdmin && { value: 'roles', label: 'Roles & permissions', icon: ShieldCheck, el: <RolesMatrix /> },
    isAdmin && { value: 'integrations', label: 'E-mail & WhatsApp', icon: PlugZap, el: <Integrations /> },
    (isSuperAdmin || can('dataTools')) && { value: 'data', label: 'Import & backup', icon: DatabaseBackup, el: <div className="space-y-6">{can('dataTools') && <Import />}{isSuperAdmin && <Backup />}</div> },
  ].filter(Boolean);
  const tab = tabs.find((t) => t.value === params.get('tab')) || tabs[0];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Settings" description="Your profile and the set-up of the company." />
      {tabs.length > 1 && <Tabs className="mb-6" tabs={tabs} value={tab.value} onChange={(v) => setParams({ tab: v }, { replace: true })} />}
      {tab.el}
    </div>
  );
}
