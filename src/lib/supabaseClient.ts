import { CUSTOMER_SESSION_KEY, LEGACY_SESSION_KEY, isSessionSlot, sessionStorageKey } from "./storageScope";
import { SessionCoordinator, type Change } from "./sessionCoordinator";
import { AuthClient, createClient, type AuthChangeEvent, type Session, type User } from "@supabase/supabase-js";

let supabaseClient: ReturnType<typeof createAppClient> | null = null;
export const COVA_SUPABASE_STORAGE_KEY = LEGACY_SESSION_KEY;
// Read-only compatibility with the existing JSON Session slot. The application
// coordinator is its sole writer in this build.
export function storedSupabaseIdentity(store: Storage) {
  const raw = store.getItem(sessionStorageKey(COVA_SUPABASE_STORAGE_KEY, false, store));
  if (raw === null || raw === "null") return "";
  const identity = sessionIdentity(JSON.parse(raw));
  if (!identity) throw new Error("Cannot identify the current session.");
  return identity;
}

export function withSessionStore<T>(run: () => T): Promise<T> {
  if (navigator.locks) return navigator.locks.request("cova-session-publication-v1", run);
  // Older browsers still serialize readwrite transactions across tabs. All
  // callers run synchronous storage work only; no provider I/O holds this lock.
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("cova-session-coordination-v1", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("mutex");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result, txn = db.transaction("mutex", "readwrite");
      let result: T;
      txn.objectStore("mutex").get("session").onsuccess = () => {
        try { result = run(); } catch (error) { txn.abort(); reject(error); }
      };
      txn.oncomplete = () => { db.close(); resolve(result); };
      txn.onabort = () => { db.close(); reject(txn.error || new Error("Session storage unavailable.")); };
    };
  });
}
const initialAuthCallback = readInitialAuthCallback();
let recoveryClaimed = false;

function readInitialAuthCallback() {
  if (typeof window === "undefined") return { accessToken: null, type: null };
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.startsWith("#") ? window.location.hash.slice(1) : window.location.hash);
  // Module initialization may precede the Google return scrubber. A broker
  // page or a provider-token return cannot establish email or recovery proof.
  if (window.location.hash === "#stop-history" || [search, hash].some(p => p.has("provider_token") || p.has("provider_refresh_token"))) return { accessToken: null, type: null };
  const hashAccessToken = hash.get("access_token");
  const searchAccessToken = search.get("access_token");
  if (hashAccessToken) return { accessToken: hashAccessToken, type: hash.get("type") };
  if (searchAccessToken) return { accessToken: searchAccessToken, type: search.get("type") };
  return { accessToken: null, type: search.get("type") || hash.get("type") };
}

export function hasSupabasePasswordRecoveryCallbackMarker() {
  return initialAuthCallback.type === "recovery";
}

export function isSupabasePasswordRecoveryCallback(accessToken: string) {
  return (
    initialAuthCallback.type === "recovery" &&
    Boolean(initialAuthCallback.accessToken) &&
    initialAuthCallback.accessToken === accessToken
  );
}

export function isSupabaseAuthCallback(accessToken: string) {
  return (
    Boolean(initialAuthCallback.type)
    && initialAuthCallback.type !== "recovery"
    && Boolean(initialAuthCallback.accessToken)
    && initialAuthCallback.accessToken === accessToken
  );
}

export function getSupabaseAuthSessionId(accessToken: string) {
  const parts = accessToken.split(".");
  if (parts.length !== 3) return "";
  try {
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const claims = JSON.parse(atob(padded)) as { session_id?: unknown };
    return typeof claims.session_id === "string" ? claims.session_id : "";
  } catch {
    return "";
  }
}

// A new login by the same user is still a different session.
export function sessionIdentity(session: Session | null) {
  const sid = getSupabaseAuthSessionId(session?.access_token || "");
  return session?.user?.id && sid ? `${session.user.id}:${sid}` : "";
}

function readEnv() {
  const env = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {});
  return {
    anonKey: env.VITE_SUPABASE_ANON_KEY,
    url: env.VITE_SUPABASE_URL,
  };
}

