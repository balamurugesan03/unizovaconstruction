/* Double-entry books, worked out live from bills, notes, payments, expenses, payroll, wages and vouchers.
   Nothing is stored twice, so the ledger can never disagree with the documents it comes from. */
import { Account, JournalEntry, Bill, Note, Payment, Expense, Payroll, Attendance, BankClear } from '../models/index.js';
import { round2 } from '../utils/helpers.js';
import { EXPENSE_CATEGORIES } from '../config/constants.js';

const CHART = [
  ['1001', 'Cash in Hand', 'Asset', 'Cash & Bank', 'cash', { isCash: true }],
  ['1002', 'Bank Account', 'Asset', 'Cash & Bank', 'bank', { isBank: true }],
  ['1003', 'Petty Cash', 'Asset', 'Cash & Bank', 'petty', { isCash: true }],
  ['1101', 'Accounts Receivable', 'Asset', 'Receivables', 'ar'],
  ['1102', 'Retention Receivable', 'Asset', 'Receivables', 'retRec'],
  ['1103', 'TDS Receivable', 'Asset', 'Receivables', 'tdsRec'],
  ['1104', 'Input GST', 'Asset', 'Receivables', 'gstIn'],
  ['1105', 'Advances to Vendors & Contractors', 'Asset', 'Advances', 'supAdv'],
  ['1106', 'Staff Advances', 'Asset', 'Advances', 'empAdv'],
  ['1107', 'Labour Advances', 'Asset', 'Advances', 'labAdv'],
  ['1201', 'Fixed Assets', 'Asset', 'Fixed Assets', 'fixed'],
  ['2001', 'Accounts Payable', 'Liability', 'Payables', 'ap'],
  ['2002', 'Retention Payable', 'Liability', 'Payables', 'retPay'],
  ['2003', 'TDS Payable', 'Liability', 'Taxes', 'tdsPay'],
  ['2004', 'Output GST', 'Liability', 'Taxes', 'gstOut'],
  ['2005', 'Client Advances', 'Liability', 'Payables', 'cliAdv'],
  ['2006', 'Wages Payable', 'Liability', 'Payables', 'wagesPay'],
  ['2007', 'Salaries Payable', 'Liability', 'Payables', 'salPay'],
  ['2008', 'PF, ESI & PT Payable', 'Liability', 'Taxes', 'statPay'],
  ['2009', 'Reimbursements Payable', 'Liability', 'Payables', 'reimb'],
  ['2101', 'Loans', 'Liability', 'Loans', 'loans'],
  ['3001', 'Capital Account', 'Equity', 'Capital', 'capital'],
  ['3002', 'Opening Balance Difference', 'Equity', 'Capital', 'openDiff'],
  ['4001', 'Contract Revenue', 'Income', 'Revenue', 'revenue'],
  ['4002', 'Other Income', 'Income', 'Other Income', 'otherInc'],
  ['5001', 'Material Purchases', 'Expense', 'Direct Costs', 'purchases'],
  ['5002', 'Subcontract Charges', 'Expense', 'Direct Costs', 'subcontract'],
  ['5003', 'Labour Wages', 'Expense', 'Direct Costs', 'labour'],
  ['5004', 'Staff Salaries', 'Expense', 'Indirect Expenses', 'salaries'],
  ['5005', 'Other Payments', 'Expense', 'Indirect Expenses', 'otherPay'],
];

/** The company's chart of accounts; the accounts the software posts to are created on first use. */
export async function chart() {
  let list = await Account.find().sort('code').lean();
  const cats = [...new Set([...EXPENSE_CATEGORIES, ...(await Expense.distinct('category'))])].filter(Boolean);
  const have = new Set(list.map((a) => a.key).filter(Boolean));
  const codes = new Set(list.map((a) => a.code));
  const free = (code) => {
    let n = Number(code);
    while (codes.has(String(n))) n += 1;
    codes.add(String(n));
    return String(n);
  };
  const missing = [
    ...CHART.filter((c) => !have.has(c[4])).map(([code, name, type, group, key, extra]) => ({ code: free(code), name, type, group, key, ...extra })),
    ...cats.filter((c) => !have.has(`exp:${c}`)).map((c) => ({ code: free('5101'), name: `${c} Expenses`.replace(/Expense Expenses$|Expenses Expenses$/, 'Expenses'), type: 'Expense', group: 'Site & Other Expenses', key: `exp:${c}` })),
  ];
  if (missing.length) {
    // Two people opening the books at the same moment: the second insert is ignored
    await Account.insertMany(missing, { ordered: false }).catch((e) => { if (e.code !== 11000) throw e; });
    list = await Account.find().sort('code').lean();
  }
  return list;
}

