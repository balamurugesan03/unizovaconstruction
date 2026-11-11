import { useState } from 'react';
import { ArrowRight, Lock, Mail, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth';
import { Button, ErrorBox, Field } from '../ui';

export default function Login() {
  const { login } = useAuth();
  const [form, setForm] = useState({ email: '', password: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(form.email, form.password);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-950 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(255,255,255,.16),transparent_50%)]" />
        <div className="absolute inset-0 opacity-[.05] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:48px_48px]" />
        <div className="relative flex h-full flex-col items-center justify-center p-12 text-center text-white">
          <div className="rounded-3xl bg-white px-10 py-7 shadow-2xl shadow-black/30 ring-4 ring-white/20">
            <img src={`${import.meta.env.BASE_URL}unizova-logo.png`} alt="Unizova Technologies" className="h-24 w-auto" />
          </div>
          <p className="mt-2 text-xs font-semibold tracking-[0.35em] text-brand-200 uppercase">Platform · Super Admin</p>
          <p className="mt-8 max-w-md text-brand-100/80">Create client companies and their logins, manage plans, subscriptions and one-time settlements, and set each company's name, logo and theme.</p>
        </div>
      </div>

      <div className="flex items-center justify-center bg-white p-6 sm:p-12">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div className="mb-8 flex justify-center lg:hidden">
            <img src={`${import.meta.env.BASE_URL}unizova-logo.png`} alt="Unizova Technologies" className="h-14 w-auto" />
          </div>
          <div className="mb-6">
            <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700"><ShieldCheck className="size-3.5" />Super Admin</div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">Unizova platform administration</p>
          </div>
          <Field label="Email">
            <div className="relative">
              <Mail className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" type="email" required autoFocus autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
          </Field>
          <Field label="Password">
            <div className="relative">
              <Lock className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
              <input className="input pl-9" type="password" required autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
          </Field>
          <ErrorBox>{error}</ErrorBox>
          <Button type="submit" loading={loading} className="w-full">Sign in <ArrowRight className="size-4" /></Button>
        </form>
      </div>
    </div>
  );
}
