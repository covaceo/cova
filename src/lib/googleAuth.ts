import { AuthClient, type Session } from "@supabase/supabase-js";
import { getSessionOwner } from "./supabaseClient";

const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;

export function isGoogleAuthEnabled(supabaseReady: boolean, demo: boolean) {
  return env?.VITE_GOOGLE_AUTH_ENABLED === "true" && supabaseReady && !demo;
}

type Mode = "signup" | "login";
const destinations = ["dashboard", "import", "rules", "coach", "ask-cova", "pricing"] as const;
type Destination = typeof destinations[number];
function isDestination(value: string): value is Destination { return destinations.some(section => section === value); }
type Attempt = { id: string; mode: Mode; section: Destination; startedAt: number; previous: ReturnType<ReturnType<typeof getSessionOwner>["capture"]> };
const attemptKey = "cova-google-attempt-v1";
const activeKey = "cova-google-active-v1";
const blockedKey = "cova-google-require-sign-in-v1";
export function requiresFreshSignIn(win = window) {
  try { return win.sessionStorage.getItem(blockedKey) === "1"; } catch { return true; }
}
export function requireFreshSignIn(win = window) {
  win.sessionStorage.setItem(blockedKey, "1");
}
export function allowAcceptedSignIn(win = window) {
  try { win.sessionStorage.removeItem(blockedKey); } catch { /* Reload remains fail-closed. */ }
}
const storageKey = (id: string) => `cova-google-pkce-${id}`;
const verifierKey = (id: string) => `${storageKey(id)}-code-verifier`;

function readAttempt(win: Window): Attempt | null {
  const value = JSON.parse(win.sessionStorage.getItem(attemptKey) || "null");
  return typeof value?.id === "string" && /^[a-f0-9-]{36}$/.test(value.id) ? value : null;
}

function current(attempt: Attempt, win: Window) {
  const age = Date.now() - attempt.startedAt;
  try {
    return (attempt.mode === "login" || attempt.mode === "signup") && isDestination(attempt.section)
      && Number.isFinite(attempt.startedAt) && age >= 0 && age < 30 * 60_000
      && readAttempt(win)?.id === attempt.id && win.localStorage.getItem(activeKey) === attempt.id
      && getSessionOwner(win.localStorage).matchesAttempt(attempt.previous);
  } catch { return false; }
}

function clearAttempt(attempt: Attempt, win: Window) {
  win.sessionStorage.removeItem(verifierKey(attempt.id));
  if (readAttempt(win)?.id === attempt.id) win.sessionStorage.removeItem(attemptKey);
  // The shared generation is not ours to remove: another tab can start between
  // a read and a remove. It contains only a nonce; the next ceremony replaces it.
}

export function cancelGoogleSignIn(allTabs = false, win = window) {
  try {
    if (allTabs) win.localStorage.removeItem(activeKey);
    const attempt = readAttempt(win);
    if (attempt) clearAttempt(attempt, win);
  } catch { /* A missing or unreadable transaction cannot authorize a return. */ }
}

// This client may persist only its tab's verifier, never a session or Google tokens.
// Typed email links use their own private implicit-flow client.
function pkceClient(attempt: Attempt, win: Window) {
  const key = verifierKey(attempt.id);
  const anonKey = env!.VITE_SUPABASE_ANON_KEY!;
  return new AuthClient({
    url: `${env!.VITE_SUPABASE_URL!.replace(/\/$/, "")}/auth/v1`,
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    flowType: "pkce", detectSessionInUrl: false, autoRefreshToken: false, skipAutoInitialize: true,
    storageKey: storageKey(attempt.id), persistSession: true,
    storage: {
      getItem: name => name === key ? win.sessionStorage.getItem(key) : null,
      setItem: (name, value) => { if (name === key && current(attempt, win)) win.sessionStorage.setItem(key, value); },
      removeItem: name => { if (name === key) win.sessionStorage.removeItem(key); },
    },
  });
}

function configured(demo: boolean) {
  return isGoogleAuthEnabled(Boolean(env?.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY), demo);
}

export async function startGoogleSignIn(mode: Mode, demo: boolean, win = window) {
  if (!configured(demo) || !win.crypto?.subtle || !win.navigator?.locks) throw new Error("Google sign-in is unavailable.");
  cancelGoogleSignIn(false, win);
  const hash = win.location.hash.slice(1);
  const section = isDestination(hash) ? hash : "dashboard";
  const attempt: Attempt = { id: win.crypto.randomUUID(), mode, section, startedAt: Date.now(), previous: getSessionOwner(win.localStorage).capture() };
  const auth = pkceClient(attempt, win);
  try {
    win.sessionStorage.setItem(attemptKey, JSON.stringify(attempt));
    win.localStorage.setItem(activeKey, attempt.id);
    const { data, error } = await auth.signInWithOAuth({ provider: "google", options: {
      redirectTo: `${win.location.origin}/`, skipBrowserRedirect: true,
    } });
    if (error || !data.url || !current(attempt, win) || !win.sessionStorage.getItem(verifierKey(attempt.id))) throw new Error("Google sign-in did not start.");
    win.location.assign(data.url);
  } catch (error) {
    clearAttempt(attempt, win);
    throw error;
  } finally {
    await auth.dispose();
  }
}

