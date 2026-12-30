import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileText, FolderKanban, MessageSquare, Paperclip, Pencil, Plus, Send, Users, X, ChevronLeft } from 'lucide-react';
import { useApi, useAction } from '../lib/hooks';
import { get, post, toastError, uploadFiles } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useDialog } from '../components/data/Dialogs';
import { REF } from '../config/resources';
import { Avatar, Badge, Button, Card, EmptyState, IconButton, Menu, PageHeader, PageLoader, Textarea } from '../components/ui';
import { ago, cn, fmtDateTime, isImage } from '../lib/format';

const PEOPLE = { endpoint: '/chat/people', lookup: true, label: (o) => o.name, sub: (o) => o.role };

function Conversation({ channel, name, me, back, onEdit }) {
  const qc = useQueryClient();
  const url = `/chat/${channel._id}/messages`;
  const { data, isLoading } = useApi(url);
  const [older, setOlder] = useState({ items: [], more: null });
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const pick = useRef();
  const end = useRef();
  const last = data?.items.at(-1)?._id;
  // Opening a conversation or getting a message marks it as read on the server
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
    if (last) qc.invalidateQueries({ queryKey: ['/chat'] });
  }, [last, qc]);

  const send = async (e) => {
    e?.preventDefault();
    if (busy || (!text.trim() && !files.length)) return;
    setBusy(true);
    try {
      await post(url, { text, files });
      setText('');
      setFiles([]);
      qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith('/chat') });
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  const attach = async (e) => {
    const list = [...e.target.files];
    e.target.value = '';
    if (!list.length) return;
    setBusy(true);
    try {
      const up = await uploadFiles(list);
      setFiles((f) => [...f, ...up.map((x) => ({ url: x.url, name: x.name }))]);
    } catch (err) {
      toastError(err);
    } finally {
      setBusy(false);
    }
  };
  const known = new Set((data?.items || []).map((m) => m._id));
  const items = [...older.items.filter((m) => !known.has(m._id)), ...(data?.items || [])];
  const more = older.more ?? data?.more;
  const loadOlder = async () => {
    try {
      const r = await get(url, { before: items[0].createdAt });
      setOlder((o) => ({ items: [...r.items, ...o.items], more: r.more }));
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex items-center gap-3 border-b border-slate-100 p-3 dark:border-slate-800">
        <IconButton icon={ChevronLeft} label="Back" className="md:hidden" onClick={back} />
        <Avatar name={name} className="size-9" />
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{name}</p><p className="truncate text-xs text-slate-500">{channel.members.map((m) => m.name).join(', ')}</p></div>
        {onEdit && <IconButton icon={Pencil} label="Edit group" onClick={onEdit} />}
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {isLoading && <PageLoader />}
        {more && <div className="text-center"><Button size="xs" variant="ghost" onClick={loadOlder}>Older messages</Button></div>}
        {items.map((m) => {
          const mine = m.by?._id === me;
          return (
            <div key={m._id} className={cn('flex', mine && 'justify-end')}>
              <div className={cn('max-w-[80%] rounded-2xl px-3.5 py-2 text-sm', mine ? 'bg-brand-600 text-white' : 'bg-slate-100 dark:bg-slate-800')}>
                {!mine && <p className="text-xs font-semibold opacity-80">{m.by?.name}</p>}
                {m.files?.map((f) => (
                  <a key={f.url} href={f.url} target="_blank" rel="noreferrer" className="my-1 block">
                    {isImage(f.url) ? <img src={f.url} alt={f.name || 'Photo'} className="max-h-56 rounded-lg" /> : <span className="flex items-center gap-2 underline"><FileText className="size-4" />{f.name || 'File'}</span>}
                  </a>
                ))}
                {m.text && <p className="break-words whitespace-pre-wrap">{m.text}</p>}
                <p className="mt-0.5 text-right text-[10px] opacity-70">{fmtDateTime(m.createdAt)}</p>
              </div>
            </div>
          );
        })}
        {data && !items.length && <EmptyState title="Say hello" className="py-10" />}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="border-t border-slate-100 p-3 dark:border-slate-800">
        {files.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{files.map((f) => <Badge key={f.url}>{f.name}<button type="button" aria-label="Remove file" onClick={() => setFiles(files.filter((x) => x !== f))}><X className="size-3" /></button></Badge>)}</div>}
        <div className="flex items-end gap-2">
          <input ref={pick} type="file" multiple className="hidden" onChange={attach} />
          <IconButton type="button" icon={Paperclip} label="Attach file" onClick={() => pick.current.click()} />
          <Textarea rows={1} placeholder="Type a message…" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <Button type="submit" icon={Send} loading={busy}>Send</Button>
        </div>
      </form>
    </div>
  );
}

