import { Link } from 'react-router-dom';
import { AlertTriangle, Ban, Building2, CheckCircle2, Crown, IndianRupee, Plus, Wallet } from 'lucide-react';
import { useFetch, money, fmtDate, daysLeft } from '../lib';
import { Badge, Button, Card, CardHeader, Empty, PageHeader, Spinner, Stat } from '../ui';

export default function Dashboard() {
  const { data: s, loading } = useFetch('/stats');
  if (loading && !s) return <Spinner />;
  if (!s) return null;
  return (
    <>
      <PageHeader title="Dashboard" description="All client companies on the Unizova platform"
        actions={<Link to="/companies?new=1"><Button icon={Plus}>New company</Button></Link>} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Companies" value={s.companies} icon={Building2} sub={`${s.trial} on trial · ${s.lifetime} lifetime`} />
        <Stat label="Active" value={s.active} icon={CheckCircle2} />
        <Stat label="Expired" value={s.expired} icon={AlertTriangle} tone="amber" />
        <Stat label="Suspended" value={s.suspended} icon={Ban} tone="red" />
        <Stat label="Total revenue" value={money(s.revenue)} icon={IndianRupee} />
        <Stat label="This month" value={money(s.monthRevenue)} icon={Wallet} />
        <Stat label="Lifetime licences" value={s.lifetime} icon={Crown} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Expiring within 15 days" subtitle="Renew before access stops" icon={AlertTriangle} />
          {s.expiring.length ? (
            <ul className="divide-y divide-slate-100">
              {s.expiring.map((t) => {
                const d = daysLeft(t.expiresAt);
                return (
                  <li key={t._id}>
                    <Link to={`/companies/${t._id}`} className="flex items-center justify-between px-5 py-3 hover:bg-slate-50">
                      <div>
                        <p className="text-sm font-medium text-slate-900">{t.name}</p>
                        <p className="text-xs text-slate-500">{t.code} · {t.licenseType} · {fmtDate(t.expiresAt)}</p>
                      </div>
                      <Badge tone={d < 0 ? 'red' : 'amber'}>{d < 0 ? `Expired ${-d}d ago` : `${d}d left`}</Badge>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : <Empty>Nothing expiring soon</Empty>}
        </Card>

        <Card>
          <CardHeader title="Recent payments" icon={Wallet} action={<Link to="/payments" className="text-xs font-medium text-brand-700 hover:underline">View all</Link>} />
          {s.recentPayments.length ? (
            <ul className="divide-y divide-slate-100">
              {s.recentPayments.map((p) => (
                <li key={p._id} className="flex items-center justify-between px-5 py-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{p.tenant?.name || 'Deleted company'}</p>
                    <p className="text-xs text-slate-500">{p.code} · {p.kind}{p.plan ? ` · ${p.plan.name}` : ''} · {fmtDate(p.paidOn)}</p>
                  </div>
                  <span className="text-sm font-semibold text-brand-700">{money(p.amount)}</span>
                </li>
              ))}
            </ul>
          ) : <Empty>No payments yet</Empty>}
        </Card>
      </div>
    </>
  );
}
