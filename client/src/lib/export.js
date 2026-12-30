import { toast } from 'sonner';
import { fmtDate, get, number, currencySymbol } from './format';

/* Excel, CSV, PDF and print for any table: { title, subtitle, filename, columns: [{ key, label, type }], rows, totals } */

const NUMERIC = ['currency', 'number', 'percent', 'progress'];
const isNum = (c) => NUMERIC.includes(c.type) || c.align === 'right' || c.num;

/** The plain value behind a table cell (columns may give their own `exportValue`). */
export function cellValue(col, row) {
  const v = col.exportValue ? col.exportValue(row) : get(row, col.key);
  if (v == null || v === '') return '';
  if (col.type === 'date' || v instanceof Date) return fmtDate(v);
  if (Array.isArray(v)) return v.some((x) => x && typeof x === 'object' && !(x.name || x.title)) ? v.length : v.map((x) => (typeof x === 'object' ? x?.name || x?.title : x)).join(', ');
  if (typeof v === 'object') return [v.code, v.name || v.title].filter(Boolean).join(' · ');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (NUMERIC.includes(col.type)) return Number(v) || 0;
  return typeof v === 'number' ? v : String(v);
}
const shown = (col, v) => (typeof v === 'number' ? (col.type === 'currency' ? v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : number(v)) : v);
const stamp = () => new Date().toISOString().slice(0, 10);
const totalRow = (columns, totals) => columns.map((c, i) => (c.key in totals ? totals[c.key] : i === 0 ? 'Total' : ''));
const hasTotals = (t) => t && Object.keys(t).length > 0;

