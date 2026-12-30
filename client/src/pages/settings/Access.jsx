import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { GitPullRequestArrow, RotateCcw, ShieldCheck } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { put, errMsg } from '../../lib/api';
import * as C from '../../lib/constants';
import ResourcePage from '../../components/data/ResourcePage';
import { Badge, Button, Card, CardHeader, PageLoader, Select } from '../../components/ui';
import { cn, money } from '../../lib/format';

const LABEL = { boq: 'BOQ', rfqs: 'RFQ', siteRecords: 'Site issues & handover', notes: 'Credit / debit notes', dataTools: 'Data import', audit: 'Audit log', company: 'Branches & departments', rooms: 'Interior rooms', pipeline: 'Business flow', dailyReports: 'Daily reports', equipmentLogs: 'Equipment usage & service' };
export const moduleLabel = (m) => LABEL[m] || m.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/** Role × module × action grid (Super Admin). */
export function RolesMatrix() {
  const qc = useQueryClient();
  const { data } = useApi('/roles');
  const [role, setRole] = useState('');
  const [p, setP] = useState(null);
  const [busy, setBusy] = useState(false);
  const current = data?.roles.find((r) => r.role === role) || data?.roles[0];
  useEffect(() => { setP(current ? structuredClone(current.permissions) : null); }, [current]);
  if (!data || !p || !current) return <PageLoader />;
  const external = data.external.includes(current.role);
  const dirty = JSON.stringify(p) !== JSON.stringify(current.permissions);
  const toggle = (m, a, v) => {
    const row = { ...p[m], [a]: v };
    if (a === 'view' && !v) for (const x of data.actions) row[x] = false;
    if (a !== 'view' && v) row.view = true;
    setP({ ...p, [m]: row });
  };
  const save = async () => {
    setBusy(true);
    try {
      await put(`/roles/${encodeURIComponent(current.role)}`, { permissions: p });
      toast.success('Permissions saved. They apply from the next page load of each user.');
      qc.invalidateQueries({ queryKey: ['/roles'] });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Roles & permissions" subtitle={external ? 'This is an outside login. Access can be reduced, not extended.' : 'Tick what this role may do in every module'} icon={ShieldCheck} />
      <div className="flex flex-wrap items-center gap-2 px-5 py-3">
        <Select className="w-56" aria-label="Role" value={current.role} options={data.roles.map((r) => ({ value: r.role, label: `${r.role}${r.custom ? ' (changed)' : ''}` }))} onChange={(e) => setRole(e.target.value)} />
        <div className="ml-auto flex gap-2">{dirty && <Button variant="secondary" icon={RotateCcw} onClick={() => setP(structuredClone(current.permissions))}>Undo</Button>}<Button disabled={!dirty} loading={busy} onClick={save}>Save permissions</Button></div>
      </div>
      <div className="max-h-[65vh] overflow-auto">
        <table className="w-full">
          <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800"><tr><th className="th">Module</th>{data.actions.map((a) => <th key={a} className="th text-center capitalize">{a}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.modules.map((m) => (
              <tr key={m}><td className="td font-medium">{moduleLabel(m)}</td>
                {data.actions.map((a) => <td key={a} className="td text-center"><input type="checkbox" className={cn('size-4 accent-brand-600', p[m][a] !== current.permissions[m][a] && 'ring-2 ring-amber-400')} aria-label={`${moduleLabel(m)}: ${a}`} checked={!!p[m][a]} onChange={(e) => toggle(m, a, e.target.checked)} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const STAFF = C.ROLES.filter((r) => !['Contractor', 'Worker', 'Client', 'Super Admin'].includes(r));
const rules = {
  key: 'approval-rules', endpoint: '/approval-rules', module: 'settings', icon: GitPullRequestArrow, title: 'Approval steps', singular: 'Approval step', history: false, allow: true,
  formDescription: 'Each level must approve in order. A level applies when the amount is at or above its minimum.',
  columns: [{ key: 'module', label: 'Document', render: (r) => <span className="font-medium">{moduleLabel(r.module)}</span>, exportValue: (r) => moduleLabel(r.module) }, { key: 'level', label: 'Level', type: 'number' }, { key: 'minAmount', label: 'From amount', render: (r) => (r.minAmount ? money(r.minAmount) : 'Any') }, { key: 'roles', label: 'Approved by', render: (r) => r.roles.join(' or ') }, { key: 'active', label: 'Status', render: (r) => <Badge tone={r.active ? 'green' : 'slate'}>{r.active ? 'Active' : 'Off'}</Badge> }],
  fields: [
    { name: 'module', label: 'Document', type: 'select', options: C.APPROVAL_MODULES.map((m) => ({ value: m, label: moduleLabel(m) })), required: true }, { name: 'level', label: 'Level (1 = first)', type: 'number', min: 1, max: 5, default: 1, required: true },
    { name: 'minAmount', label: 'From amount', type: 'currency', min: 0, default: 0 }, { name: 'active', label: 'Active', type: 'checkbox', default: true },
    { name: 'roles', label: 'Who can approve (any one of them)', type: 'checks', options: STAFF, required: true, span: 2 },
  ],
};

export function ApprovalRules() {
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">Without a step here, any role with the Approve right can approve. Bills only wait for approval when a step is set.</p>
      <ResourcePage embedded title="Approval steps" config={rules} />
    </div>
  );
}