const party = (d) => d.client?.name || d.vendor?.name || d.subcontractor?.name || d.worker?.name || d.employee?.name || '';
const PARTY = ['client', 'vendor', 'subcontractor'].map((path) => ({ path, select: 'name' }));

/**
 * Every posting up to `to` (all time by default), oldest first.
 * Entry: { date, source, sourceId, code, narration, party, project, link, lines: [{ account: id, dr, cr }] }
 */
export async function entries({ to, project } = {}) {
  const accounts = await chart();
  const byKey = new Map(accounts.filter((a) => a.key).map((a) => [a.key, String(a._id)]));
  const ids = new Set(accounts.map((a) => String(a._id)));
  const K = (k) => byKey.get(k) || byKey.get('exp:Miscellaneous');
  const money = (acc, mode) => (acc && ids.has(String(acc)) ? String(acc) : K(mode === 'Cash' ? 'cash' : 'bank'));
  const until = (f) => (to ? { [f]: { $lte: to } } : {});
  const pf = project ? { project } : {};

  const [bills, notes, payments, expenses, rolls, wages, journals] = await Promise.all([
    Bill.find({ ...pf, ...until('billDate'), status: { $nin: ['Draft', 'Cancelled'] } }).select('-items').populate(PARTY).lean(),
    Note.find({ ...pf, ...until('date'), status: 'Issued' }).populate(PARTY).lean(),
    Payment.find({ ...pf, ...until('date') }).populate([...PARTY, { path: 'worker', select: 'name' }, { path: 'employee', select: 'name' }]).lean(),
    Expense.find({ ...pf, ...until('date'), approvalStatus: { $nin: ['Pending', 'Rejected'] } }).populate({ path: 'employee', select: 'name' }).lean(),
    project ? [] : Payroll.find({ status: { $in: ['Approved', 'Paid'] } }).lean(),
    Attendance.find({ ...pf, ...until('date'), wage: { $gt: 0 } }).select('date project wage payment').lean(),
    JournalEntry.find({ ...pf, ...until('date') }).lean(),
  ]);

  const out = [];
  const post = (e, lines) => {
    const l = lines.map(([account, dr = 0, cr = 0]) => ({ account, dr: round2(dr), cr: round2(cr) })).filter((x) => x.dr || x.cr);
    if (l.length) out.push({ ...e, lines: l });
  };

  for (const b of bills) {
    const e = { date: b.billDate, source: 'Bill', sourceId: b._id, code: b.code, party: party(b), project: b.project, narration: `${b.kind || 'Tax Invoice'}${b.partyInvoiceNo ? ` · ${b.partyInvoiceNo}` : ''}`, link: `/finance/bills/${b._id}` };
    const tds = b.tdsAmount || 0;
    const net = b.total - tds;
    const ret = b.retentionAmount || 0;
    const client = b.billType === 'Client';
    if (b.kind === 'Retention Release') post(e, client ? [[K('ar'), net], [K('tdsRec'), tds], [K('retRec'), 0, b.total]] : [[K('retPay'), b.total], [K('ap'), 0, net], [K('tdsPay'), 0, tds]]);
    else if (client) post(e, [[K('ar'), net], [K('retRec'), ret], [K('tdsRec'), tds], [K('revenue'), 0, b.subtotal], [K('gstOut'), 0, b.gstAmount]]);
    else post(e, [[K(b.billType === 'Vendor' ? 'purchases' : 'subcontract'), b.subtotal], [K('gstIn'), b.gstAmount], [K('ap'), 0, net], [K('retPay'), 0, ret], [K('tdsPay'), 0, tds]]);
  }

  for (const n of notes) {
    const e = { date: n.date, source: 'Note', sourceId: n._id, code: n.code, party: party(n), project: n.project, narration: `${n.noteType} note · ${n.reason}`, link: '/finance/notes' };
    const client = n.billType === 'Client';
    const [main, tax, side] = client ? ['revenue', 'gstOut', 'ar'] : [n.billType === 'Vendor' ? 'purchases' : 'subcontract', 'gstIn', 'ap'];
    // A credit note reverses income, a debit note reverses cost; the opposite kind adds to it
    const debitMain = n.noteType === 'Credit';
    post(e, debitMain
      ? [[K(main), n.subtotal], [K(tax), n.gstAmount], [K(side), 0, n.total]]
      : [[K(side), n.total], [K(main), 0, n.subtotal], [K(tax), 0, n.gstAmount]]);
  }

  const liveBills = new Set(bills.map((b) => String(b._id)));
  const forAttendance = new Set(wages.filter((w) => w.payment).map((w) => String(w.payment)));
  const forPayroll = new Set(rolls.flatMap((r) => r.lines.map((l) => String(l.payment || ''))));
  for (const p of payments) {
    const e = { date: p.date, source: 'Payment', sourceId: p._id, code: p.code, party: party(p), project: p.project, narration: [p.category, p.reference, p.notes].filter(Boolean).join(' · '), link: '/finance/payments' };
    const cash = money(p.account, p.mode);
    const billed = p.bill && liveBills.has(String(p.bill._id || p.bill));
    if (p.direction === 'In') {
      post(e, [[cash, p.amount], [K(p.category === 'Other Income' && !billed ? 'otherInc' : billed ? 'ar' : 'cliAdv'), 0, p.amount]]);
    } else if (p.category === 'Labour Wages') {
      const adj = p.advanceAdjusted || 0;
      post(e, [[K(forAttendance.has(String(p._id)) ? 'wagesPay' : 'labour'), p.amount + adj], [K('labAdv'), 0, adj], [cash, 0, p.amount]]);
    } else {
      const against = { 'Labour Advance': 'labAdv', 'Salary Advance': 'empAdv', Salary: forPayroll.has(String(p._id)) ? 'salPay' : 'salaries', 'Vendor Payment': 'supAdv', 'Contractor Payment': 'supAdv' }[p.category] || 'otherPay';
      post(e, [[K(billed ? 'ap' : against), p.amount], [cash, 0, p.amount]]);
    }
  }

  for (const x of expenses) {
    const e = { date: x.date, source: 'Expense', sourceId: x._id, code: x.code, party: x.employee?.name || x.paidTo || '', project: x.project, narration: x.description, link: '/finance/expenses' };
    post(e, [[K(`exp:${x.category}`), x.amount], [x.reimbursable ? K('reimb') : money(x.account, x.mode), 0, x.amount]]);
    if (x.reimbursable && x.reimbursedAt && (!to || x.reimbursedAt <= to)) {
      post({ ...e, date: x.reimbursedAt, source: 'Reimbursement', narration: `Reimbursed · ${x.description}` }, [[K('reimb'), x.amount], [money(x.account, x.reimburseMode), 0, x.amount]]);
    }
  }

  for (const r of rolls) {
    const [y, m] = r.month.split('-').map(Number);
    const date = new Date(Date.UTC(y, m, 0));
    if (to && date > to) continue;
    const sum = (k) => r.lines.reduce((s, l) => s + (l[k] || 0), 0);
    post({ date, source: 'Payroll', sourceId: r._id, code: r.code, party: '', narration: `Salaries for ${r.month}`, link: `/hr/payroll/${r._id}` },
      [[K('salaries'), r.gross - sum('otherDeduction')], [K('salPay'), 0, r.net], [K('statPay'), 0, sum('pf') + sum('esi') + sum('pt')], [K('empAdv'), 0, sum('advance')]]);
  }

  // Wages earned, one entry per day and project
  const days = new Map();
  for (const w of wages) {
    const k = `${w.date.toISOString().slice(0, 10)}|${w.project}`;
    const d = days.get(k) || { date: w.date, project: w.project, sum: 0, count: 0 };
    d.sum += w.wage;
    d.count += 1;
    days.set(k, d);
  }
  for (const [k, d] of days) post({ date: d.date, source: 'Wages', sourceId: k, code: 'Muster', party: '', project: d.project, narration: `Wages of ${d.count} worker(s)`, link: '/workforce/attendance' }, [[K('labour'), d.sum], [K('wagesPay'), 0, d.sum]]);

  for (const j of journals) {
    post({ date: j.date, source: j.voucherType, sourceId: j._id, code: j.code, party: '', project: j.project, narration: j.narration, link: '/accounts/journals' }, j.lines.map((l) => [String(l.account), l.debit, l.credit]));
  }

  out.sort((a, b) => a.date - b.date);
  return { accounts, entries: out };
}

