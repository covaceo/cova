import { rowMoneyText } from './journalAccuracy';
import { rMultiple, type Trade } from './risk';

export const ledgerColumns = [
  ['market','Market'], ['side','Side'], ['pnl','Reported P&L'], ['date','Date'], ['setup','Setup'],
  ['contracts','Qty'], ['entry','Entry'], ['exit','Exit'], ['r','R multiple'],
] as const;
export type LedgerField = typeof ledgerColumns[number][0];
export type LedgerSort = { field: LedgerField; direction: 1 | -1 };
const prices = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 });
const dates = new Intl.DateTimeFormat('en-US', { month:'short', day:'2-digit', year:'numeric', timeZone:'UTC' });
const finite = (n: unknown) => typeof n === 'number' && Number.isFinite(n) ? n : null;
export function ledgerValue(trade: Trade, field: LedgerField) {
  if (field === 'r') return rMultiple(trade);
  if (field === 'pnl') return finite(trade.pnl);
  if (field === 'entry' || field === 'exit') {
    // The import model also uses zero when the raw price was omitted. Only
    // explicitly entered manual prices provide evidence of an actual zero.
    return trade[field] === 0 && !trade.manual ? null : finite(trade[field]);
  }
  if (field === 'contracts') return finite(trade.contracts);
  return trade[field] || null;
}
export function ledgerDisplay(trade: Trade, field: LedgerField) {
  const value = ledgerValue(trade, field);
  if (value == null) return '—';
  if (field === 'pnl') {
    const money = rowMoneyText(trade, trade.pnl);
    return trade.pnl > 0 && !money.startsWith('Unavailable') ? '+' + money : money;
  }
  if (field === 'date') {
    const d = new Date(`${trade.date}T12:00:00Z`);
    return Number.isFinite(+d) ? dates.format(d) : trade.date;
  }
  if (field === 'entry' || field === 'exit') return prices.format(Number(value));
  if (field === 'r') return Number(value).toFixed(2);
  return String(value);
}
export function orderLedger(trades: readonly Trade[], sort: LedgerSort | null) {
  // analyze() already orders the supplied range chronologically.
  const list = [...trades].reverse();
  if (!sort) return list;
  return list.sort((a,b) => {
    const x = ledgerValue(a,sort.field), y = ledgerValue(b,sort.field);
    if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1;
    return sort.direction * (typeof x === 'number' && typeof y === 'number' ? x-y : String(x).localeCompare(String(y)));
  });
}
export function ledgerSource(trade: Trade) { return trade.source?.provider ?? (trade.manual ? 'Manual' : trade.id.startsWith('demo-') ? 'Sample' : 'CSV'); }

// Escape user-controlled text separately from typed numeric values. Never export notes or account identifiers.
export function ledgerCsv(rows: readonly Trade[]) {
  const encode = (v: string | number | null) => {
    const s = typeof v === 'string' && /^(?:[\t\r\n]|\s*[=+@-])/u.test(v) ? "'" + v : String(v ?? '');
    return `"${s.replace(/"/g,'""')}"`;
  };
  const records = rows.map(t => {
    const usd = rowMoneyText(t, 0).startsWith('$');
    const currency = usd ? 'USD' : t.source?.provider === 'Rithmic' ? t.source.currency : 'Unknown';
    return [...ledgerColumns.map(([field]) => ledgerValue(t,field)),ledgerSource(t),currency];
  });
  return [[...ledgerColumns.map(([,label]) => label),'Source','Currency'], ...records].map(row => row.map(encode).join(',')).join('\r\n') + '\r\n';
}
export function downloadLedger(rows: readonly Trade[]) {
  if (!rows.length) return;
  const url = URL.createObjectURL(new Blob([ledgerCsv(rows)], {type:'text/csv;charset=utf-8'}));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = 'cova-trades.csv'; document.body.append(anchor);
  try { anchor.click(); } finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
