import { Link } from 'react-router-dom';
import { CheckCheck, CheckCircle2, XCircle } from 'lucide-react';
import { useApi, useAction } from '../lib/hooks';
import { useDialog } from '../components/data/Dialogs';
import { rejectForm } from '../config/resources';
import { Badge, Button, Card, EmptyState, PageHeader, PageLoader } from '../components/ui';
import { ago, money } from '../lib/format';

/** Everything that waits for the logged-in user, from every module. */
export default function Approvals() {
  const { data, isLoading } = useApi('/approvals');
  const action = useAction();
  const dialog = useDialog();
  if (isLoading) return <PageLoader />;
  const items = data?.items || [];
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Approvals" description={items.length ? `${items.length} waiting for you` : 'Purchase orders, requests, expenses, reports and other records that need your approval.'} />
      {!items.length && <Card><EmptyState icon={CheckCheck} title="Nothing waits for you" /></Card>}
      <div className="space-y-2">
        {items.map((a) => (
          <Card key={a._id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue">{a.label}</Badge>
                <Link to={a.link} className="font-mono text-xs font-semibold text-brand-700 hover:underline dark:text-brand-400">{a.code || 'Open'}</Link>
                {a.levels > 1 && <Badge>Level {a.level} of {a.levels}</Badge>}
              </div>
              <p className="mt-1 truncate font-medium text-slate-900 dark:text-white">{a.title}</p>
              <p className="text-xs text-slate-500">{[a.project?.name, a.by, ago(a.createdAt)].filter(Boolean).join(' · ')}</p>
            </div>
            {a.amount != null && <b className="tabular-nums">{money(a.amount)}</b>}
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" icon={XCircle} onClick={() => dialog.form(rejectForm(a.url, a.code || a.title))}>Reject</Button>
              <Button size="sm" icon={CheckCircle2} loading={action.isPending && action.variables?.url === `${a.url}/approve`} onClick={() => action.mutate({ url: `${a.url}/approve`, success: 'Approval recorded' })}>Approve</Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