const owners = new WeakMap<Storage, SessionCoordinator>();
let channel: BroadcastChannel | undefined;
function eventsChannel() {
  if (!channel && typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    channel = new BroadcastChannel('cova-session-changes-v1');
    channel.onmessage = reconcile; // Hints only: never consume credentials from a message.
  }
  return channel;
}
type Listener = (event: AuthChangeEvent, session: Session | null) => void;
// A #178 row has no persisted revision. Compare its credential pair only in
// process memory; never serialize it into a stamp, notification or receipt.
type Observation = ReturnType<SessionCoordinator['snapshot']>;
const subscribers = new Map<Listener, Observation | null>();
function reconcile() {
  if (!subscribers.size) return;
  void withSessionStore(() => {
    if (!subscribers.size) return;
    const observation = getSessionOwner().snapshot();
        const {session,stamp} = observation;
    for (const [fn, previous] of subscribers) {
      const continuing = !!previous && previous.stamp.generation === stamp.generation && previous.stamp.identity === stamp.identity;
            if (continuing && previous.stamp.revision === stamp.revision && previous.session?.access_token === session?.access_token && previous.session?.refresh_token === session?.refresh_token) continue;
            subscribers.set(fn, observation);
            fn(!session ? 'SIGNED_OUT' : continuing ? 'TOKEN_REFRESHED' : 'SIGNED_IN', session);
    }
  }).catch(() => { for (const fn of subscribers.keys()) fn('SIGNED_OUT',null); });
}
// A special page needs invalidation hints, not an INITIAL_SESSION read or a
// visibility/interval refresh. Remote slot writes already emit storage events.
const passiveObservers = new Set<() => void>();
export function observeSessionChanges(fn: () => void) {
  passiveObservers.add(fn);
  const changed = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (!event.key || isSessionSlot(event.key))) fn();
  };
  window.addEventListener('storage', changed);
  return () => { passiveObservers.delete(fn); window.removeEventListener('storage', changed); };
}
function notify(event: Change) {
  try {eventsChannel()?.postMessage({event,owner:getSessionOwner().peek()?.user.id || null});} catch { /* storage events still deliver */ }
  queueMicrotask(() => { reconcile(); for (const fn of passiveObservers) fn(); });
}
// Only patched apps listen here. Never post an SDK auth event or make an
// extra storage write: old builds have unrelated catch-all storage listeners.
function announceLegacyRetirement(store: Storage) {
  try {
    if (typeof window === 'undefined' || store !== window.localStorage || !window.BroadcastChannel) return;
    const hint = new BroadcastChannel('cova.legacy-retirement.v1');
    try { hint.postMessage('check'); } finally { hint.close(); }
  } catch { /* Native legacy-slot removal also wakes compatible recipients. */ }
}
export function announceAcceptedResume() { notify('SIGNED_IN'); }
export function getSessionOwner(store = localStorage) {
  let owner = owners.get(store);
  if (!owner) {
    owner = new SessionCoordinator({store, key:COVA_SUPABASE_STORAGE_KEY, isolatedKey:CUSTOMER_SESSION_KEY, identity:sessionIdentity, lock:withSessionStore, notify, legacyRetired:() => announceLegacyRetirement(store),
      exchange: async (refresh, beforeDispatch) => {
        const deadline = AbortSignal.timeout(20_000);
        const auth = privateEmailAuth(false, (input, init) => {
          beforeDispatch?.();
          return fetch(input,{...init,signal:deadline});
        });
        try {
          const {data,error} = await auth.refreshSession({refresh_token:refresh});
          const terminal = !!error && [400,401,403].includes(error.status || 0) && (error.name === 'AuthSessionMissingError' ||
            ['refresh_token_not_found','refresh_token_already_used','session_not_found','session_expired','user_not_found','user_banned','invalid_grant'].includes(error.code || ''));
          return {session:data.session,terminal};
        } finally {await auth.dispose();}
      }});
    owners.set(store,owner);
  }
  return owner;
}
function subscribe(fn: Listener) {
  const owner = getSessionOwner(); subscribers.set(fn, null); eventsChannel();
  let active = true;
  void owner.read().then(({data,error}) => {
    if (!active || subscribers.get(fn) !== null || error || (data.session ? !owner.owns(data.session) : !!owner.peek())) return;
    const observation = owner.snapshot(); subscribers.set(fn,observation); fn('INITIAL_SESSION',observation.session);
  }).catch(()=>{if(active)fn('INITIAL_SESSION',null);});
  const poll = () => {if (active && document.visibilityState !== 'hidden') void owner.read().then(reconcile).catch(()=>undefined);};
  const changed = (e: StorageEvent) => {if(e.storageArea === localStorage && (!e.key || isSessionSlot(e.key))) reconcile();};
  const timer = window.setInterval(poll,30_000);
  // A restored document may have missed every storage/channel notification.
  // Reconcile the selected slot without starting a refresh on the restore hint.
  const restored = (event: PageTransitionEvent) => { if (active && event.persisted && document.visibilityState !== 'hidden') reconcile(); };
  window.addEventListener('pageshow',restored);
  window.addEventListener('storage',changed); document.addEventListener('visibilitychange',poll);
  return {data:{subscription:{unsubscribe(){active=false; subscribers.delete(fn); window.clearInterval(timer); window.removeEventListener('pageshow',restored); window.removeEventListener('storage',changed); document.removeEventListener('visibilitychange',poll);}}}};
}
function createAppClient(url: string, anonKey: string) {
  const owner = getSessionOwner();
  const auth = {
    getSession: () => owner.read(), getSessionWhile: (allowed: () => boolean) => owner.readWhile(allowed), onAuthStateChange: subscribe,
    getUser: async () => { const {data} = await owner.read();
      return data.session ? requestSupabaseUser(data.session.access_token,data.session.user.id,{method:'GET'}) : {data:{user:null},error:new Error('Sign in again.')}; },
    resend: (args: Parameters<InstanceType<typeof AuthClient>['resend']>[0]) => privateCall(a => a.resend(args)),
    resetPasswordForEmail: (email: string, options: {redirectTo:string}) => privateCall(a => a.resetPasswordForEmail(email,options)),
    signInWithOtp: (args: Parameters<InstanceType<typeof AuthClient>['signInWithOtp']>[0]) => privateCall(a => a.signInWithOtp(args)),
    admin: {signOut: (token: string, scope: 'local') => privateCall(a => a.admin.signOut(token,scope))},
  };
  // Lazy: supabase-js calls accessToken on construction. No shared SDK auth client.
  const makeData = () => createClient(url,anonKey,{accessToken:async () => (await auth.getSession()).data.session?.access_token ?? null});
  let data: ReturnType<typeof makeData> | undefined;
  return {auth, get from() { data ??= makeData(); return data.from.bind(data); }};
}
export function getSupabaseClient() {
  const {anonKey,url} = readEnv();
  return anonKey && url ? supabaseClient ??= createAppClient(url,anonKey) : null;
}