function save(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/* A value that starts with = + - @ would run as a formula when the file is opened */
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function toCSV({ columns, rows, totals, filename }) {
  const esc = (v) => `"${String(safe(v) ?? '').replace(/"/g, '""')}"`;
  const lines = [columns.map((c) => esc(c.label)), ...rows.map((r) => columns.map((c) => esc(cellValue(c, r))))];
  if (hasTotals(totals)) lines.push(totalRow(columns, totals).map(esc));
  save(new Blob([`\ufeff${lines.map((l) => l.join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8' }), `${filename}-${stamp()}.csv`);
}

export async function toExcel({ title, columns, rows, totals, filename }) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const cell = (c, v, extra) => (v === '' || v == null ? null : typeof v === 'number' ? { value: v, type: Number, format: c.type === 'currency' ? '#,##0.00' : '#,##0.##', ...extra } : { value: safe(String(v)), type: String, ...extra });
  const data = [
    columns.map((c) => ({ value: c.label || ' ', type: String, fontWeight: 'bold', backgroundColor: '#E2E8F0' })),
    ...rows.map((r) => columns.map((c) => cell(c, cellValue(c, r)))),
  ];
  if (hasTotals(totals)) data.push(totalRow(columns, totals).map((v, i) => cell(columns[i], v, { fontWeight: 'bold' })));
  const width = (c) => Math.min(Math.max(c.label.length + 2, ...rows.slice(0, 200).map((r) => String(cellValue(c, r)).length + 2), 10), 45);
  await writeExcelFile(data, { columns: columns.map((c) => ({ width: width(c) })), sheet: title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), stickyRowsCount: 1 }).toFile(`${filename}-${stamp()}.xlsx`);
}

/* The built-in PDF fonts only have Latin letters: ₹ and dashes are replaced, other scripts go through the print dialog */
const pdfText = (v) => String(v ?? '').replace(/₹\s?/g, 'Rs. ').replace(/[−–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/→/g, '->').replace(/[★•]/g, '*').replace(/[\u00a0\u202f]/g, ' ');
const LATIN = /^[\x00-\xff]*$/; // eslint-disable-line no-control-regex
const needsPrint = (texts) => texts.some((t) => !LATIN.test(pdfText(t)));
const viaPrint = () => toast.info('This has letters the PDF writer does not support. Choose "Save as PDF" in the print window.');

async function pdfLib() {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  return { jsPDF, autoTable };
}
function footer(doc, left) {
  const n = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i).setFontSize(8).setTextColor(130).setFont('helvetica', 'normal');
    doc.text(pdfText(left), 40, h - 20);
    doc.text(`Page ${i} of ${n}`, w - 40, h - 20, { align: 'right' });
  }
}

export async function toPDF(t) {
  const { title, subtitle, columns, rows, totals, filename, company } = t;
  const body = rows.map((r) => columns.map((c) => shown(c, cellValue(c, r))));
  const foot = hasTotals(totals) ? [totalRow(columns, totals).map((v, i) => shown(columns[i], v))] : undefined;
  if (needsPrint([title, company, ...columns.map((c) => c.label), ...body.flat()])) {
    viaPrint();
    return printTable(t);
  }
  const { jsPDF, autoTable } = await pdfLib();
  const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  if (company) doc.setFontSize(10).setTextColor(110).text(pdfText(company), 40, 36);
  doc.setFontSize(15).setTextColor(20).text(pdfText(title), 40, 56);
  if (subtitle) doc.setFontSize(9).setTextColor(110).text(pdfText(subtitle), 40, 71);
  autoTable(doc, {
    startY: 82, margin: { left: 40, right: 40, bottom: 36 },
    head: [columns.map((c) => pdfText(c.label))], body: body.map((r) => r.map(pdfText)), foot: foot?.map((r) => r.map(pdfText)), showFoot: 'lastPage',
    styles: { fontSize: columns.length > 9 ? 7 : 8, cellPadding: 4, overflow: 'linebreak' },
    headStyles: { fillColor: [22, 101, 52] }, footStyles: { fillColor: [226, 232, 240], textColor: 20 },
    columnStyles: Object.fromEntries(columns.map((c, i) => [i, { halign: isNum(c) ? 'right' : 'left' }])),
    didParseCell: (d) => {
      if (d.section !== 'body' && isNum(columns[d.column.index])) d.cell.styles.halign = 'right';
      if (d.section === 'body' && rows[d.row.index]?.bold) d.cell.styles.fontStyle = 'bold';
    },
  });
  footer(doc, `Generated ${fmtDate(new Date(), 'dd MMM yyyy, hh:mm a')}`);
  doc.save(`${filename}-${stamp()}.pdf`);
}

export function printTable({ title, subtitle, columns, rows, totals, company }) {
  const e = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const tr = (cells, tag = 'td') => `<tr>${cells.map((v, i) => `<${tag}${isNum(columns[i]) ? ' class="n"' : ''}>${e(v)}</${tag}>`).join('')}</tr>`;
  const html = `<!doctype html><meta charset="utf-8"><title>${e(title)}</title><style>
    body{font:12px system-ui,"Segoe UI",sans-serif;color:#111;margin:0}h1{font-size:18px;margin:2px 0}p{margin:0 0 10px;color:#555}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9}
    .n{text-align:right}tfoot td,.b td{font-weight:700}thead{display:table-header-group}@page{size:${columns.length > 6 ? 'landscape' : 'portrait'};margin:12mm}</style>
    <p>${e(company)}</p><h1>${e(title)}</h1><p>${e(subtitle)}</p><table><thead>${tr(columns.map((c) => c.label), 'th')}</thead><tbody>${rows.map((r) => tr(columns.map((c) => shown(c, cellValue(c, r)))).replace('<tr>', r.bold ? '<tr class="b">' : '<tr>')).join('')}</tbody>
    ${hasTotals(totals) ? `<tfoot>${tr(totalRow(columns, totals).map((v, i) => shown(columns[i], v)))}</tfoot>` : ''}</table>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;width:0;height:0;border:0';
  f.srcdoc = html;
  f.onload = () => {
    f.contentWindow.focus();
    f.contentWindow.print();
    setTimeout(() => f.remove(), 60_000);
  };
  document.body.appendChild(f);
}

const EXPORTERS = { excel: toExcel, csv: toCSV, pdf: toPDF, print: printTable };
export async function exportTable(format, table) {
  if (!table.rows.length) return toast.info('There is nothing to export');
  try {
    await EXPORTERS[format](table);
  } catch (e) {
    toast.error(`Export failed: ${e.message}`);
  }
}

async function logoData(url) {
  if (!url) return null;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    const k = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.max(1, img.naturalWidth * k);
    c.height = Math.max(1, img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return { data: c.toDataURL('image/png'), ratio: c.width / c.height };
  } catch {
    return null;
  }
}

/** Business document (invoice, order, quotation, report) as a PDF file. */
export async function documentPDF({ company = {}, logo, docTitle, code, status, meta = [], party, partyLabel, columns, items, totals = [], sections = [], notes }) {
  const text = (c, it) => (c.text ? c.text(it) : c.money ? Number(it[c.key] || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : c.num ? number(it[c.key]) : it[c.key] ?? '');
  const body = items.map((it, i) => [String(i + 1), ...columns.map((c) => text(c, it))]);
  const lines = [party?.name, ...(party?.lines || [])].filter(Boolean);
  const m = meta.filter((x) => x && ['string', 'number'].includes(typeof x.value));
  const tot = totals.filter(Boolean);
  if (needsPrint([company.companyName, company.address, ...lines, ...body.flat(), ...m.map((x) => x.value), notes, company.bankDetails, ...sections.flatMap((s) => [s.title, s.text])])) {
    viaPrint();
    return window.print();
  }
  const { jsPDF, autoTable } = await pdfLib();
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const say = (t, x, y, o = {}) => doc.setFont('helvetica', o.bold ? 'bold' : 'normal').setFontSize(o.size || 9).setTextColor(o.color ?? 60).text(t, x, y, { align: o.align });
  const img = await logoData(logo);
  let x = 40;
  if (img) {
    const h = 46;
    const w = Math.min(h * img.ratio, 110);
    doc.addImage(img.data, 'PNG', 40, 34, w, w / img.ratio);
    x += w + 12;
  }
  say(pdfText(company.companyName), x, 46, { bold: true, size: 13, color: 20 });
  const head = [...doc.setFontSize(8).splitTextToSize(pdfText(company.address), 240), [company.phone, company.email].filter(Boolean).join(' | '), [company.gstin && `GSTIN: ${company.gstin}`, company.pan && `PAN: ${company.pan}`].filter(Boolean).join('  ')].filter(Boolean);
  head.forEach((l, i) => say(pdfText(l), x, 59 + i * 11, { size: 8 }));
  say(pdfText(docTitle).toUpperCase(), W - 40, 48, { bold: true, size: 15, color: 20, align: 'right' });
  say(pdfText([code, status].filter(Boolean).join('  |  ')), W - 40, 63, { size: 10, align: 'right' });
  let y = Math.max(92, 66 + head.length * 11);
  doc.setDrawColor(22, 101, 52).setLineWidth(1.5).line(40, y, W - 40, y);
  y += 18;
  say(pdfText(partyLabel || 'To').toUpperCase(), 40, y, { size: 7.5, color: 130 });
  const partyLines = lines.flatMap((l) => doc.setFontSize(9).splitTextToSize(pdfText(l), 250));
  partyLines.forEach((l, i) => say(l, 40, y + 13 + i * 12, { bold: i === 0, color: i ? 60 : 20 }));
  m.forEach((r, i) => {
    say(pdfText(r.label), W - 230, y + i * 13);
    say(doc.setFontSize(9).splitTextToSize(pdfText(r.value), 130)[0] || '', W - 40, y + i * 13, { bold: true, align: 'right' });
  });
  y += Math.max(partyLines.length * 12 + 13, m.length * 13) + 8;
  const num = (i) => i > 0 && columns[i - 1].num;
  if (columns.length && items.length) {
    autoTable(doc, {
      startY: y, margin: { left: 40, right: 40, bottom: 40 }, head: [['#', ...columns.map((c) => pdfText(c.label))]], body: body.map((r) => r.map(pdfText)),
      styles: { fontSize: 8.5, cellPadding: 5 }, headStyles: { fillColor: [22, 101, 52] },
      didParseCell: (d) => { if (num(d.column.index)) d.cell.styles.halign = 'right'; },
    });
    y = doc.lastAutoTable.finalY + 16;
  }
  const room = (h) => {
    if (y + h > H - 40) {
      doc.addPage();
      y = 50;
    }
  };
  if (tot.length) {
    room(tot.length * 15 + 10);
    for (const t of tot) {
      if (t.strong) doc.setDrawColor(60).setLineWidth(0.7).line(W - 240, y - 10, W - 40, y - 10);
      say(pdfText(t.label), W - 240, y, { bold: t.strong, size: t.strong ? 11 : 9, color: t.strong ? 20 : 90 });
      say(pdfText(t.value), W - 40, y, { bold: t.strong, size: t.strong ? 11 : 9, color: 20, align: 'right' });
      y += t.strong ? 18 : 14;
    }
  }
  const para = (title, value) => {
    if (!value) return;
    room(30);
    y += 8;
    say(pdfText(title), 40, y, { bold: true, color: 20 });
    y += 13;
    for (const l of doc.setFont('helvetica', 'normal').setFontSize(9).splitTextToSize(pdfText(value), W - 80)) {
      room(12);
      say(l, 40, y);
      y += 12;
    }
  };
  sections.forEach((s) => para(s.title, s.text));
  para('Notes & terms', notes);
  para('Bank details', company.bankDetails);
  room(70);
  y += 44;
  say(pdfText(`For ${company.companyName || ''}`), W - 40, y, { align: 'right' });
  say('Authorised signatory', W - 40, y + 14, { size: 8, align: 'right' });
  footer(doc, `Generated ${fmtDate(new Date(), 'dd MMM yyyy, hh:mm a')}`);
  doc.save(`${String(code || docTitle).replace(/[^\w-]+/g, '-')}.pdf`);
}
export { currencySymbol };
