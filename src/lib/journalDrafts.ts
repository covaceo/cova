import type { Trade } from './risk';
import type { DailyJournalEntry } from './dailyJournal';
import { getActiveStorageIdentity } from './storageScope';
import { tradeAccountKey } from './tradovateHistory';
import { validTrade } from './workspaceValidation';

// Browser-only drafts, scoped to owner/editor and isolated by browser tab.
// They are never workspace records or verification evidence.
// sessionStorage survives refresh and gives duplicated/new tabs independent copies.
// localStorage retains the existing last-draft recovery copy for a new tab.
const prefix = 'cova-journal-draft-v1:';
const recoveryPrefix = 'cova-account-removal-recovery-v1:';
const versionPrefix = 'cova-journal-draft-epochs-v1:';
export const UNKNOWN_DRAFT_EPOCH = '!unavailable';
export const JOURNAL_DRAFT_REMOVAL = 'cova:journal-draft-removal';
type Epochs = Record<string, string>;
let cache: {raw: string | null; epochs: Epochs} = {raw:null, epochs:{}};
function parseEpochs(raw: string | null): Epochs {
  if (raw === cache.raw) return cache.epochs;
  const epochs = raw === null ? {} : JSON.parse(raw);
  if (!epochs || typeof epochs !== 'object' || Array.isArray(epochs) ||
      !Object.entries(epochs).every(([k,v]) => /^(daily|trade):/.test(k) && typeof v === 'string' && /^[1-9]\d*$/.test(v)))
    throw Error('Invalid journal draft generations');
  cache = {raw,epochs};
  return epochs;
}
const ownerKey = (owner: string) => encodeURIComponent(owner.trim().toLowerCase());
export const draftEpochKey = (owner: string) => versionPrefix + ownerKey(owner);
// Four fields cannot alias an older owner/id key. Never infer its account from today's ledger.
export const tradeNoteDraftScope = (owner: string, account: string, id: string) => JSON.stringify(['trade',owner,account,id]);
function address(scope: string) {
  const tuple = JSON.parse(scope);
  if (!Array.isArray(tuple) || !tuple.every(v => typeof v === 'string')) throw Error('Invalid draft scope');
  // Reuse the account removal generation even when the trade is no longer in the ledger.
  if (tuple.length === 4 && tuple[0] === 'trade' && tuple[1].trim() && tuple[2] && tuple[3])
    return {owner: ownerKey(tuple[1]), group: 'daily:' + tuple[2], account: tuple[2], tradeId: tuple[3]};
  if (tuple.length !== 3) throw Error('Invalid draft scope');
  const [kind, identity, id] = tuple, binding = kind === 'daily' ? JSON.parse(identity) : [identity,id];
  if (!Array.isArray(binding) || binding.length !== 2) throw Error('Invalid draft binding');
  const [owner, target] = binding;
  if ((kind !== 'daily' && kind !== 'trade') || typeof owner !== 'string' || !owner.trim() || typeof target !== 'string') throw Error('Invalid draft scope');
  return {owner: ownerKey(owner), group: kind + ':' + target, account: kind === 'daily' ? target : undefined};
}
const key = (scope: string, owner: string, epoch: string) => prefix + encodeURIComponent(scope) + ':' + (epoch ? epoch + ':' : '') + owner;

// The shipped draft contains only owner + ID. A unique match in the full ledger
// permits an unassigned, read-only preview, never an automatic migration.
export function readUnassignedTradeDraft(owner: string, trade: Trade): string | null {
  try {
    const identity = ownerKey(owner);
    if (!identity || getActiveStorageIdentity() !== identity) return null;
    const legacy = key(JSON.stringify(['trade',owner,trade.id]), identity, '');
    // Respect this tab's private copy (including explicit discard). Don't adopt,
    // overwrite or delete either copy, even after saving a qualified note.
    const raw = sessionStorage.getItem(legacy) ?? localStorage.getItem(legacy);
    if (!raw) return null;
    const text = JSON.parse(raw);
    if (typeof text !== 'string' || !text.trim() || text === trade.notes) return null;
    const ledger = 'cova-react-risk-os-v2:' + identity;
    const saved = localStorage.getItem(ledger);
    if (!saved) return null;
    const rows = JSON.parse(saved).trades;
    if (!Array.isArray(rows)) return null;
    const matches = rows.filter(row => row.id === trade.id);
    if (matches.length !== 1 || !validTrade(matches[0]) || JSON.stringify(matches[0]) !== JSON.stringify(trade)) return null;

    // Even a sibling removal can leave a once-ambiguous ID looking unique.
    // Shipped removals left markers but did not yet rotate draft generations.
    const account = tradeAccountKey(trade);
    for (const store of [localStorage, sessionStorage]) {
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (!k?.endsWith(':' + identity)) continue;
        if (k.startsWith('cova-account-removed-v1:')) return null;
        // A qualified draft can outlive the row that made the ID ambiguous.
        const addr = storedAddress(k);
        if (addr?.tradeId === trade.id && addr.account !== account) return null;
      }
    }
    if (localStorage.getItem(ledger) !== saved || getActiveStorageIdentity() !== identity ||
        localStorage.getItem('cova-journal-cleanup-v1:' + identity) !== null ||
        localStorage.getItem(recoveryPrefix + identity) !== null || localStorage.getItem(draftEpochKey(owner)) !== null) return null;
    return text;
  } catch { return null; }
}

