import { useState } from 'react';
import { FileDown } from 'lucide-react';
import { toast } from 'sonner';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../context/AuthContext';
import { Button, Card, StatusBadge } from '../ui';
import { documentPDF } from '../../lib/export';
import { fmtDate, money, number } from '../../lib/format';

/**
 * A4-style business document with company letterhead (from Settings).
 * Print with window.print() — the app chrome is hidden by @media print rules.
 * "Download PDF" writes the same content to a file: a column that renders JSX gives its plain text with `text(row)`,
 * `notes` and `sections` ([{ title, text }]) carry the free text.
 */
export default function PrintDocument({ docTitle, code, status, meta = [], party, partyLabel = 'Bill To', columns, items, totals = [], footer, notes, sections, children }) {
  const { data: company } = useApi('/settings');
  const { company: brand } = useAuth();
  const [busy, setBusy] = useState(false);
  const pdf = async () => {
    setBusy(true);
    try {
      await documentPDF({ company: company || {}, logo: brand?.logo || `${import.meta.env.BASE_URL}logo-192.png`, docTitle, code, status, meta, party: party?.props, partyLabel, columns, items, totals, notes, sections });
    } catch (e) {
      toast.error(`PDF failed: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="print-area relative mx-auto w-full max-w-4xl p-6 sm:p-10">
      <div className="no-print mb-4 flex justify-end"><Button variant="soft" size="sm" icon={FileDown} loading={busy} onClick={pdf}>Download PDF</Button></div>
      <div className="flex flex-col justify-between gap-6 border-b-2 border-brand-600 pb-6 sm:flex-row">
        <div className="flex gap-3">
          {brand?.logo
            ? <img src={brand.logo} alt={company?.companyName} className="size-14 shrink-0 object-contain" />
            : <img src={`${import.meta.env.BASE_URL}logo-192.png`} alt="Unizova" className="size-14 shrink-0 object-contain" />}
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{company?.companyName}</h2>
            <p className="text-xs text-slate-500">{company?.tagline}</p>
            <p className="mt-1 max-w-xs text-xs text-slate-500">{company?.address}</p>
            <p className="text-xs text-slate-500">{company?.phone} · {company?.email}</p>
            {(company?.gstin || company?.pan) && <p className="text-xs text-slate-500">{[company.gstin && `GSTIN: ${company.gstin}`, company.pan && `PAN: ${company.pan}`].filter(Boolean).join(' · ')}</p>}
          </div>
        </div>
        <div className="sm:text-right">
          <p className="text-2xl font-bold tracking-tight text-brand-700 uppercase">{docTitle}</p>
          <p className="mt-1 font-mono text-sm font-semibold">{code}</p>
          {status && <div className="mt-2"><StatusBadge value={status} /></div>}
        </div>
      </div>

      <div className="grid gap-6 py-6 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{partyLabel}</p>
          {party}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm sm:justify-self-end">
          {meta.filter(Boolean).map((m) => (
            <div key={m.label} className="contents">
              <dt className="text-slate-500">{m.label}</dt>
              <dd className="text-right font-medium">{m.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {items.length > 0 && <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800/50">
              <th className="px-3 py-2 text-left text-xs font-semibold text-slate-500">#</th>
              {columns.map((c) => <th key={c.key} className={`px-3 py-2 text-xs font-semibold text-slate-500 ${c.num ? 'text-right' : 'text-left'}`}>{c.label}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((it, i) => (
              <tr key={it._id || i}>
                <td className="px-3 py-2.5 text-slate-400">{i + 1}</td>
                {columns.map((c) => (
                  <td key={c.key} className={`px-3 py-2.5 ${c.num ? 'text-right tabular-nums' : ''}`}>
                    {c.render ? c.render(it) : c.money ? money(it[c.key], true) : c.num ? number(it[c.key]) : it[c.key] || '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}

      <div className="mt-4 flex justify-end">
        <dl className="w-full max-w-xs space-y-1.5 text-sm">
          {totals.filter(Boolean).map((t) => (
            <div key={t.label} className={`flex justify-between ${t.strong ? 'border-t-2 border-slate-900 pt-2 text-base font-bold dark:border-slate-200' : ''}`}>
              <dt className={t.strong ? '' : 'text-slate-500'}>{t.label}</dt>
              <dd className="tabular-nums">{t.value}</dd>
            </div>
          ))}
        </dl>
      </div>

      {children}

      <div className="mt-10 grid gap-8 border-t border-slate-200 pt-6 text-xs text-slate-500 sm:grid-cols-2 dark:border-slate-700">
        <div>
          {footer}
          {company?.bankDetails && <p className="mt-2"><b className="text-slate-700 dark:text-slate-300">Bank:</b> {company.bankDetails}</p>}
        </div>
        <div className="sm:text-right">
          <p className="mt-10">For <b className="text-slate-700 dark:text-slate-300">{company?.companyName}</b></p>
          <p className="mt-6">Authorised Signatory</p>
        </div>
      </div>
      <p className="mt-6 text-center text-[10px] text-slate-400">Generated on {fmtDate(new Date(), 'dd MMM yyyy, hh:mm a')}</p>
    </Card>
  );
}

export function PartyBlock({ name, lines = [] }) {
  return (
    <div className="text-sm">
      <p className="font-semibold text-slate-900 dark:text-white">{name}</p>
      {lines.filter(Boolean).map((l, i) => <p key={i} className="text-slate-500">{l}</p>)}
    </div>
  );
}
