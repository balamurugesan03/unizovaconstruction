import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { put } from '../api';
import { useAuth } from '../auth';
import { Button, Card, CardHeader, Field, Input, PageHeader } from '../ui';

export default function Account() {
  const { admin } = useAuth();
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (f.newPassword !== f.confirm) return toast.error('New passwords do not match');
    setBusy(true);
    try {
      await put('/auth/password', f);
      toast.success('Password updated');
      setF({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="My account" description={`${admin.name} · ${admin.email}`} />
      <Card className="max-w-lg">
        <CardHeader title="Change password" icon={KeyRound} />
        <form onSubmit={submit} className="space-y-4 p-5">
          <Field label="Current password"><Input type="password" required value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} /></Field>
          <Field label="New password"><Input type="password" required minLength={6} value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} /></Field>
          <Field label="Confirm new password"><Input type="password" required value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
          <div className="flex justify-end"><Button type="submit" loading={busy}>Update password</Button></div>
        </form>
      </Card>
    </>
  );
}