export type GoogleReturn =
  | { ok: true; token: string; owner: string; session: Session; isCurrent: () => boolean; section: Destination; mode: Mode }
  | { ok: false; notice: string };
const incomplete: GoogleReturn = { ok: false, notice: "Google sign-in didn’t finish. Try again or use your email." };

// Capture/clean the return before the ordinary SDK reads the URL. Never give
// an ambient session authority merely because a redirect or saved intent exists.
export function captureGoogleReturn(win = window) {
  if (win.location?.pathname !== "/") return null;
  const search = new URLSearchParams(win.location.search);
  const hash = new URLSearchParams(win.location.hash.slice(1));
  const providerTokens = [search, hash].some(params => params.has("provider_token") || params.has("provider_refresh_token"));
  if (win.location.hash === "#stop-history") {
    const callback = ["code", "type", "access_token", "refresh_token", "provider_token", "provider_refresh_token", "token_hash", "error", "error_description", "error_code"].some(key => search.has(key));
    if (!callback) return null;
    win.history.replaceState(win.history.state, "", "/");
    try { requireFreshSignIn(win); } catch { /* blocked storage cannot authorize a workspace */ }
    cancelGoogleSignIn(false, win);
    return async () => incomplete;
  }
  // Genuine typed email/recovery links retain the existing SDK flow.
  if (!providerTokens && (search.has("type") || hash.has("type"))) return null;
  const code = search.get("code");
  const errorCode = search.get("error") || hash.get("error") || search.get("error_code") || hash.get("error_code");
  let pending = false;
  try { pending = Boolean(win.sessionStorage.getItem(attemptKey)); } catch { /* fail closed */ }
  if (!providerTokens && ((!pending && env?.VITE_GOOGLE_AUTH_ENABLED !== "true") || (!code && !(pending && errorCode)))) return null;
  win.history.replaceState(win.history.state, "", "/");
  try { win.sessionStorage.setItem(blockedKey, "1"); } catch { return async () => incomplete; }
  let job: Promise<GoogleReturn> | undefined;
  return (demo: boolean) => job ??= finish(demo).catch(() => incomplete);

  async function finish(demo: boolean): Promise<GoogleReturn> {
    let attempt: Attempt | null = null;
    let staged = false;

    try {
      attempt = readAttempt(win);
      if (errorCode === "access_denied") return { ok: false, notice: "Google sign-in was canceled. Try again or use your email." };
      if (providerTokens || !code || errorCode || search.getAll("code").length !== 1) return incomplete;
      if (!configured(demo) || !attempt || !current(attempt, win)) return incomplete;
      const key = verifierKey(attempt.id);
      const verifier: unknown = JSON.parse(win.sessionStorage.getItem(key) || "null");
      if (typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return incomplete;
      win.sessionStorage.removeItem(key);
      // The SDK broadcasts the entire exchange result before returning it. Only
      // hand the private validator the two Cova tokens, never Google's provider credentials.
      const response = await fetch(`${env!.VITE_SUPABASE_URL!.replace(/\/$/, "")}/auth/v1/token?grant_type=pkce`, {
        method: "POST", headers: { apikey: env!.VITE_SUPABASE_ANON_KEY!, "Content-Type": "application/json" },
        body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
        redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20000),
      });
      if (!response.ok || !current(attempt, win)) return incomplete;
      const { access_token, refresh_token, user } = await response.json();
      if (typeof access_token !== "string" || !access_token || typeof refresh_token !== "string" || !refresh_token || !user?.id || !user.email || !current(attempt, win)) return incomplete;
      // setSession writes and notifies *before* resolving. A non-persistent SDK
      // client has private memory and no BroadcastChannel, even if canceled mid-GET.
      const isolated = new AuthClient({ url: `${env!.VITE_SUPABASE_URL!.replace(/\/$/, "")}/auth/v1`,
        headers: { apikey: env!.VITE_SUPABASE_ANON_KEY! }, storageKey: storageKey(attempt.id),
        persistSession: false, detectSessionInUrl: false, autoRefreshToken: false, skipAutoInitialize: true });
      try {
        const { data, error } = await isolated.setSession({ access_token, refresh_token });
        const verified = data.session, ownerAttempt = attempt;
        const isCurrent = () => current(ownerAttempt, win);
        if (error || !verified?.user.email || verified.user.id !== user.id || !isCurrent()) return incomplete;
        // setSession can refresh an expired input. Allowlist the Cova session
        // fields even in that case; never publish optional provider credentials.
        const session = { access_token: verified.access_token, refresh_token: verified.refresh_token, expires_at: verified.expires_at,
          expires_in: verified.expires_in, token_type: verified.token_type, user: verified.user };
        staged = true;
        return { ok: true, token: session.access_token, owner: session.user.id, session, isCurrent, section: attempt.section, mode: attempt.mode };
      } finally { await isolated.dispose(); }
    } catch {
      return incomplete;
    } finally {
      try { if (attempt && !staged) clearAttempt(attempt, win); } catch { /* storage may have become unavailable */ }

    }
  }
}
