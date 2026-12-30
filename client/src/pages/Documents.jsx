import { FileText, FileImage, Download, MoreHorizontal, Images, Upload, Send, CheckCheck, GitBranch } from 'lucide-react';
import { shareDialog } from '../components/data/Share';
import ResourcePage from '../components/data/ResourcePage';
import { approvalActions, documents, REF } from '../config/resources';
import { Card, Badge, EmptyState, Menu, StatusBadge } from '../components/ui';
import { DOCUMENT_CATEGORIES } from '../lib/constants';
import { fmtDate, isImage } from '../lib/format';

const sizeOf = (b) => (!b ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`);

const versionForm = (d) => ({
  title: `New version of ${d.title}`, url: `/documents/${d._id}/version`, submitLabel: 'Upload version', success: 'New version saved',
  description: `The present file stays in the history as version ${d.version || 1}.`,
  fields: [
    { name: 'fileUrl', label: 'New file', type: 'file', required: true, span: 2, onSelect: (f) => (f ? { fileName: f.name, mimeType: f.mimeType, size: f.size } : {}) },
    { name: 'notes', label: 'What changed', type: 'textarea' }, { name: 'fileName', hidden: true }, { name: 'mimeType', hidden: true }, { name: 'size', hidden: true },
  ],
});

function Versions({ d }) {
  const list = [{ version: d.version || 1, fileUrl: d.fileUrl, fileName: d.fileName, notes: d.notes, uploadedBy: d.uploadedBy, at: d.updatedAt, now: true }, ...(d.versions || []).slice().reverse()];
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {list.map((v) => (
        <li key={v.version} className="flex items-center gap-3 py-3 text-sm">
          <Badge tone={v.now ? 'green' : 'slate'}>v{v.version}{v.now && ' · current'}</Badge>
          <div className="min-w-0 flex-1"><a href={v.fileUrl} target="_blank" rel="noreferrer" className="block truncate font-medium text-brand-700 hover:underline dark:text-brand-400">{v.fileName || v.fileUrl.split('/').pop()}</a><p className="text-xs text-slate-500">{[v.uploadedBy?.name, fmtDate(v.at), v.notes].filter(Boolean).join(' · ')}</p></div>
        </li>
      ))}
    </ul>
  );
}

const docActions = (d, ctx) => [
  { label: `Versions (${(d.versions?.length || 0) + 1})`, icon: GitBranch, onClick: () => ctx.dialog.show({ title: d.title, render: () => <Versions d={d} /> }) },
  ctx.can('documents', 'edit') && { label: 'Upload new version', icon: Upload, onClick: () => ctx.dialog.form(versionForm(d)) },
  ctx.can('documents', 'edit') && !['Pending', 'Approved'].includes(d.approvalStatus) && { label: 'Send for approval', icon: CheckCheck, onClick: () => ctx.action.mutate({ url: `/documents/${d._id}/submit`, success: 'Sent for approval' }) },
  ...approvalActions(d, ctx, '/documents', 'documents', d.approvalStatus === 'Pending'),
  !ctx.isExternal && { label: 'Share link', icon: Send, onClick: () => ctx.dialog.show(shareDialog({ subject: d.title, text: `${d.title}\n${new URL(d.fileUrl, window.location.origin)}` })) },
];

function Gallery({ rows, loading, rowActions }) {
  if (loading) return <div className="grid grid-cols-2 gap-4 p-4 md:grid-cols-4 xl:grid-cols-6">{Array.from({ length: 12 }).map((_, i) => <div key={i} className="aspect-square animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />)}</div>;
  if (!rows.length) return <EmptyState icon={Images} title="No documents yet" description="Upload site photos, before/after shots, drawings, 3D designs, agreements and receipts." />;
  return (
    <div className="grid grid-cols-2 gap-4 p-4 md:grid-cols-4 xl:grid-cols-6">
      {rows.map((d) => (
        <Card key={d._id} className="group overflow-hidden">
          <a href={d.fileUrl} target="_blank" rel="noreferrer" className="relative block aspect-[4/3] bg-slate-100 dark:bg-slate-800">
            {isImage(d.fileUrl) ? <img src={d.fileUrl} alt={d.title} loading="lazy" className="size-full object-cover transition group-hover:scale-105" /> : (
              <div className="flex size-full flex-col items-center justify-center gap-1 text-slate-400">
                {d.mimeType?.includes('pdf') ? <FileText className="size-10" /> : <FileImage className="size-10" />}
                <span className="text-[11px] uppercase">{d.fileUrl.split('.').pop()}</span>
              </div>
            )}
            <span className="absolute top-2 left-2 flex flex-wrap gap-1"><Badge tone="brand">{d.category}</Badge>{d.version > 1 && <Badge>v{d.version}</Badge>}{d.approvalStatus && <StatusBadge value={d.approvalStatus} />}</span>
          </a>
          <div className="p-3">
            <p className="truncate text-sm font-medium" title={d.title}>{d.title}</p>
            <p className="truncate text-[11px] text-slate-500">{d.project?.code || 'General'} · {fmtDate(d.createdAt, 'dd MMM')} {sizeOf(d.size) && `· ${sizeOf(d.size)}`}</p>
            <div className="mt-2 flex justify-end gap-0.5 opacity-70 group-hover:opacity-100">
              <a href={d.fileUrl} download={d.fileName} className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><Download className="size-4" /></a>
              <Menu items={rowActions(d)} trigger={<button type="button" aria-label={`Actions for ${d.title}`} className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><MoreHorizontal className="size-4" /></button>} />
            </div>
          </div>
        </Card>
      ))}
    </div>
  );
}

export default function Documents({ projectId, embedded }) {
  const config = {
    ...documents,
    description: 'Site photos, before/after, drawings, floor plans, 3D designs, agreements, invoices and approvals.',
    createLabel: 'Upload document',
    pageSize: 60,
    filters: [
      ...(projectId ? [] : [{ name: 'project', label: 'Project', ref: REF.project }]),
      { name: 'site', label: 'Site', ref: REF.site },
      { name: 'category', label: 'Category', options: DOCUMENT_CATEGORIES },
      { name: 'approvalStatus', label: 'Approval', options: ['Pending', 'Approved', 'Rejected'] },
    ],
    rowActions: docActions,
    renderList: (p) => <Gallery {...p} />,
  };
  return <ResourcePage embedded={embedded} config={config} fixed={projectId ? { project: projectId } : {}} title={embedded ? 'Documents & photos' : undefined} />;
}