const signed = (a) => (a.openingSide === 'Cr' ? -1 : 1) * (a.openingBalance || 0);
const isIncomeStatement = (a) => ['Income', 'Expense'].includes(a.type);

/** Balance (debit positive) of every account: opening, movement in the period, closing. */
export async function balances({ from, to, project } = {}) {
  const { accounts, entries: list } = await entries({ to, project });
  const map = new Map(accounts.map((a) => [String(a._id), { account: a, opening: project ? 0 : signed(a), dr: 0, cr: 0 }]));
  if (!project) {
    // Opening balances typed in for some accounts only: the rest goes to Opening Balance Difference
    const diff = map.get(String(accounts.find((a) => a.key === 'openDiff')._id));
    diff.opening = round2(diff.opening - accounts.reduce((s, a) => s + signed(a), 0));
  }
  for (const e of list) {
    for (const l of e.lines) {
      const b = map.get(l.account);
      if (!b) continue;
      if (from && e.date < from) b.opening += l.dr - l.cr;
      else {
        b.dr += l.dr;
        b.cr += l.cr;
      }
    }
  }
  return [...map.values()].map((b) => ({ ...b, opening: round2(b.opening), dr: round2(b.dr), cr: round2(b.cr), closing: round2(b.opening + b.dr - b.cr) }));
}