export function isSupabaseConfigured() {
  const { anonKey, url } = readEnv();
  return Boolean(anonKey && url);
}

// These SDK operations save and notify *before* their promises resolve. Keep
// them private until the App accepts the exact response and checks policy.
function privateEmailAuth(detectSessionInUrl = false, transport?: typeof fetch) {
  const { anonKey, url } = readEnv();
  if (!anonKey || !url) throw new Error("Supabase auth is not configured.");
  return new AuthClient({ url: `${url.replace(/\/$/, "")}/auth/v1`, headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    persistSession: false, autoRefreshToken: false, skipAutoInitialize: true, detectSessionInUrl, fetch: transport,
    storageKey: `cova-private-email-${crypto.randomUUID()}` });
}

async function privateCall<T>(fn: (auth: InstanceType<typeof AuthClient>) => Promise<T>) {
  const auth = privateEmailAuth(); try {return await fn(auth);} finally {await auth.dispose();}
}
let emailClaimed = false;
export function hasTypedEmailCallback() {
  return !!initialAuthCallback.accessToken && ['signup','magiclink','invite','email_change','email'].includes(initialAuthCallback.type || '');
}
export async function readTypedEmailSession() {
  if (emailClaimed || !hasTypedEmailCallback()) return null;
  emailClaimed = true;
  const auth = privateEmailAuth(true);
  try {
    const {error} = await auth.initialize(); if (error) throw error;
    const {data} = await auth.getSession();
    return data.session && isSupabaseAuthCallback(data.session.access_token) ? data.session : null;
  } finally {await auth.dispose();}
}
export async function readRecoverySession() {
  if (recoveryClaimed || !initialAuthCallback.accessToken || !hasSupabasePasswordRecoveryCallbackMarker()) return null;
  recoveryClaimed = true;
  const auth = privateEmailAuth(true);
  try {
    const { error } = await auth.initialize();
    if (error) throw error;
    const { data } = await auth.getSession();
    return data.session && isSupabasePasswordRecoveryCallback(data.session.access_token) ? data.session : null;
  } finally { await auth.dispose(); }
}

