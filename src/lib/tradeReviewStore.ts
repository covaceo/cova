import { createTradeSetupLibrary, type TradeSetupLibrary } from './tradeSetupLibrary';
import { checkReviewJpeg } from './tradeReviewImage';
import type { Trade } from './risk';
import { tradeAccountKey } from './tradovateHistory';
export { prepareTradeImage } from './tradeReviewImage';

export type TradeReview = { saw: string; did: string; change: string; images: { id: string; data: string }[] };
export type ReviewVersion = { revision: number; review: TradeReview };
export type TradeReviewAccess = {
  key: string; editorKey?: string; mode: 'local' | 'cloud'; current: () => boolean;
  read: () => Promise<ReviewVersion>;
  save: (expected: number, review: TradeReview) => Promise<ReviewVersion>;
  readLocal?: () => Promise<ReviewVersion>;
  setups?: TradeSetupLibrary;
  assignSetup?: (expected:string,name:string)=>Promise<void>;
};
type Scope = { owner: string; account: string; trade: string; mode: 'local' | 'cloud'; current: () => boolean; binding?: string; cloud?: { sessionId: string; verifiedToken: () => string | null } };
const empty = (): ReviewVersion => ({ revision: 0, review: { saw: '', did: '', change: '', images: [] } });
const changed = () => Error('Your trade or storage session changed. Reopen the review.');
function check(current: () => boolean) { if (!current()) throw changed(); }
const conflict = () => Error('A newer review exists. Reopen it before saving.');
const storeName = 'reviews', clockName = 'ownerClocks';
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('cova-private-trade-reviews-v1', 2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const db = request.result, clocks = db.createObjectStore(clockName);
      if (!db.objectStoreNames.contains(storeName)) {
        db.createObjectStore(storeName).createIndex('bytes', 'bytes');
        return;
      }
      // Seed clocks when reopening an earlier device-only preview schema.
      const highest = new Map<string,number>();
      const rows = request.transaction!.objectStore(storeName).openCursor();
      rows.onsuccess = () => {
        const cursor = rows.result;
        if (!cursor) { highest.forEach((n,owner)=>clocks.put(n,owner)); return; }
        const owner = (cursor.primaryKey as string[])[0];
        highest.set(owner, Math.max(highest.get(owner) ?? 0, cursor.value.revision));
        cursor.continue();
      };
    };
    request.onblocked = () => { blocked = true; reject(Error('Close other Cova tabs and retry review storage.')); };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close(); resolve(db);
    };
  });
}
// Each decision and mutation is made inside the same native transaction, including
// the late authority check after waiting for other tabs. No async callback holds IDB open.
async function transaction<T>(mode: IDBTransactionMode, current: () => boolean,
  work: (store: IDBObjectStore, next: <V>(request: IDBRequest<V>, fn: (value: V) => void) => void, done: (value: T) => void) => void): Promise<T> {
  check(current);
  const db = await openDatabase();
  try {
    check(current);
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction([storeName,clockName], mode);
      let result: T, failure: unknown;
      const guard = (fn: () => void) => {
        try { check(current); fn(); } catch (err) { failure = err; tx.abort(); }
      };
      tx.onabort = () => reject(failure || tx.error || Error('Browser review storage is unavailable.'));
      tx.oncomplete = () => { try { check(current); resolve(result); } catch (err) { reject(err); } };
      guard(() => work(tx.objectStore(storeName), (req, fn) => {
        req.onsuccess = () => guard(() => fn(req.result));
      }, value => { result = value; }));
    });
  } finally { db.close(); }
}
// A confirmed removal carries the exact immutable destination, never a live owner pointer.
export async function deleteLocalTradeReviews(owner: string, account?: string, trade?: string): Promise<void> {
  if (!owner || (account !== undefined && !account) || (trade !== undefined && (!account || !trade))) throw Error('Missing review cleanup scope.');
  const prefix = account === undefined ? [owner] : [owner, account];
  const key = trade === undefined ? IDBKeyRange.bound(prefix, [...prefix, []], false, true) : [...prefix, trade];
  return transaction<void>('readwrite', () => true, (s, next, done) => {
    if (account===undefined) s.transaction.objectStore(clockName).delete(owner);
    next(s.delete(key), () => done());
  });
}
// Freeze a high-water mark before changing the ledger. Reimported or edited rows
// get a larger revision even when the previous cleanup already deleted the key.
export function deviceReviewCut(owner: string, current: () => boolean) {
  return transaction<number>('readonly', current, (s,next,done) =>
    next(s.transaction.objectStore(clockName).get(owner), value => {
      if (!validRevision(value ?? 0)) throw Error('Invalid device review clock.');
      done(value ?? 0);
    }));
}
export function cleanDeviceReviews(owner: string, target: string | [string,string][], cut: number, current: () => boolean) {
  const prefix = typeof target === 'string' ? [owner,target] : [owner];
  const ids = typeof target === 'string' ? null : new Set(target.map(pair=>JSON.stringify(pair)));
  return transaction<void>('readwrite',current,(s,next,done)=>{
    next(s.getAllKeys(IDBKeyRange.bound(prefix,[...prefix,[]],false,true)), keys=>{
      for(const key of keys){
        if(!ids || ids.has(JSON.stringify((key as string[]).slice(1))))
          next(s.get(key),row=>{if(row && row.revision<=cut)s.delete(key);});
      }
      done();
    });
  });
}
// A ledger replacement is not an account removal. Compare complete (account, trade)
// pairs; leave the owner clock and account-level setup libraries intact.
export async function deleteRemovedLocalTradeReviews(owner: string, before: Trade[], after: Trade[]): Promise<void> {
  const identity = (row: Trade) => JSON.stringify([tradeAccountKey(row), row.id]);
  const removed = new Set(before.map(identity));
  for (const row of after) removed.delete(identity(row));
  if (!removed.size) return;
  await transaction<void>('readwrite', () => true, (store, next, done) => {
    const range = IDBKeyRange.bound([owner], [owner, []], false, true);
    // Inspect only keys in this owner's bounded review store, never JPEG payloads.
    next(store.getAllKeys(range), keys => {
      for (const key of keys) {
        if (Array.isArray(key) && removed.has(JSON.stringify(key.slice(1)))) store.delete(key);
      }
      done();
    });
  });
}
const exact = (x: unknown, keys: string[]): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === keys.length && keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const validRevision = (n: unknown): n is number => typeof n==='number' && Number.isSafeInteger(n) && n>=0;
function checkedReview(value: unknown): TradeReview {
  const invalid = () => Error('Review contains invalid text or images.');
  if (!exact(value,['saw','did','change','images'])) throw invalid();
  const text = (s:unknown): string => { if (typeof s!=='string' || s.length>2400 || [...s].length>1200 || /[\u0000\uD800-\uDFFF]/u.test(s)) throw invalid(); return s; };
  const saw=text(value.saw), did=text(value.did), change=text(value.change);
  if (!Array.isArray(value.images) || value.images.length>3) throw invalid();
  const seen=new Set<string>();
  const images=Array.from(value.images, im=>{
    if (!exact(im,['id','data']) || typeof im.id!=='string' || im.id.length!==36 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(im.id)
      || seen.has(im.id.toLowerCase())) throw invalid();
    seen.add(im.id.toLowerCase()); checkReviewJpeg(im.data); return {id:im.id,data:im.data};
  });
  return {saw,did,change,images};
}
// Resolve exactly one real row. Never accept an account supplied by the editor, or
// guess between duplicate IDs even when the selection hides one of the duplicates.
export function reviewTradeAccount<T extends {id:string}>(rows: readonly T[], id: string, accountFor: (row:T)=>string): string | null {
  if (typeof id!=='string' || !id || id.length>240 || id.startsWith('demo-')) return null;
  let account: string | null = null;
  for (const row of rows) {
    if (row.id!==id) continue;
    if (account!==null) return null;
    account=accountFor(row); if (!account || account==='all' || account.length>240) return null;
  }
  return account;
}
function version(row: ReviewVersion | undefined): ReviewVersion {
  if (row===undefined) return empty();
  if (!validRevision(row.revision)) throw Error('Invalid review revision.');
  return {revision:row.revision,review:checkedReview(row.review)};
}
function claims(token: string): Record<string, unknown> | null {
  try {
    const parts=token.split('.'); if (parts.length!==3) return null;
    return JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
  } catch { return null; }
}
// The App supplies an already authenticated, installation-bound bearer. Claim
// checks here prevent routing mistakes; they never authenticate a JWT by themselves.
async function rpc(scope: Scope, write?: {expected:number;review:TradeReview}): Promise<ReviewVersion> {
  const {current,owner,trade,account,cloud}=scope;
  check(current);
  const token=cloud?.verifiedToken(), identity=token ? claims(token) : null;
  if (!token || !cloud?.sessionId || identity?.role!=='authenticated' || identity?.sub!==owner || identity?.session_id!==cloud.sessionId) throw changed();
  const env=(import.meta as ImportMeta & {env?:Record<string,string>}).env;
  const url=env?.VITE_SUPABASE_URL, apiKey=env?.VITE_SUPABASE_ANON_KEY;
  if (!url || !apiKey || !(apiKey.startsWith('sb_publishable_') || claims(apiKey)?.role==='anon')) throw Error('Private account review storage is not configured.');
  const endpoint=new URL(url);
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
      (endpoint.protocol!=='https:' && !(endpoint.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)))) throw Error('Invalid account review storage address.');
  if (write && (!validRevision(write.expected) || write.expected>=2147483647)) throw conflict();
  const review=write ? checkedReview(write.review) : undefined;
  const authorized=()=>current() && cloud.verifiedToken()===token;
  check(authorized);
  const response=await fetch(`${url.replace(/\/$/,'')}/rest/v1/rpc/cova_trade_review_${write?'save':'read'}`,{
    method:'POST',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000),
    headers:{apikey:apiKey,Authorization:`Bearer ${token}`,'Content-Type':'application/json',Accept:'application/json'},
    body:JSON.stringify({p_account:account,p_trade:trade,...(write?{p_expected:write.expected,p_review:review}:{})}),
  });
  check(authorized);
  if (!response.ok) {
    if (response.status===409) throw conflict();
    throw Error('Account review unavailable. Check your connection, then reload the saved review.');
  }
  // Three maximum JPEGs plus escaped prompt text and bounded response framing.
  const max=1_500_000, stream=response.body?.getReader(); if (!stream) throw Error('Missing account review response.');
  let length=0, json=''; const decoder=new TextDecoder('utf-8',{fatal:true});
  try {
    for (;;) {
      const part=await stream.read(); check(authorized); if (part.done) break;
      length+=part.value.byteLength; if (length>max) throw Error('Account review response too large.');
      json+=decoder.decode(part.value,{stream:true});
    }
    json+=decoder.decode();
  } finally { void stream.cancel().catch(()=>{}); }
  const data:unknown=JSON.parse(json);
  if (!exact(data,['revision','review']) || !validRevision(data.revision) || data.revision>2147483647) throw Error('Invalid account review response.');
  const result={revision:data.revision,review:checkedReview(data.review)};
  if (write && (result.revision<=write.expected || JSON.stringify(result.review)!==JSON.stringify(review))) throw Error('Account save could not be verified. Reload the review.');
  return result;
}
export function createTradeReviewAccess(input: Scope): TradeReviewAccess {
  const scope = { ...input, cloud: input.cloud && { ...input.cloud } };
  const { owner, account, trade, current, mode } = scope;
  if (typeof owner!=='string' || !owner || owner.length>320 || typeof account!=='string' || !account || account==='all' || account.length>240 ||
    typeof trade!=='string' || !trade || trade.length>240 || trade.startsWith('demo-') || !['local','cloud'].includes(mode)) throw Error('Invalid trade review scope.');
  const key = [owner, account, trade];
  const readLocal = () => transaction<ReviewVersion>('readonly', current, (s, next, done) => next(s.get(key), row => done(version(row))));
  const saveLocal = async (expected: number, input: TradeReview) => {
    check(current);
    if (!validRevision(expected) || expected===Number.MAX_SAFE_INTEGER) throw conflict();
    const review = checkedReview(input);
    return transaction<ReviewVersion>('readwrite', current, (s, next, done) => next(s.get(key), row => {
      if ((row?.revision ?? 0) !== expected) throw conflict();
      const clocks = s.transaction.objectStore(clockName);
      next(clocks.get(owner), value => {
        const previous = value ?? 0;
        if (!validRevision(previous) || previous<expected || previous===Number.MAX_SAFE_INTEGER) throw Error('Invalid device review clock.');
        // An old positive revision must never match a deleted/reimported trade.
        const result = { revision: previous + 1, review };
        const bytes = new TextEncoder().encode(JSON.stringify(result)).byteLength;
        // Sum the small numeric index keys, never load other owners' image payloads.
        let count = row ? 0 : 1, total = bytes - (row?.bytes ?? 0);
        next(s.index('bytes').openKeyCursor(), cursor => {
          if (cursor) { count++; total += Number(cursor.key); }
          if (count > 256 || total > 64 * 1024 * 1024) throw Error('Browser review storage limit reached. This change was not saved.');
          if (cursor) cursor.continue();
          else {
            clocks.put(result.revision,owner);
            next(s.put({ ...result, bytes }, key), () => done(result));
          }
        });
      });
    }));
  };
  const identity = JSON.stringify([mode,...key,scope.binding]);
  const setups=createTradeSetupLibrary(scope);
  if (mode==='cloud') return {key:identity,mode,current,setups,readLocal,read:()=>rpc(scope),save:(expected,review)=>rpc(scope,{expected,review})};
  return { key: identity, mode, current, setups, read: readLocal, save: saveLocal };
}