function storedAddress(k: string) {
  if (!k.startsWith(prefix)) return null;
  try {
    const parts = k.slice(prefix.length).split(':'), scope = decodeURIComponent(parts[0]);
    const addr = address(scope), epoch = parts.length === 3 ? parts[1] : '';
    return key(scope,addr.owner,epoch) === k ? {...addr,epoch} : null;
  } catch { return null; }
}
export const ownedDraftKey = (owner: string, k: string) => storedAddress(k)?.owner === ownerKey(owner);
function draftKeys(store: Storage, owner: string, matches: (group: string, epoch: string) => boolean) {
  const keys: string[] = [];
  for (let i=0;i<store.length;i++) {
    const k=store.key(i), addr=k && storedAddress(k);
    if (k && addr && addr.owner === owner && matches(addr.group,addr.epoch)) keys.push(k);
  }
  return keys;
}
// The account generation covers daily and qualified trade drafts. Only older unqualified keys need IDs.
export function draftRemovalEntries(owner: string, account: string, removed: Set<string>) {
  const groups = new Set(['daily:'+account, ...Array.from(removed,id=>'trade:'+id)]);
  const k = draftEpochKey(owner), before = localStorage.getItem(k), epochs = {...parseEpochs(before)};
  for (const group of groups) epochs[group] = String(BigInt(epochs[group] || '0') + 1n);
  return [...draftKeys(localStorage,ownerKey(owner),group=>groups.has(group)).map(key=>({key,before:localStorage.getItem(key),after:null})),
    {key:k,before,after:JSON.stringify(epochs)}];
}
function committedEpochs(owner: string): Epochs {
  const k = versionPrefix+owner, raw = localStorage.getItem(k), undo = localStorage.getItem(recoveryPrefix+owner);
  // An uncommitted generation must never destroy a tab-private copy during rollback.
  const prior = undo && JSON.parse(undo).entries.find((entry: {key: string})=>entry.key===k);
  if (prior) return parseEpochs(prior.before);
  if (raw !== localStorage.getItem(k)) throw Error('Journal draft generations changed during read');
  return parseEpochs(raw);
}
function sweepPrivate(owner: string, epochs: Epochs) {
  for (const key of draftKeys(sessionStorage,owner,(group,epoch)=>!!epochs[group] && epochs[group] !== epoch)) sessionStorage.removeItem(key);
}
function notifyCommitted(owner: string) {
  try { sweepPrivate(owner,committedEpochs(owner)); } catch { /* Inaccessible copies are fenced on every restore. */ }
  window.dispatchEvent(new Event(JOURNAL_DRAFT_REMOVAL));
}
export const finishDraftRemoval = (owner: string) => notifyCommitted(ownerKey(owner));
if (typeof window !== 'undefined') window.addEventListener('storage',event=>{
  if (!event.key?.startsWith(recoveryPrefix) || event.newValue !== null) return;
  try {
    if (event.storageArea !== window.localStorage) return;
  } catch {
    // Access was revoked. Invalidate mounted drafts without touching either store.
    window.dispatchEvent(new Event(JOURNAL_DRAFT_REMOVAL));
    return;
  }
  notifyCommitted(event.key.slice(recoveryPrefix.length));
});
export const accountDraftEpoch = (owner: string, account: string) => committedEpochs(ownerKey(owner))['daily:'+account] || '';
export function journalDraftEpoch(scope?: string): string {
  if (!scope) return '';
  try { const {owner,group} = address(scope); return committedEpochs(owner)[group] || ''; }
  catch { return UNKNOWN_DRAFT_EPOCH; }
}
export function readJournalDraft<T>(scope: string | undefined): T | null {
  if (!scope) return null;
  try {
    const {owner,group} = address(scope), epochs = committedEpochs(owner), epoch = epochs[group] || '';
    if (epoch) sweepPrivate(owner,epochs); // Frozen tabs may not have received a storage event.
    const storageKey = key(scope,owner,epoch);
    let data = sessionStorage.getItem(storageKey);
    if (data === null) {
      // A missing shared copy may only be staged for removal. Do not pin that absence into this tab.
      if (localStorage.getItem(recoveryPrefix+owner)) return null;
      data = localStorage.getItem(storageKey) || "null";
      // Adopt once. An explicit null also prevents another tab's draft from
      // appearing here after this tab has saved or discarded its own draft.
      sessionStorage.setItem(storageKey, data);
    }
    return journalDraftEpoch(scope) === epoch ? JSON.parse(data) : null;
  } catch { return null; }
}
// Journal and Risk Desk share this draft. Editing either field must retain the
// original saved pair, including an empty note or an explicitly absent link.
export type DailyJournalDraft = DailyJournalEntry & { base: string; baseLink: string | null; tradeAccount?: string };
export function readDailyDraft(scope: string | undefined): DailyJournalDraft | null {
  const d = readJournalDraft<Partial<DailyJournalDraft>>(scope);
  if (!d || typeof d.note !== 'string') return null;
  // A legacy account-specific key identifies its own picks. An All key does
  // not: never infer the original account from today's only matching row.
  const account = d.tradeAccount === undefined && scope ? address(scope).account : d.tradeAccount;
  return {
    note: d.note,
    // Older widgets stored no base. Recover the words, but don't assume the
    // author saw an existing note or link. An empty day is safe to write.
    base: typeof d.base === 'string' ? d.base : '',
    baseLink: typeof d.baseLink === 'string' ? d.baseLink : null,
    tradeId: typeof d.tradeId === 'string' ? d.tradeId : null,
    tradeAccount: d.tradeId && typeof account === 'string' && account !== 'all' ? account : undefined,
  };
}
export const dailyDraftConflicts = (draft: DailyJournalDraft, saved: DailyJournalEntry) =>
  draft.base !== saved.note || draft.baseLink !== saved.tradeId;