export async function signUpWithSupabasePassword(email: string, password: string, redirectTo: string) {
  const auth = privateEmailAuth();
  try { return await auth.signUp({ email, password, options: { emailRedirectTo: redirectTo } }); }
  finally { await auth.dispose(); }
}

export async function signInWithSupabasePassword(email: string, password: string) {
  const auth = privateEmailAuth();
  try { return await auth.signInWithPassword({ email, password }); }
  finally { await auth.dispose(); }
}

export async function resendSupabaseSignupConfirmation(email: string, redirectTo: string) {
  const client = getSupabaseClient();
  if (!client) {
    return { data: { messageId: null }, error: new Error("Supabase auth is not configured.") };
  }

  return client.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: redirectTo },
  });
}

export async function sendSupabasePasswordReset(email: string, redirectTo: string) {
  const client = getSupabaseClient();
  if (!client) {
    return { data: {}, error: new Error("Supabase auth is not configured.") };
  }

  return client.auth.resetPasswordForEmail(email, { redirectTo });
}

export async function verifySupabaseRecoveryIdentity(accessToken: string, expectedUserId: string) {
  return requestSupabaseUser(accessToken, expectedUserId, { method: "GET" });
}

export async function updateSupabasePassword(password: string, accessToken: string, expectedUserId: string) {
  return requestSupabaseUser(accessToken, expectedUserId, {
    method: "PUT",
    body: JSON.stringify({ password }),
  });
}

async function requestSupabaseUser(accessToken: string, expectedUserId: string, init: { method: "GET" | "PUT"; body?: string }) {
  const { anonKey, url } = readEnv();
  if (!anonKey || !url || !accessToken || !expectedUserId) {
    return { data: { user: null }, error: new Error("Password recovery is not available.") };
  }

  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/auth/v1/user`, {
      method: init.method,
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: init.body,
      signal: AbortSignal.timeout(10_000),
    });
    const payload = await response.json().catch(() => null) as (User & { message?: string; msg?: string; error_description?: string }) | null;
    if (!response.ok) {
      return { data: { user: null }, error: new Error(payload?.message || payload?.msg || payload?.error_description || "Password recovery failed.") };
    }
    if (!payload?.id || payload.id !== expectedUserId) {
      return { data: { user: null }, error: new Error("The password reset identity changed. Request a new reset link.") };
    }
    return { data: { user: payload }, error: null };
  } catch (error) {
    return { data: { user: null }, error: error instanceof Error ? error : new Error("Password recovery failed.") };
  }
}

export async function sendSupabaseLoginLink(email: string, redirectTo: string) {
  const client = getSupabaseClient();
  if (!client) {
    return { data: { messageId: null, session: null, user: null }, error: new Error("Supabase auth is not configured.") };
  }

  return client.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: redirectTo,
      shouldCreateUser: false,
    },
  });
}

// Unlike auth.signOut(), this endpoint takes the captured bearer, never reads
// or removes browser storage, and never emits an unqualified SIGNED_OUT.
export async function signOutSupabase(session: Session) {
  const client = getSupabaseClient();
  if (!client || !sessionIdentity(session)) return { error: new Error("Cannot identify the session to revoke.") };
  return client.auth.admin.signOut(session.access_token, "local");
}

export function getSupabaseUserPlan(user: User) {
  return typeof user.app_metadata?.plan === "string" ? user.app_metadata.plan : "";
}
