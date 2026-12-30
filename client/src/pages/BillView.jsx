import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Printer, Wallet, Ban, ExternalLink, CheckCircle2, XCircle, FileText, Unlock, ReceiptText } from 'lucide-react';
import { useDialog } from '../components/data/Dialogs';
import { ShareButton } from '../components/data/Share';
import { ApprovalTrail } from '../components/data/Panels';
import RefSelect from '../components/data/RefSelect';
import { REF, rejectForm } from '../config/resources';
import { useApi, useAction } from '../lib/hooks';
import { useAuth } from '../context/AuthContext';
import { Button, PageHeader, PageLoader, Modal, Field, Input, Select, Card, CardHeader, EmptyState, useConfirm } from '../components/ui';
import PrintDocument, { PartyBlock } from '../components/data/PrintDocument';
import { PAYMENT_MODES } from '../lib/constants';
import { fmtDate, money, today } from '../lib/format';

const TITLES = { Client: 'Tax Invoice', Vendor: 'Purchase Invoice', Contractor: 'Contractor Bill' };
const PAY_CATEGORY = { Client: 'Client Receipt', Vendor: 'Vendor Payment', Contractor: 'Contractor Payment' };

export default function BillView() {
  const { id } = useParams();
  const { can, isExternal } = useAuth();
  const confirm = useConfirm();
  const action = useAction();
  const { data: b, isLoading } = useApi(`/bills/${id}`);
  const { data: pays } = useApi(can('payments') ? '/payments' : null, { bill: id, limit: 100 });
  const [paying, setPaying] = useState(false);
  const [pay, setPay] = useState({});
  const dialog = useDialog();
  const nav = useNavigate();
  const { data: notes } = useApi(can('notes') ? '/notes' : null, { bill: id, limit: 100 });

  if (isLoading || !b) return <PageLoader />;
  const party = b.client || b.vendor || b.subcontractor || {};
  const isOut = b.billType !== 'Client';
  const proforma = b.kind === 'Proforma';
  const live = !['Draft', 'Cancelled'].includes(b.status);
  const docTitle = b.kind && b.kind !== 'Tax Invoice' ? { Proforma: 'Proforma Invoice', 'Running Account': 'Running Account Bill', Milestone: 'Milestone Invoice', 'Work Completion': 'Work Completion Invoice', 'Retention Release': 'Retention Release Bill' }[b.kind] : TITLES[b.billType];
  const follow = (url, success) => action.mutate({ url, success }, { onSuccess: (x) => nav(`/finance/bills/${x._id}`) });
  const openNote = (noteType) => nav(`/finance/notes?create=1&bill=${id}&noteType=${noteType}&gstPercent=${b.gstPercent}`);

  const openPay = () => {
    setPay({ amount: b.balance, date: today(), mode: 'Bank Transfer', reference: '' });
    setPaying(true);
  };
  const submitPay = () => action.mutate(
    { url: '/payments', body: { ...pay, bill: id, category: PAY_CATEGORY[b.billType] }, success: isOut ? 'Payment recorded' : 'Receipt recorded' },
    { onSuccess: () => setPaying(false) },
  );
  const cancelBill = async () => {
    if (await confirm({ title: 'Cancel this bill?', message: 'Cancelled bills are excluded from revenue / cost.', confirmText: 'Cancel bill' })) {
      action.mutate({ url: `/bills/${id}`, method: 'put', body: { status: 'Cancelled' }, success: 'Bill cancelled' });
    }
  };

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: 'Bills & Invoices', to: '/finance/bills' }, { label: b.code }]}
        title={`${docTitle} ${b.code}`}
        description={`${party.name || ''}${b.project ? ` · ${b.project.name}` : ''}`}
        actions={
          <>
            <Button variant="secondary" icon={Printer} onClick={() => window.print()}>Print / PDF</Button>
            {b.project && !isExternal && <Button variant="secondary" icon={ExternalLink} to={`/projects/${b.project._id}?tab=finance`}>Project</Button>}
            <ShareButton phone={party.phone} email={party.email} subject={`${docTitle} ${b.code}`}
              text={`Dear ${party.name},\n\n${docTitle} ${b.code} dated ${fmtDate(b.billDate)}${b.project ? ` for ${b.project.name}` : ''}.\nAmount: ${money(b.total, true)}\nBalance due: ${money(b.balance, true)}\nDue date: ${fmtDate(b.dueDate)}`} />
            {can('bills', 'edit') && b.paidAmount === 0 && b.status !== 'Cancelled' && <Button variant="secondary" icon={Ban} onClick={cancelBill}>Cancel</Button>}
            {can('notes', 'create') && live && <Button variant="secondary" icon={ReceiptText} onClick={() => openNote(isOut ? 'Debit' : 'Credit')}>{isOut ? 'Debit note' : 'Credit note'}</Button>}
            {can('bills', 'create') && proforma && !b.convertedTo && b.status !== 'Cancelled' && <Button icon={FileText} onClick={() => follow(`/bills/${id}/convert`, 'Tax invoice created')}>Convert to tax invoice</Button>}
            {can('bills', 'create') && live && b.retentionAmount > 0 && !b.retentionBill && <Button variant="secondary" icon={Unlock} onClick={() => follow(`/bills/${id}/release-retention`, 'Retention bill created')}>Release retention</Button>}
            {can('bills', 'approve') && b.status === 'Draft' && !proforma && (
              <>
                <Button variant="secondary" icon={XCircle} onClick={() => dialog.form(rejectForm(`/bills/${id}`, b.code))}>Reject</Button>
                <Button icon={CheckCircle2} onClick={() => action.mutate({ url: `/bills/${id}/approve`, success: 'Approval recorded' })}>Approve & issue</Button>
              </>
            )}
            {can('payments', 'edit') && b.balance > 0 && !['Draft', 'Cancelled'].includes(b.status) && <Button icon={Wallet} onClick={openPay}>{isOut ? 'Record payment' : 'Record receipt'}</Button>}
          </>
        }
      />
      <ApprovalTrail doc={b} />
      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <PrintDocument
          docTitle={docTitle}
          notes={b.notes}
          code={b.code}
          status={b.status}
          partyLabel={isOut ? 'Payable to' : 'Bill to'}
          party={<PartyBlock name={party.name} lines={[party.address, party.phone, party.gstin && `GSTIN: ${party.gstin}`]} />}
          meta={[
            { label: 'Bill date', value: fmtDate(b.billDate) },
            { label: 'Due date', value: fmtDate(b.dueDate) },
            b.partyInvoiceNo && { label: 'Party invoice', value: b.partyInvoiceNo },
            b.project && { label: 'Project', value: b.project.code },
            b.purchaseOrder && { label: 'PO', value: b.purchaseOrder.code },
            b.measurement && { label: 'Measurement', value: b.measurement.code },
            b.workOrder && { label: 'Work order', value: b.workOrder.code },
            b.milestone && { label: 'Milestone', value: b.milestone.title },
            b.retentionOf && { label: 'Retention of', value: b.retentionOf.code },
            b.retentionBill && { label: 'Retention released', value: b.retentionBill.code },
            b.convertedTo && { label: 'Tax invoice', value: b.convertedTo.code },
          ]}
          columns={[
            { key: 'description', label: 'Description' },
            { key: 'unit', label: 'Unit' },
            { key: 'quantity', label: 'Qty', num: true },
            { key: 'rate', label: 'Rate', num: true, money: true },
            { key: 'amount', label: 'Amount', num: true, money: true },
          ]}
          items={b.items}
          totals={[
            { label: 'Subtotal', value: money(b.subtotal, true) },
            { label: `GST (${b.gstPercent}%)`, value: money(b.gstAmount, true) },
            b.retentionAmount > 0 && { label: `Retention (${b.retentionPercent}%)`, value: `− ${money(b.retentionAmount, true)}` },
            { label: 'Total', value: money(b.total, true), strong: true },
            b.tdsAmount > 0 && { label: `TDS (${b.tdsPercent}%)`, value: `− ${money(b.tdsAmount, true)}` },
            b.adjustedAmount !== 0 && b.adjustedAmount != null && { label: 'Credit / debit notes', value: `${b.adjustedAmount > 0 ? '−' : '+'} ${money(Math.abs(b.adjustedAmount), true)}` },
            { label: 'Paid', value: money(b.paidAmount, true) },
            { label: 'Balance due', value: money(b.balance, true) },
          ]}
          footer={b.notes && <p className="whitespace-pre-line">{b.notes}</p>}
        />
        {can('payments') && (
          <Card className="no-print h-fit">
            <CardHeader title="Payment history" subtitle={`${money(b.paidAmount)} of ${money(b.total)}`} icon={Wallet} />
            {pays?.items?.length ? (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {pays.items.map((p) => (
                  <li key={p._id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <div><p className="font-medium">{p.code}</p><p className="text-xs text-slate-500">{fmtDate(p.date)} · {p.mode}{p.reference ? ` · ${p.reference}` : ''}</p></div>
                    <b className="tabular-nums">{money(p.amount)}</b>
                  </li>
                ))}
              </ul>
            ) : <EmptyState title="No payments yet" className="py-8" />}
            {notes?.items?.length > 0 && (
              <ul className="divide-y divide-slate-100 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-700">
                {notes.items.map((n) => (
                  <li key={n._id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <div><p className="font-medium">{n.code} · {n.noteType} note</p><p className="text-xs text-slate-500">{n.reason}{n.status === 'Cancelled' ? ' · Cancelled' : ''}</p></div>
                    <b className="tabular-nums">{money(n.total)}</b>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      <Modal open={paying} onClose={() => setPaying(false)} title={isOut ? `Pay ${party.name}` : `Receive from ${party.name}`} description={`Balance ${money(b.balance, true)}`}
        footer={<><Button variant="secondary" onClick={() => setPaying(false)}>Cancel</Button><Button loading={action.isPending} onClick={submitPay}>Save</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount" required><Input type="number" value={pay.amount ?? ''} onChange={(e) => setPay({ ...pay, amount: Number(e.target.value) })} /></Field>
          <Field label="Date"><Input type="date" value={pay.date || ''} onChange={(e) => setPay({ ...pay, date: e.target.value })} /></Field>
          <Field label="Mode"><Select value={pay.mode} options={PAYMENT_MODES} onChange={(e) => setPay({ ...pay, mode: e.target.value })} /></Field>
          <Field label="Reference / UTR"><Input value={pay.reference || ''} onChange={(e) => setPay({ ...pay, reference: e.target.value })} /></Field>
          <Field label="Cash / bank account" hint="Blank = default account for the mode" className="sm:col-span-2"><RefSelect {...REF.cashAccount} labelOf={REF.cashAccount.label} value={pay.account} onChange={(v) => setPay({ ...pay, account: v || undefined })} /></Field>
        </div>
      </Modal>
    </div>
  );
}
