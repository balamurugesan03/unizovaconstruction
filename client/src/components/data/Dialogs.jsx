import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, EmptyState, Modal, PageLoader, Badge } from '../ui';
import ResourceForm from './ResourceForm';
import { useApi } from '../../lib/hooks';
import { post, put, errMsg } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';

const Ctx = createContext(null);
/** dialog.form({ title, fields, url, … }) opens a small form; dialog.show({ title, render }) opens any content. */
export const useDialog = () => useContext(Ctx);

export function DialogProvider({ children }) {
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();
  const close = useCallback(() => setD(null), []);
  const api = useMemo(() => ({ form: (o) => setD({ ...o, isForm: true }), show: (o) => setD(o), close }), [close]);

  const submit = async (payload) => {
    setBusy(true);
    try {
      const body = { ...d.extra, ...(d.transform ? d.transform(payload) : payload) };
      const res = d.onSubmit ? await d.onSubmit(body) : await (d.method === 'put' ? put : post)(d.url, body);
      if (d.success) toast.success(typeof d.success === 'function' ? d.success(res) : d.success);
      close();
      qc.invalidateQueries();
      d.after?.(res);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Ctx.Provider value={api}>
      {children}
      <Modal open={!!d} onClose={close} title={d?.title} description={d?.description} size={d?.size || (d?.isForm ? 'md' : 'lg')}
        footer={d?.isForm && <><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="dialog-form" variant={d.danger ? 'danger' : 'primary'} loading={busy}>{d.submitLabel || 'Save'}</Button></>}>
        {d?.isForm ? <ResourceForm id="dialog-form" fields={d.fields} record={null} defaults={d.defaults} summary={d.summary} onSubmit={submit} /> : d?.render?.(close)}
      </Modal>
    </Ctx.Provider>
  );
}

/** Who did what to one record, with old and new values. */
export function RecordHistory({ id }) {
  const { data, isLoading } = useApi(`/audit/record/${id}`);
  if (isLoading) return <PageLoader />;
  if (!data?.items?.length) return <EmptyState title="No history yet" description="Changes made from now on are listed here." className="py-8" />;
  return (
    <ul className="space-y-4">
      {data.items.map((a) => (
        <li key={a._id} className="border-l-2 border-brand-200 pl-4 dark:border-brand-800">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Badge tone="blue">{a.action}</Badge><b>{a.userName}</b><span className="text-xs text-slate-500">{a.role} · {fmtDateTime(a.createdAt)}</span></p>
          {a.changes?.map((c) => (
            <p key={c.field} className="mt-1 text-xs break-words text-slate-500"><b className="text-slate-700 dark:text-slate-300">{c.field}</b>: {c.from || '—'} → {c.to || '—'}</p>
          ))}
        </li>
      ))}
    </ul>
  );
}
