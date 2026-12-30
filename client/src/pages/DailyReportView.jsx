import { useParams } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useApi, useAction } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../components/data/Dialogs';
import { ShareButton } from '../components/data/Share';
import { ApprovalTrail } from '../components/data/Panels';
import PrintDocument, { PartyBlock } from '../components/data/PrintDocument';
import { rejectForm } from '../config/resources';
import { Button, PageHeader, PageLoader } from '../components/ui';
import { fmtDate, isImage, number } from '../lib/format';

export default function DailyReportView() {
  const { id } = useParams();
  const { data: r, isLoading } = useApi(`/daily-reports/${id}`);
  const { can } = useAuth();
  const action = useAction();
  const dialog = useDialog();
  if (isLoading || !r) return <PageLoader />;
  const sections = [
    ['Work done', r.workDone], ['Work pending', r.workPending],
    ['Material consumed', r.consumption?.map((c) => `${c.material?.name}: ${number(c.quantity)} ${c.material?.unit || ''}`).join('\n')], ['Other materials', r.materialsUsed],
    ['Equipment used', r.equipmentUsed?.map((e) => `${e.equipment?.name}: ${number(e.hours)} hours`).join('\n')],
    ['Issues / hindrances', r.issues], ['Reason for delay', r.delayReason], ['Site instructions', r.instructions], ['Engineer remarks', r.engineerRemarks],
  ].filter(([, t]) => t).map(([title, text]) => ({ title, text }));
  const wait = r.status === 'Submitted' && can('dailyReports', 'approve');
  return (
    <div>
      <PageHeader title={`Daily report ${r.code}`} breadcrumbs={[{ label: 'Daily reports', to: '/site-reports' }, { label: r.code }]} actions={(
        <>
          <ShareButton subject={`Daily report ${fmtDate(r.date)} - ${r.project?.name}`} text={`Daily site report ${r.code} · ${fmtDate(r.date)}\n${[r.project?.name, r.site?.name].filter(Boolean).join(' · ')}\nLabour: ${number(r.labourCount)}\n\n${sections.map((s) => `${s.title}:\n${s.text}`).join('\n\n')}`} />
          {wait && <Button variant="secondary" icon={XCircle} onClick={() => dialog.form(rejectForm(`/daily-reports/${id}`, r.code))}>Reject</Button>}
          {wait && <Button icon={CheckCircle2} onClick={() => action.mutate({ url: `/daily-reports/${id}/approve`, success: 'Report approved' })}>Approve</Button>}
        </>
      )} />
      <ApprovalTrail doc={r} />
      <PrintDocument docTitle="Daily Site Report" code={r.code} status={r.status} partyLabel="Project"
        party={<PartyBlock name={r.project?.name} lines={[r.site?.name]} />}
        meta={[{ label: 'Date', value: fmtDate(r.date) }, { label: 'Weather', value: r.weather }, { label: 'Labour', value: number(r.labourCount) }, r.progress != null && { label: 'Overall progress', value: `${r.progress}%` }, { label: 'Submitted by', value: r.submittedBy?.name }]}
        columns={[{ key: 'description', label: 'Work' }, { key: 'unit', label: 'Unit' }, { key: 'planned', label: 'Planned', num: true }, { key: 'completed', label: 'Completed', num: true }, { key: 'pending', label: 'Pending', num: true }, { key: 'labour', label: 'Labour', num: true }]}
        items={r.workItems || []} sections={sections}>
        <div className="mt-6 grid gap-5 sm:grid-cols-2">
          {sections.map((s) => <div key={s.title} className="text-sm"><p className="font-semibold">{s.title}</p><p className="whitespace-pre-line text-slate-600 dark:text-slate-300">{s.text}</p></div>)}
        </div>
        {r.photos?.length > 0 && <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">{r.photos.map((p) => <a key={p} href={p} target="_blank" rel="noreferrer">{isImage(p) ? <img src={p} alt="Site" className="aspect-[4/3] w-full rounded-lg object-cover" /> : <span className="text-sm underline">{p.split('/').pop()}</span>}</a>)}</div>}
      </PrintDocument>
    </div>
  );
}