// Keep typing in memory when storage is unavailable; never grant a persistent write on that basis.
export function journalDraftEditable(scope: string | undefined, expected: string) {
  const epoch = journalDraftEpoch(scope);
  return epoch === expected || epoch === UNKNOWN_DRAFT_EPOCH;
}
export function journalDraftCurrent(scope: string | undefined, expected: string) {
  if (!scope) return true; // Public sample has no persisted draft.
  try { return expected !== UNKNOWN_DRAFT_EPOCH && expected === journalDraftEpoch(scope) && !localStorage.getItem(recoveryPrefix+address(scope).owner); }
  catch { return false; }
}
function writableKey(scope: string, expected: string) {
  if (!journalDraftCurrent(scope,expected)) throw Error('Draft changed');
  return key(scope,address(scope).owner,expected);
}
export function saveJournalDraft(scope: string | undefined, value: unknown, epoch = journalDraftEpoch(scope)): boolean {
  if (!scope) return false;
  try {
    const data = JSON.stringify(value);
    const storageKey = writableKey(scope,epoch);
    sessionStorage.setItem(storageKey, data);
    if (sessionStorage.getItem(storageKey) !== data) return false;
    localStorage.setItem(storageKey, data);
    const live = journalDraftEpoch(scope);
    if (live !== epoch && live !== UNKNOWN_DRAFT_EPOCH) {
      // The commit crossed this write. The old generation key can never name a fresh draft.
      for (const store of [localStorage, sessionStorage]) if (store.getItem(storageKey) === data) store.removeItem(storageKey);
      return false;
    }
    return live === epoch && localStorage.getItem(storageKey) === data;
  } catch { return false; }
}
export function clearJournalDraft(scope: string | undefined, epoch = journalDraftEpoch(scope)) {
  if (scope) { try {
    const storageKey = writableKey(scope,epoch);
    const ownDraft = sessionStorage.getItem(storageKey);
    sessionStorage.setItem(storageKey, "null");
    if (ownDraft !== null && localStorage.getItem(storageKey) === ownDraft)
      localStorage.removeItem(storageKey);
  } catch { /* Retain recoverable draft. */ } }
}