export default function Chat() {
  const { user, isExternal, isAdmin } = useAuth();
  const { data, isLoading } = useApi('/chat', undefined, { refetchInterval: 60_000 });
  const [open, setOpen] = useState(null);
  const dialog = useDialog();
  const action = useAction();
  if (isLoading) return <PageLoader />;
  const list = data?.items || [];
  const nameOf = (c) => c.name || c.members.find((m) => m._id !== user._id)?.name || 'Chat';
  const current = list.find((c) => c._id === open);
  const members = { name: 'members', label: 'Members', type: 'multiref', ref: PEOPLE, required: true, span: 2 };
  const start = (type) => dialog.form({
    title: { Direct: 'New message', Group: 'New group', Project: 'New project discussion' }[type], url: '/chat', extra: { type }, submitLabel: 'Start', after: (c) => setOpen(c._id),
    transform: (v) => (type === 'Direct' ? { members: [v.person] } : v),
    fields: type === 'Direct' ? [{ name: 'person', label: 'Person', type: 'ref', ref: PEOPLE, required: true, span: 2 }]
      : [type === 'Project' && { name: 'project', label: 'Project', type: 'ref', ref: REF.project, required: true, span: 2, onSelect: (p, v) => (p ? { name: v.name || p.name } : {}) }, { name: 'name', label: 'Name', required: true, span: 2 }, members].filter(Boolean),
  });
  const edit = (c) => dialog.form({
    title: `Edit ${c.name}`, url: `/chat/${c._id}`, method: 'put', success: 'Saved', defaults: { name: c.name, members: c.members.filter((m) => m._id !== user._id) }, fields: [{ name: 'name', label: 'Name', required: true, span: 2 }, members],
  });
  return (
    <div>
      <PageHeader title="Messages" description="Talk to staff, groups and project teams, clients included." actions={!isExternal && (
        <Menu trigger={<Button icon={Plus} loading={action.isPending}>New chat</Button>} items={[
          { label: 'Message one person', icon: MessageSquare, onClick: () => start('Direct') }, { label: 'Group', icon: Users, onClick: () => start('Group') }, { label: 'Project discussion', icon: FolderKanban, onClick: () => start('Project') },
        ]} />
      )} />
      <Card className="flex h-[calc(100vh-14rem)] min-h-96 overflow-hidden">
        <div className={cn('w-full shrink-0 overflow-y-auto border-r border-slate-100 md:w-72 dark:border-slate-800', current && 'hidden md:block')}>
          {list.map((c) => (
            <button key={c._id} type="button" onClick={() => setOpen(c._id)} className={cn('flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/50', open === c._id && 'bg-brand-50 dark:bg-brand-500/10')}>
              <Avatar name={nameOf(c)} className="size-9" />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{nameOf(c)}</p><p className="truncate text-xs text-slate-500">{c.lastMessage || c.project?.name || c.type}</p></div>
              <div className="shrink-0 text-right"><p className="text-[10px] text-slate-400">{ago(c.lastMessageAt)}</p>{c.unread > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-[11px] font-semibold text-white">{c.unread}</span>}</div>
            </button>
          ))}
          {!list.length && <EmptyState icon={MessageSquare} title="No conversations" className="py-12" />}
        </div>
        {current ? <Conversation key={current._id} channel={current} name={nameOf(current)} me={user._id} back={() => setOpen(null)} onEdit={current.type !== 'Direct' && !isExternal && (isAdmin || current.createdBy === user._id) ? () => edit(current) : null} />
          : <div className="hidden flex-1 items-center justify-center md:flex"><EmptyState icon={MessageSquare} title="Select a conversation" /></div>}
      </Card>
    </div>
  );
}
