import { sensitiveAskCovaText } from './askCovaQueryValues';

// The original unversioned format remains display-only. V2 explicitly separates
// checked chat projections from display text; neither is workspace authority.
export type TranscriptTurn = { question: string; answer: string | null; memory?: string };
export type RecentTranscript = { id: string; turns: TranscriptTurn[]; title?: string; version?: 2; revision?: string };
export const MAX_RECENT_TITLE = 80;
export const MAX_RECENT_THREADS = 8;
export const MAX_TRANSCRIPT_TURNS = 256;
const MAX_STORAGE_CHARS = 2 * 1024 * 1024;
type Current = () => boolean;

export function transcriptKey(owner: string, account: string, range: string) {
  if (!['today','week','all'].includes(range) || !owner?.trim() || !account?.trim() || owner.length > 256 || account.length > 256) return '';
  try {
    // WorkspaceSync reserves the browser-only draft namespace for non-ledger writes. All other
    // owner-suffixed storage events lock the workspace in sibling tabs. This distinct subkey
    // cannot collide with a journal draft (those start with an encoded JSON array), and the
    // normal owner-device purge still removes it. Never use this namespace for workspace records.
    return `cova-journal-draft-v1:ask-transcripts-v1:${encodeURIComponent(JSON.stringify([owner,account,range]))}:${encodeURIComponent(owner.trim().toLowerCase())}`;
  } catch { return ''; }
}
const keys = (v: unknown, ...names: string[]): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  && Object.keys(v).length === names.length && names.every(k => Object.prototype.hasOwnProperty.call(v,k));
export const withheldTranscriptText = (text:string) => sensitiveAskCovaText(text.replace(/["']/g,''))
  || /\b(?:snapshotDigest|contextDigest|workspaceRecords|tradeIds|recordId|entry_price|exit_price)["']?\s*[:=]|\b[a-f0-9]{64}\b/i.test(text);
const safeText = (text: unknown, limit: number): text is string => typeof text === 'string' && !!text.trim() && text.length <= limit
  && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(text) && !/\p{Cs}/u.test(text)
  && !withheldTranscriptText(text);
export const eligibleMemory = (question: unknown, memory: unknown): memory is string => safeText(question,500) && safeText(memory,4800);
const safeTurn = (v: unknown): v is TranscriptTurn => (keys(v,'question','answer') || (keys(v,'question','answer','memory') && v.answer !== null && eligibleMemory(v.question,v.memory))) && safeText(v.question,500)
  && (v.answer === null || safeText(v.answer,6400));
const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
export const validRecentTitle = (v: unknown): v is string => safeText(v,MAX_RECENT_TITLE) && v === v.trim() && !/[\t\n\r\u2028\u2029]/u.test(v);
const validThread = (v: unknown): v is RecentTranscript => (keys(v,'id','turns') || (keys(v,'id','turns','title') && validRecentTitle(v.title))
    || (keys(v,'id','turns','version','revision') || (keys(v,'id','turns','title','version','revision') && validRecentTitle(v.title))) && v.version === 2 && uuid(v.revision)) && uuid(v.id) && Array.isArray(v.turns)
  && v.turns.length > 0 && v.turns.length <= MAX_TRANSCRIPT_TURNS && v.turns.every(turn=>safeTurn(turn) && (v.version===2 || turn.memory===undefined));

export function hasTranscripts(key: string) {
  // Don't read any payload (or capture/scan a workspace with no recent conversations).
  try { return !!key && key in window.localStorage; } catch { return null; }
}
function decode(key: string, raw: string | null): RecentTranscript[] | null {
  try {
    if (raw === null) return [];
    if (raw.length > MAX_STORAGE_CHARS) return null;
    const v: unknown = JSON.parse(raw);
    if (!keys(v,'scope','threads') || v.scope !== key || !Array.isArray(v.threads) || v.threads.length > MAX_RECENT_THREADS
      || !v.threads.every(validThread) || new Set(v.threads.map(t=>t.id)).size !== v.threads.length) return null;
    return v.threads;
  } catch { return null; }
}
export function transcriptReader(key:string, current:Current) {
  // Re-read membership at each asynchronous boundary, but only parse/scan a changed envelope.
  // The cache belongs to one request, never to another account, thread or visit.
  let last:string|null|undefined, threads:RecentTranscript[]|null=null;
  return () => {
    try {
      if (!key || !current()) return null;
      const raw=window.localStorage.getItem(key);
      if (raw!==last) { threads=decode(key,raw); last=raw; }
      return current() ? threads : null;
    } catch { return null; }
  };
}
export function readTranscripts(key:string,current:Current) { return transcriptReader(key,current)(); }
// Every participating tab locks the scoped envelope, including title-only edits and deletion.
// localStorage getItem + setItem is not a transaction. No unsafe unlocked fallback.
export async function mutateTranscripts<T>(key:string, current:Current, action:()=>T, unavailable:T):Promise<T> {
  try {
    if (!key || !current() || !navigator.locks) return unavailable;
    return await navigator.locks.request(key,{signal:AbortSignal.timeout(4000)},()=>current() ? action() : unavailable);
  } catch { return unavailable; }
}
// A legacy thread has no revision field; compare its exact turns without updating its format.
export const transcriptStamp = (t:RecentTranscript) => t.revision ?? JSON.stringify(t.turns);
export function deleteTranscript(key: string, id: string, current: Current) {
  try {
    const existing = readTranscripts(key,current);
    if (!existing || !uuid(id) || !current()) return false;
    const threads = existing.filter(t=>t.id !== id);
    if (threads.length === existing.length) return true;
    if (threads.length) window.localStorage.setItem(key,JSON.stringify({scope:key,threads}));
    else window.localStorage.removeItem(key);
    return true;
  } catch { return false; }
}
type RenameResult = {status:'saved'|'unavailable'} | {status:'changed'; title?:string};
export function renameTranscript(key: string, id: string, title: string, expected: string | undefined, current: Current): RenameResult {
  try {
    const existing = readTranscripts(key,current);
    const target = existing?.find(t=>t.id===id);
    if (!existing || !target || !validRecentTitle(title) || !current()) return {status:'unavailable'};
    if (target.title !== expected) return {status:'changed',title:target.title};
    // A title-only write preserves order, every turn (including the first), and all other rows.
    target.title = title;
    const raw = JSON.stringify({scope:key,threads:existing});
    if (raw.length > MAX_STORAGE_CHARS || !current()) return {status:'unavailable'};
    window.localStorage.setItem(key,raw);
    return {status:'saved'};
  } catch { return {status:'unavailable'}; }
}
type WriteResult = {status:'written'; stamp:string; partial:boolean; savedIds:string[]} | {status:'missing'|'changed'|'unavailable'|'omitted'};
// Called only inside mutateTranscripts. A failed write never drops a previously saved turn.
export function writeTranscript(key:string, id:string, turns:readonly TranscriptTurn[], current:Current, expected:string|null, initialTitle?:string):WriteResult {
  try {
    const existing = readTranscripts(key,current);
    if (!existing || !uuid(id) || !current() || turns.length > MAX_TRANSCRIPT_TURNS) return {status:'unavailable'};
    const previous = existing.find(t=>t.id===id);
    if (expected!==null && !previous) return {status:'missing'};
    if (previous && transcriptStamp(previous)!==expected) return {status:'changed'};
    const remember = !previous || previous.version===2;
    let partial = false;
    const clean:TranscriptTurn[] = [];
    for (const {question,answer,memory} of turns) {
      if (!safeText(question,500)) { partial = true; continue; }
      const display = answer===null || safeText(answer,6400) ? answer : null;
      const keep = remember && display!==null && eligibleMemory(question,memory);
      if (display!==answer || (remember && memory!==undefined && !keep)) partial = true;
      clean.push({question,answer:display,...(keep ? {memory} : {})});
    }
    if (!clean.length) return {status:'omitted'};
    const title = previous ? previous.title : initialTitle;
    const thread:RecentTranscript = {id,turns:clean,...(remember ? {version:2 as const,revision:crypto.randomUUID()} : {}),...(validRecentTitle(title) ? {title} : {})};
    const threads = [thread,...existing.filter(t=>t.id!==id)].slice(0,MAX_RECENT_THREADS);
    const raw = JSON.stringify({scope:key,threads});
    if (!current() || raw.length > MAX_STORAGE_CHARS) return {status:'unavailable'};
    window.localStorage.setItem(key,raw);
    return {status:'written',stamp:transcriptStamp(thread),partial,savedIds:threads.map(t=>t.id)};
  } catch { return {status:'unavailable'}; }
}
