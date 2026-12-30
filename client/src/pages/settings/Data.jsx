import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, Download, FileSpreadsheet, Mail, MessageCircle, Upload } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { api, post, put, errMsg } from '../../lib/api';
import { exportTable } from '../../lib/export';
import { useAuth } from '../../context/AuthContext';
import { Button, Card, CardHeader, Field, Input, PageLoader, Select, useConfirm } from '../../components/ui';

export function Integrations() {
  const { data, refetch } = useApi('/integrations');
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setV((s) => s || { smtpPort: 587, ...data }); }, [data]);
  if (!v) return <PageLoader />;
  const bind = (k) => ({ value: v[k] ?? '', onChange: (e) => setV({ ...v, [k]: e.target.value }) });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await put('/integrations', v);
      setV({ ...v, smtpPass: '', waToken: '' });
      refetch();
      toast.success('Saved');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };
  const saved = (yes) => (yes ? 'Saved. Leave blank to keep it.' : 'Not set');
  return (
    <form onSubmit={save} className="space-y-6">
      <Card>
        <CardHeader title="E-mail" subtitle="Mail server used to send documents and alerts" icon={Mail} />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="SMTP server"><Input placeholder="smtp.example.com" {...bind('smtpHost')} /></Field><Field label="Port"><Input type="number" {...bind('smtpPort')} /></Field>
          <Field label="User name"><Input autoComplete="off" {...bind('smtpUser')} /></Field><Field label="Password" hint={saved(data.hasSmtpPass)}><Input type="password" autoComplete="new-password" {...bind('smtpPass')} /></Field>
          <Field label="Sender address"><Input type="email" {...bind('fromEmail')} /></Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={!!v.emailAlerts} onChange={(e) => setV({ ...v, emailAlerts: e.target.checked })} />Also send notifications by e-mail</label>
        </div>
      </Card>
      <Card>
        <CardHeader title="WhatsApp Business" subtitle="Needs a WhatsApp Cloud API account from Meta. Without it, Share opens WhatsApp on your device." icon={MessageCircle} />
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          <Field label="Phone number ID"><Input {...bind('waPhoneId')} /></Field><Field label="Access token" hint={saved(data.hasWaToken)}><Input type="password" autoComplete="new-password" {...bind('waToken')} /></Field>
        </div>
      </Card>
      <div className="flex justify-end"><Button type="submit" loading={busy}>Save</Button></div>
    </form>
  );
}

export function Backup() {
  const [busy, setBusy] = useState('');
  const file = useRef();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const download = async () => {
    setBusy('down');
    try {
      const { data, headers } = await api.get('/data/backup', { responseType: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data);
      a.download = /filename="([^"]+)"/.exec(headers['content-disposition'] || '')?.[1] || `backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy('');
    }
  };
  const restore = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !(await confirm({ title: 'Restore this backup?', message: `${f.name}: every record in the file replaces the present version of the same record. Records added after the backup stay. Download a fresh backup first.`, confirmText: 'Restore' }))) return;
    setBusy('up');
    try {
      const fd = new FormData();
      fd.append('file', f);
      const { data } = await api.post('/data/restore', fd);
      toast.success(`${data.message}${data.skipped ? `, ${data.skipped} skipped` : ''}`);
      qc.invalidateQueries();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };
  return (
    <Card>
      <CardHeader title="Backup & restore" subtitle="All records of your company in one file. Logins, passwords and uploaded files are not included." icon={DatabaseBackup} />
      <div className="flex flex-wrap gap-3 p-5">
        <Button icon={Download} loading={busy === 'down'} onClick={download}>Download backup</Button>
        <Button variant="secondary" icon={Upload} loading={busy === 'up'} onClick={() => file.current.click()}>Restore from file</Button>
        <input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={restore} />
      </div>
    </Card>
  );
}

const NAMES = { leads: 'Leads', clients: 'Clients', materials: 'Materials', vendors: 'Vendors', workers: 'Workers', subcontractors: 'Subcontractors', workItems: 'Work items', equipment: 'Equipment' };
const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function Import() {
  const { data } = useApi('/data/imports');
  const { can } = useAuth();
  const [key, setKey] = useState('clients');
  const [rows, setRows] = useState(null);
  const [result, setResult] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef();
  const qc = useQueryClient();
  const type = data?.find((x) => x.key === key);
  if (!type) return <PageLoader />;
  const reset = () => { setRows(null); setResult(null); };
  const template = () => exportTable('excel', { title: NAMES[key] || key, filename: `${key}-template`, columns: type.fields.map((f) => ({ key: f, label: f })), rows: [{}] });
  const send = async (list, check) => {
    setBusy(true);
    try {
      const r = await post(`/data/import/${key}`, { rows: list, check });
      setResult(r);
      if (r.saved) {
        toast.success(`${r.saved} records added`);
        setRows(null);
        qc.invalidateQueries();
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  const read = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    reset();
    try {
      const { readSheet } = await import('read-excel-file/browser');
      const grid = (await readSheet(f)).filter((r) => r.some((c) => c != null && c !== ''));
      // The heading row is the first one with a known column (a title above it is skipped)
      const at = grid.findIndex((r) => r.some((c) => type.fields.some((x) => plain(x) === plain(c))));
      if (at < 0) return toast.error(`No known column found. Use these headings: ${type.fields.join(', ')}`);
      const cols = grid[at].map((h) => type.fields.find((x) => plain(x) === plain(h)));
      const missing = type.required.filter((x) => !cols.includes(x));
      if (missing.length) return toast.error(`Column missing: ${missing.join(', ')}`);
      const list = grid.slice(at + 1).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]]).filter(([c, x]) => c && x != null)));
      if (!list.length) return toast.error('The file has no rows');
      setRows(list);
      setName(f.name);
      await send(list, true);
    } catch (err) {
      toast.error(`This file could not be read. Save it as .xlsx and try again. (${err.message})`);
    }
  };
  return (
    <Card>
      <CardHeader title="Import from Excel" subtitle="The file is checked first. Nothing is saved while any row has a mistake." icon={FileSpreadsheet} />
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="What to import"><Select value={key} options={data.map((x) => ({ value: x.key, label: NAMES[x.key] || x.key }))} onChange={(e) => { setKey(e.target.value); reset(); }} /></Field>
          <Button variant="secondary" icon={Download} onClick={template}>Empty template</Button>
          {can('dataTools', 'edit') && <Button icon={Upload} loading={busy && !rows} onClick={() => file.current.click()}>Choose Excel file</Button>}
          <input ref={file} type="file" accept=".xlsx" className="hidden" onChange={read} />
        </div>
        <p className="text-xs text-slate-500">Columns: {type.fields.map((f) => (type.required.includes(f) ? `${f} (required)` : f)).join(', ')}</p>
        {rows && result && (result.errors.length ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-500/10 dark:text-red-200">
            <p className="mb-2 font-semibold">{result.errors.length} of {result.rows} rows need correction in {name}</p>
            <ul className="max-h-60 list-inside list-disc overflow-y-auto">{result.errors.map((x) => <li key={x.row}>Row {x.row}: {x.message}</li>)}</ul>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200">
            <span>{result.rows} rows in {name} are correct.</span><Button size="sm" loading={busy} onClick={() => send(rows, false)}>Add {result.rows} {NAMES[key]?.toLowerCase()}</Button>
          </div>
        ))}
      </div>
    </Card>
  );
}
