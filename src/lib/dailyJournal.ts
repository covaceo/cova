import {readWorkspaceAux,saveWorkspaceAux,workspaceAuxKey} from './workspaceAux';
import { validJournalDate } from './manualTrades';
import type { Trade } from './risk';
import { tradeAccountKey } from './tradovateHistory';
export function journalTradeAccount(trades: readonly Trade[], tradeId: string | null) {
  if (!tradeId) return undefined;
  const rows = trades.filter(row => row.id === tradeId);
  return rows.length === 1 ? tradeAccountKey(rows[0]) : undefined;
}
export function canAttachJournalTrade(trades: readonly Trade[], account: string, tradeId?: string | null) {
  if (tradeId == null) return true;
  const actual = journalTradeAccount(trades,tradeId);
  return !!actual && (account === 'all' || actual === account);
}
// The editor may still be mounted on the previous render, or another tab may
// have replaced the ledger before this tab receives a storage event.
export function canSaveJournalTrade(trades: readonly Trade[], account: string, ledgerKey: string | null,
  tradeId?: string | null, pickedAccount?: string) {
  if (tradeId == null) return true;
  if (!ledgerKey || !pickedAccount || pickedAccount === 'all' || (account !== 'all' && account !== pickedAccount)
      || !canAttachJournalTrade(trades,pickedAccount,tradeId)) return false;
  try {
    const stored = JSON.parse(localStorage.getItem(ledgerKey) ?? 'null');
    return Array.isArray(stored?.trades) && canAttachJournalTrade(stored.trades,pickedAccount,tradeId);
  } catch { return false; }
}
export type DailyJournalEntry = { note: string; tradeId: string | null };
const key = (owner: string, account: string) => `cova-daily-journal-v1:${encodeURIComponent(account)}:${encodeURIComponent(owner.trim().toLowerCase())}`;

// All-accounts entries have no account field. An ID must identify the same
// single account on both sides of a replacement, even for cross-day links.
function uniqueTradeAccounts(trades: readonly Trade[]) {
  const accounts = new Map<string, string | null>();
  for (const row of trades) accounts.set(row.id, accounts.has(row.id) ? null : tradeAccountKey(row));
  return accounts;
}
export function replacementJournalChange(owner: string, previous: readonly Trade[], next: readonly Trade[]) {
  // Use the same active store as readDailyJournalEntry. Don't fall back to a
  // migration original on a failed read or rewrite a corrupt collection.
  const auxKey = workspaceAuxKey(owner), aux = localStorage.getItem(auxKey);
  const storageKey = aux === null ? key(owner, 'all') : auxKey;
  const before = aux ?? localStorage.getItem(storageKey);
  if (before === null) return null;
  const data = JSON.parse(before);
  if (aux !== null && !(data?.version === 1 && data.notes && data.names && data.cash)) throw Error('Invalid journal cache.');
  const notes = aux === null ? data : data.notes.all;
  if (notes === undefined) return null;
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) throw Error('Invalid journal entries.');
  const oldAccounts = uniqueTradeAccounts(previous), newAccounts = uniqueTradeAccounts(next);
  let changed = false;
  for (const entry of Object.values<DailyJournalEntry | string>(notes)) {
    if (!entry || typeof entry !== 'object' || typeof entry.tradeId !== 'string') continue;
    const account = oldAccounts.get(entry.tradeId);
    if (account && account === newAccounts.get(entry.tradeId)) continue;
    entry.tradeId = null;
    changed = true;
  }
  return changed ? {key: storageKey, before, after: JSON.stringify(data)} : null;
}

const empty = (): DailyJournalEntry => ({ note: '', tradeId: null });
export function normalizeDailyEntry(value: unknown): DailyJournalEntry {
  if (typeof value === 'string') return { note: value.slice(0, 2000), tradeId: null };
  if (!value || typeof value !== 'object') return empty();
  const entry = value as Partial<DailyJournalEntry>;
  return { note: typeof entry.note === 'string' ? entry.note.slice(0, 2000) : '', tradeId: typeof entry.tradeId === 'string' && entry.tradeId.length <= 240 ? entry.tradeId : null };
}
export function readDailyJournalEntry(owner: string, account: string, date: string): DailyJournalEntry {
  if (!owner || !account || !validJournalDate(date)) return empty();
  const aux=readWorkspaceAux(owner);if(aux)return normalizeDailyEntry(aux.notes[account]?.[date]);
  try { return normalizeDailyEntry(JSON.parse(localStorage.getItem(key(owner, account)) || '{}')?.[date]); } catch { return empty(); }
}
export function readDailyJournal(owner: string, account: string, date: string): string {
  return readDailyJournalEntry(owner, account, date).note;
}
export function saveDailyJournal(owner: string, account: string, date: string, note: string, tradeId?: string | null): boolean {
  if (!owner || !account || !validJournalDate(date) || note.length > 2000 || (tradeId != null && (!tradeId.trim() || tradeId.length > 240))) return false;
  try {
    const aux=readWorkspaceAux(owner);if(aux){const notes=aux.notes[account]||={};const linkedId=tradeId===undefined?normalizeDailyEntry(notes[date]).tradeId:tradeId;if(note.trim()||linkedId)notes[date]={note,tradeId:linkedId};else delete notes[date];saveWorkspaceAux(owner,aux);return true;}
    const raw = JSON.parse(localStorage.getItem(key(owner, account)) || '{}');
    const notes = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const linkedId = tradeId === undefined ? normalizeDailyEntry(notes[date]).tradeId : tradeId;
    if (note.trim() || linkedId) notes[date] = { note, tradeId: linkedId };
    else delete notes[date];
    localStorage.setItem(key(owner, account), JSON.stringify(notes));
    return true;
  } catch { return false; }
}