/** Profit & loss for the period: income and cost accounts with the net result. */
export async function profitLoss(range) {
  const rows = (await balances(range)).filter((b) => isIncomeStatement(b.account));
  const pick = (type, sign) => rows.filter((b) => b.account.type === type)
    // Only the movement of the period counts (plus a typed-in opening balance when no start date is given)
    .map((b) => ({ account: b.account, amount: round2(sign * (b.dr - b.cr + (range.from ? 0 : b.opening))) })).filter((r) => r.amount);
  const income = pick('Income', -1);
  const expense = pick('Expense', 1);
  const total = (l) => round2(l.reduce((s, r) => s + r.amount, 0));
  const direct = expense.filter((r) => r.account.group !== 'Indirect Expenses');
  return { income, expense, totalIncome: total(income), totalExpense: total(expense), grossProfit: round2(total(income) - total(direct)), netProfit: round2(total(income) - total(expense)) };
}

/** Balance sheet on a date. Profit to date is shown under equity, so both sides agree. */
export async function balanceSheet(to) {
  const rows = await balances({ to });
  const side = (type, sign) => rows.filter((b) => b.account.type === type).map((b) => ({ account: b.account, amount: round2(sign * b.closing) })).filter((r) => r.amount);
  const assets = side('Asset', 1);
  const liabilities = side('Liability', -1);
  const equity = side('Equity', -1);
  const profit = round2(-rows.filter((b) => isIncomeStatement(b.account)).reduce((s, b) => s + b.closing, 0));
  const total = (l) => round2(l.reduce((s, r) => s + r.amount, 0));
  return { assets, liabilities, equity, profit, totalAssets: total(assets), totalLiabilities: round2(total(liabilities) + total(equity) + profit) };
}

/** One account (or several) line by line with a running balance, debit positive. */
export async function accountLedger(accountIds, { from, to, project } = {}) {
  const { accounts, entries: list } = await entries({ to, project });
  const want = new Set(accountIds.map(String));
  const names = new Map(accounts.map((a) => [String(a._id), a.name]));
  const diffKey = accounts.find((a) => a.key === 'openDiff');
  let bal = project ? 0 : accounts.filter((a) => want.has(String(a._id))).reduce((s, a) => s + signed(a), 0);
  if (!project && want.has(String(diffKey._id))) bal -= accounts.reduce((s, a) => s + signed(a), 0);
  const rows = [];
  let opening = bal;
  for (const e of list) {
    const mine = e.lines.filter((l) => want.has(l.account));
    if (!mine.length) continue;
    const dr = mine.reduce((s, l) => s + l.dr, 0);
    const cr = mine.reduce((s, l) => s + l.cr, 0);
    bal += dr - cr;
    if (from && e.date < from) {
      opening = bal;
      continue;
    }
    const others = [...new Set(e.lines.filter((l) => !want.has(l.account)).map((l) => names.get(l.account)))];
    const { lines, ...head } = e;
    rows.push({ ...head, account: mine.map((l) => names.get(l.account)).join(', '), against: others.join(', ') || 'Transfer', dr: round2(dr), cr: round2(cr), balance: round2(bal) });
  }
  return { opening: round2(opening), rows, closing: round2(bal) };
}

export const cashAccounts = (accounts, kind) => accounts.filter((a) => (kind === 'cash' ? a.isCash : kind === 'bank' ? a.isBank : a.isCash || a.isBank));

/** Bank book with the date each entry cleared at the bank, and the balance the bank should show. */
export async function reconciliation(accountId, to) {
  const { opening, rows, closing } = await accountLedger([accountId], { to });
  const cleared = new Map((await BankClear.find({ account: accountId }).lean()).map((c) => [c.sourceId, c.clearedOn]));
  const items = rows.map((r) => {
    const key = `${r.source}:${r.sourceId}`;
    const on = cleared.get(key);
    return { ...r, key, clearedOn: on && (!to || on <= to) ? on : null };
  });
  const open = items.filter((i) => !i.clearedOn);
  const uncreditedDeposits = round2(open.reduce((s, i) => s + i.dr, 0));
  const unpresentedPayments = round2(open.reduce((s, i) => s + i.cr, 0));
  return { opening, items: items.reverse(), bookBalance: closing, uncreditedDeposits, unpresentedPayments, bankBalance: round2(closing - uncreditedDeposits + unpresentedPayments) };
}
