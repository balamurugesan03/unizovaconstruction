import { useState } from 'react';
import { FileText, Pin } from 'lucide-react';
import ResourcePage from '../components/data/ResourcePage';
import { notices } from '../config/modules';
import { Badge, Card, EmptyState, IconButton, Segmented } from '../components/ui';
import { Pencil, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fmtDate } from '../lib/format';

const TONE = { Urgent: 'red', Holiday: 'green', Announcement: 'violet', Notice: 'blue' };

function Board({ rows, edit, remove }) {
  const { can } = useAuth();
  if (!rows.length) return <EmptyState icon={notices.icon} title="No notices" />;
  return (
    <div className="space-y-3 p-4">
      {rows.map((n) => (
        <Card key={n._id} className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            {n.pinned && <Pin className="size-4 text-brand-600" aria-label="Pinned" />}
            <Badge tone={TONE[n.type]}>{n.type}</Badge>{n.audience === 'Everyone' && <Badge>Everyone</Badge>}
            <span className="text-xs text-slate-500">{fmtDate(n.publishDate)} · {n.by?.name}{n.expiryDate ? ` · until ${fmtDate(n.expiryDate)}` : ''}</span>
            <span className="ml-auto flex">{can('notices', 'edit') && <IconButton icon={Pencil} label="Edit" onClick={() => edit(n)} />}{can('notices', 'delete') && <IconButton icon={Trash2} label="Delete" onClick={() => remove(n)} />}</span>
          </div>
          <h3 className="mt-2 font-semibold text-slate-900 dark:text-white">{n.title}</h3>
          <p className="mt-1 text-sm whitespace-pre-line text-slate-600 dark:text-slate-300">{n.body}</p>
          {n.files?.length > 0 && <div className="mt-3 flex flex-wrap gap-3">{n.files.map((f, i) => <a key={f} href={f} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm text-brand-700 hover:underline dark:text-brand-400"><FileText className="size-4" />Attachment {i + 1}</a>)}</div>}
        </Card>
      ))}
    </div>
  );
}

export default function Notices() {
  const [view, setView] = useState('current');
  const { can } = useAuth();
  const config = { ...notices, params: view === 'current' ? notices.params : undefined, renderList: (p) => <Board {...p} /> };
  return <ResourcePage key={view} config={config} extraActions={can('notices', 'edit') && <Segmented value={view} onChange={setView} options={[{ value: 'current', label: 'Current' }, { value: 'all', label: 'All' }]} />} />;
}
