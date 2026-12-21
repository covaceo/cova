export type TradeSetup = { name: string; criteria: string; invalidation: string };
export type TradeSetupLibrary = { list: () => Promise<TradeSetup[]>; create: (draft: TradeSetup) => Promise<TradeSetup> };
type Scope = {
  owner: string; account: string; trade: string; mode: 'cloud' | 'local'; current: () => boolean; binding?: string;
  cloud?: {sessionId: string; verifiedToken: () => string | null};
};
const changed = () => Error('Your trade or storage session changed. Reopen the review.');
const check = (current: () => boolean) => { if (current() !== true) throw changed(); };
const storeName = 'setups';
const range = (prefix: IDBValidKey[]) => IDBKeyRange.bound(prefix, [...prefix, []], false, true);
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('cova-private-trade-setups-v1', 1);
    let blocked = false;
    req.onupgradeneeded = () => req.result.createObjectStore(storeName);
    req.onerror = () => reject(req.error);
    req.onblocked = () => { blocked = true; reject(Error('Close other Cova tabs and retry setup storage.')); };
    req.onsuccess = () => {
      const db = req.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close(); resolve(db);
    };
  });
}
type Next = <T>(req: IDBRequest<T>, fn: (value: T) => void) => void;
async function local<T>(mode: IDBTransactionMode, current: () => boolean,
  work: (store: IDBObjectStore, next: Next, done: (value: T) => void) => void): Promise<T> {
  check(current);
  const db = await openDatabase();
  try {
    check(current);
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      let result: T, failure: unknown;
      const guard = (fn: () => void) => {
        try { check(current); fn(); } catch (err) { failure = err; tx.abort(); }
      };
      tx.onabort = () => reject(failure || tx.error || Error('Device setup storage is unavailable.'));
      tx.oncomplete = () => { try { check(current); resolve(result); } catch (err) { reject(err); } };
      guard(() => work(tx.objectStore(storeName), (req, fn) => { req.onsuccess = () => guard(() => fn(req.result)); }, v => { result = v; }));
    });
  } finally { db.close(); }
}
const duplicate = () => Error('A setup with that name already exists in this account.');
const maxSetups = 256;
const full = () => Error('The setup library has reached its 256-setup account limit.');
const nameKey = (name: string) => name.normalize('NFC').toLowerCase().toUpperCase().normalize('NFC');
const invalid = () => Error('A setup requires a name of up to 120 characters and text of up to 600 characters per field.');
function checked(value: unknown, fromStorage = false): TradeSetup {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const obj = value as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(obj, 'name') || Object.keys(obj).some(k => !['name','criteria','invalidation'].includes(k))) throw invalid();
  function text(key: string, max: number): string {
    if (!Object.prototype.hasOwnProperty.call(obj,key) && !fromStorage && key !== 'name') return '';
    const raw = obj[key]; if (typeof raw !== 'string') throw invalid();
    const result = key === 'name' ? raw.trim() : raw;
    if ((key === 'name' && !result) || result.length > max || /[\u0000\uD800-\uDFFF]/u.test(result) || (fromStorage && raw !== result)) throw invalid();
    return result;
  }
  return {name:text('name',120), criteria:text('criteria',600), invalidation:text('invalidation',600)};
}
const validId = (id: unknown, max: number): id is string => typeof id === 'string' && !!id.trim() && id.length <= max && !/[\u0000\uD800-\uDFFF]/u.test(id);
const validAccount = (id: unknown): id is string => validId(id,240) && id.trim() !== 'all';
export async function deleteLocalTradeSetups(owner: string, account?: string): Promise<void> {
  if (!validId(owner,320) || (account !== undefined && !validAccount(account))) throw Error('Missing setup cleanup scope.');
  const prefix = account === undefined ? [owner] : [owner,account];
  return local('readwrite', () => true, (s, next, done) => {
    if (account!==undefined) s.delete(range([owner,0,account]));
    next(s.delete(range(prefix)), () => done());
  });
}
// A one-part key is the owner's creation clock, outside every account range.
// Older device libraries contain plain setup objects and precede revision one.
export function deviceSetupCut(owner:string, account:string, current:()=>boolean) {
  return local<number>('readwrite',current,(s,next,done)=>next(s.get([owner]),v=>{
    const cut=(v ?? 0)+1;if(!Number.isSafeInteger(cut) || cut<1)throw changed();
    s.put(cut,[owner]);
    // Mark pre-existing legacy rows *now*. An unmarked row created by an old tab
    // after removal is new, not proof that this cleanup owns it.
    next(s.getAllKeys(range([owner,account])),keys=>{
      for(const key of keys){const stamp=[owner,0,account,(key as string[])[2]];
        next(s.get(stamp),revision=>{if(revision===undefined)s.put(cut,stamp);});}
      done(cut);
    });
  }));
}
export function cleanDeviceSetups(owner:string, account:string, cut:number, current:()=>boolean) {
  return local<void>('readwrite',current,(s,next,done)=>next(s.getAllKeys(range([owner,account])),keys=>{
    for(const key of keys){
      const stamp=[owner,0,account,(key as string[])[2]];
      next(s.get(stamp),rev=>{if(Number.isSafeInteger(rev) && rev>=0 && rev<=cut){s.delete(key);s.delete(stamp);}});
    }
    done();
  }));
}
function claims(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    return JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));
  } catch { return null; }
}
function checkedList(value: unknown): TradeSetup[] {
  if (!Array.isArray(value) || value.length > maxSetups) throw Error('Invalid setup library response.');
  const keyed = new Map<string, TradeSetup>();
  for (const row of value) {
    const setup = checked(row,true), key = nameKey(setup.name);
    if (keyed.has(key)) throw Error('Invalid setup library response.');
    keyed.set(key,setup);
  }
  return [...keyed.keys()].sort().map(key => keyed.get(key)!);
}
function cloudLibrary({owner,account,trade,current}: Scope, cloud: NonNullable<Scope['cloud']>): TradeSetupLibrary {
  async function rpc(op: 'list' | 'create', draft?: TradeSetup): Promise<unknown> {
    check(current);
    // This callback supplies the App-verified token. Parsed claims prevent
    // routing mistakes; they are not a replacement for JWT authentication.
    const token = cloud.verifiedToken(), identity = token && claims(token);
    if (!token || !identity || identity.sub !== owner || identity.role !== 'authenticated' || identity.session_id !== cloud.sessionId) throw changed();
    const env = (import.meta as ImportMeta & {env?: Record<string,string>}).env;
    const url = env?.VITE_SUPABASE_URL, apiKey = env?.VITE_SUPABASE_ANON_KEY;
    if (!url || !apiKey || !(apiKey.startsWith('sb_publishable_') || claims(apiKey)?.role === 'anon')) throw Error('Account setup storage is not configured.');
    const endpoint = new URL(url);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash || (endpoint.protocol !== 'https:' &&
        !(endpoint.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)))) throw Error('Invalid account setup storage address.');
    const authorized = () => current() === true && cloud.verifiedToken() === token;
    check(authorized);
    const response = await fetch(`${endpoint.href.replace(/\/$/,'')}/rest/v1/rpc/cova_trade_setup_${op}`, {
      method:'POST', cache:'no-store', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', signal:AbortSignal.timeout(20000),
      headers:{apikey:apiKey, Authorization:`Bearer ${token}`, 'Content-Type':'application/json', Accept:'application/json'},
      body:JSON.stringify({p_account:account,p_trade:trade,...(op === 'create' ? {p_setup:draft} : {})}),
    });
    check(authorized);
    if (!response.ok) {
      if (op === 'create' && response.status === 409) throw duplicate();
      if (op === 'create' && response.status === 413) throw full();
      throw Error('Account setup library unavailable. Reload the library before trying again.');
    }
    // Allow all 256 maximum-size documents even with JSON-escaped text.
    const maxBytes = op === 'create' ? 16_384 : 2_097_152;
    const reader = response.body?.getReader(); if (!reader) throw Error('Missing setup library response.');
    const decoder = new TextDecoder('utf-8',{fatal:true});
    let bytes = 0, json = '';
    try {
      for (;;) {
        const part = await reader.read(); check(authorized); if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > maxBytes) throw Error('Account setup library response too large.');
        json += decoder.decode(part.value,{stream:true});
      }
      return JSON.parse(json + decoder.decode());
    } finally { void reader.cancel().catch(() => {}); }
  }
  return {
    list: async () => checkedList(await rpc('list')),
    create: async value => {
      check(current);
      const draft = checked(value), saved = checked(await rpc('create',draft),true);
      if (saved.name !== draft.name || saved.criteria !== draft.criteria || saved.invalidation !== draft.invalidation) throw Error('Setup creation could not be verified. Reload the library.');
      return saved;
    },
  };
}
export function createTradeSetupLibrary(input: Scope): TradeSetupLibrary {
  const {owner, account, trade, current, mode} = input;
  if (!validId(owner,320) || !validAccount(account) || !validId(trade,240) || trade.startsWith('demo-') || typeof current !== 'function') throw Error('Invalid setup library scope.');
  if (mode === 'cloud') {
    const cloud = input.cloud;
    if (!cloud || !validId(cloud.sessionId,320) || typeof cloud.verifiedToken !== 'function') throw changed();
    return cloudLibrary(input,{...cloud});
  }
  if (mode !== 'local' || input.cloud !== undefined) throw changed();
  const prefix = [owner, account];
  return {
    list: () => local('readonly', current, (s, next, done) => next(s.getAll(range(prefix),maxSetups+1), rows => done(checkedList(rows)))),
    create: async value => {
      check(current);
      const draft = checked(value), key = [...prefix, nameKey(draft.name)];
      return local('readwrite', current, (s, next, done) => next(s.getKey(key), found => {
        if (found !== undefined) throw duplicate();
        next(s.count(range(prefix)), count => {
          if (count >= maxSetups) throw full();
          next(s.get([owner]), previous => {
            const revision = (previous ?? 0) + 1;
            if (!Number.isSafeInteger(revision) || revision<1) throw changed();
            s.put(revision,[owner]);
            s.put(revision,[owner,0,account,key[2]]);
            next(s.add(draft,key), () => done(draft));
          });
        });
      }));
    },
  };
}
