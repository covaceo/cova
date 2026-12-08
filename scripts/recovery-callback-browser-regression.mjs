import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer as createViteServer } from "vite";

process.env.VITE_SUPABASE_URL = "https://synthetic.supabase.test";
process.env.VITE_SUPABASE_ANON_KEY = "synthetic-anon-key";
process.env.VITE_ENABLE_DEMO_PREVIEW = "false";

const chromePath = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const withDeadline = async (label, operation, timeoutMs = 5_000) => {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms.`)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};
let profileDir = "";
let vite;
let server;
let serverPort = 0;
let chrome;
let chromeError;
let stderr = "";
let cdp;
let primaryError;

async function waitForDevToolsActivePort(timeoutMs = 10_000) {
  const activePortPath = join(profileDir, "DevToolsActivePort");
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (chromeError) throw chromeError;
    if (!chrome) throw new Error("Owned Chrome was not started.");
    if (chrome.exitCode !== null) throw new Error(`Owned Chrome exited before DevTools was ready (${chrome.exitCode}). ${stderr}`);
    try {
      const [portLine] = (await readFile(activePortPath, "utf8")).split(/\r?\n/);
      const port = Number(portLine);
      if (Number.isInteger(port) && port > 0 && port < 65_536) return port;
    } catch {}
    await sleep(75);
  }
  throw new Error("Owned Chrome did not publish DevToolsActivePort.");
}

async function waitForJson(url, timeoutMs = 10_000) {
  const started = Date.now();
  let lastError;
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
      lastError = new Error(`${response.status} ${response.statusText}`);
    } catch (error) { lastError = error; }
    await sleep(100);
  }
  throw lastError || new Error(`Timed out waiting for ${url}`);
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.addEventListener("open", () => resolve({
      events,
      send(method, params = {}) {
        const callId = ++id;
        ws.send(JSON.stringify({ id: callId, method, params }));
        return new Promise((resolveCall, rejectCall) => pending.set(callId, { resolveCall, rejectCall, method }));
      },
      close() {
        if (ws.readyState === WebSocket.CLOSED) return Promise.resolve();
        return new Promise((resolveClose, rejectClose) => {
          ws.addEventListener("close", resolveClose, { once: true });
          ws.addEventListener("error", rejectClose, { once: true });
          ws.close();
        });
      },
    }), { once: true });
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (!message.id) { events.push(message); return; }
      const callback = pending.get(message.id);
      if (!callback) return;
      pending.delete(message.id);
      if (message.error) callback.rejectCall(new Error(`${callback.method}: ${message.error.message}`));
      else callback.resolveCall(message.result || {});
    });
    ws.addEventListener("error", reject, { once: true });
  });
}

async function waitForChromeExit(timeoutMs = 5_000) {
  if (!chrome || chromeError && !chrome.pid) return true;
  const started = Date.now();
  while (chrome.exitCode === null && Date.now() - started < timeoutMs) await sleep(50);
  return chrome.exitCode !== null;
}

async function terminateChrome() {
  if (!chrome || chromeError && !chrome.pid) return;
  if (chrome.exitCode === null && cdp) {
    await Promise.race([cdp.send("Browser.close").catch(() => {}), sleep(500)]);
    if (await waitForChromeExit(3_000)) return;
  }
  if (chrome.exitCode === null && process.platform === "win32" && chrome.pid) {
    await new Promise((resolve, reject) => execFile("taskkill.exe", ["/PID", String(chrome.pid), "/T", "/F"], async (error) => {
      if (!error || await waitForChromeExit(1_000)) resolve();
      else reject(error);
    }));
  }
  if (!await waitForChromeExit()) throw new Error("Owned Chrome did not exit.");
}

async function confirmPortClosed(port) {
  if (!port) return;
  const probe = createHttpServer();
  try {
    await new Promise((resolve, reject) => {
      probe.once("error", reject);
      probe.listen(port, "127.0.0.1", resolve);
    });
  } finally {
    if (probe.listening) {
      await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
    }
  }
}

function base64Url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

const mismatchedRecovery = process.argv.includes("--mismatched") || process.env.COVA_QA_MISMATCHED_RECOVERY === "true";
const reloadRecovery = process.argv.includes("--reload");
const ordinaryReload = process.argv.includes("--ordinary-reload");
const forgedRecoveryMarker = process.argv.includes("--forged-marker");
const providerFixture = ordinaryReload || forgedRecoveryMarker;
const now = Math.floor(Date.now() / 1_000);
const accessToken = `${base64Url({ alg: "none", typ: "JWT" })}.${base64Url({ amr: [{ method: "otp", timestamp: now }], aud: "authenticated", email: "recovery@example.com", exp: now + 3_600, iat: now, role: "authenticated", session_id: "session-recovery", sub: "user-recovery" })}.synthetic-recovery`;
const mismatchedAccessToken = `${base64Url({ alg: "none", typ: "JWT" })}.${base64Url({ amr: [{ method: "otp", timestamp: now }], aud: "authenticated", email: "other@example.com", exp: now + 3_600, iat: now, role: "authenticated", session_id: "session-other", sub: "user-other" })}.synthetic-other`;
const ordinaryAccessToken = `${base64Url({ alg: "none", typ: "JWT" })}.${base64Url({ amr: [{ method: "password", timestamp: now }], aud: "authenticated", email: "recovery@example.com", exp: now + 3_600, iat: now, role: "authenticated", session_id: "session-ordinary", sub: "user-recovery" })}.synthetic-ordinary`;
const buildCallbackHash = (token, refreshToken) => new URLSearchParams({
  access_token: token,
  expires_in: "3600",
  refresh_token: refreshToken,
  token_type: "bearer",
  type: "recovery",
}).toString();
const callbackHash = buildCallbackHash(accessToken, "synthetic-refresh-token");
const mismatchedCallbackHash = buildCallbackHash(mismatchedAccessToken, "synthetic-other-refresh-token");

try {
  profileDir = await mkdtemp(join(tmpdir(), "cova-recovery-browser-"));
  server = createHttpServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string" && address.port > 0, "Vite did not publish an owned port.");
  serverPort = address.port;
  vite = await createViteServer({
    clearScreen: false,
    configLoader: 'runner', envDir: false, cacheDir: join(profileDir, 'vite-cache'),
    logLevel: "silent",
    plugins: [{
      name: "cova-recovery-mismatch-entry",
      resolveId(id) {
        if (id === "/@cova/recovery-mismatch-entry") return "\0cova-recovery-mismatch-entry";
        if (id === "/@cova/ordinary-reload-entry") return "\0cova-ordinary-reload-entry";
        return null;
      },
      load(id) {
        if (id === "\0cova-ordinary-reload-entry") {
          return `
            import React from 'react';
            import ReactDom from 'react-dom/client';
            const user = {
              id: 'user-recovery', aud: 'authenticated', role: 'authenticated', email: 'recovery@example.com',
              email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email', providers: ['email'] },
              user_metadata: {}, identities: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
            };
            localStorage.setItem('cova-supabase-auth-v1', JSON.stringify({
              access_token: ${JSON.stringify(ordinaryAccessToken)}, expires_at: ${now + 3_600}, expires_in: 3600,
              refresh_token: 'synthetic-ordinary-refresh-token', token_type: 'bearer', user,
            }));
            localStorage.setItem('cova-auth-session-v1', JSON.stringify({
              email: user.email, mode: 'login', plan: 'free', providerSessionId: 'session-ordinary',
              signedInAt: new Date().toISOString(), source: 'supabase', subscriptionStatus: 'none', userId: user.id,
            }));
            ${forgedRecoveryMarker ? "localStorage.removeItem('cova-auth-session-v1'); localStorage.setItem('cova-supabase-recovery-v1', JSON.stringify({ fingerprint: 'session:session-ordinary', userId: user.id }));" : ""}
            const sharedSeed = new Map(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)]));
            const writesAtSeed = window.__sharedMutations;
            window.__seedIntact = () => window.__sharedMutations === writesAtSeed && Object.keys(localStorage).length === sharedSeed.size && [...sharedSeed].every(([k,v])=>localStorage.getItem(k)===v);
            const { default: App } = await import('/src/App.tsx');
            ReactDom.createRoot(document.getElementById('root')).render(React.createElement(App));
          `;
        }
        if (id !== "\0cova-recovery-mismatch-entry") return null;
        return `
          import React from 'react';
          import ReactDom from 'react-dom/client';
          import App from '/src/App.tsx';
          history.replaceState(null, '', location.pathname + '#${mismatchedCallbackHash}');
          ReactDom.createRoot(document.getElementById('root')).render(React.createElement(App));
        `;
      },
    }],
    server: { middlewareMode: true, hmr: false, ws: {server, clientPort: serverPort}, fs: {allow: [process.cwd(), await realpath("node_modules"), profileDir]} },
  });
  server.on("request", (request, response) => {
    const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
    if (requestUrl.pathname === "/__cova_recovery_mismatch__.html") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end('<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/@cova/recovery-mismatch-entry"></script></body></html>');
      return;
    }
    if (requestUrl.pathname === "/__cova_ordinary_reload__.html") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end('<!doctype html><html><head><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/@cova/ordinary-reload-entry"></script></body></html>');
      return;
    }
    if (requestUrl.pathname === "/__cova_qa_http_error__") {
      response.writeHead(503, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: "QA_INJECTED_HTTP_ERROR" }));
      return;
    }
    vite.middlewares(request, response);
  });
  // The loopback HTTP and Vite WebSocket use one owned listener.
  const origin = `http://cova.localhost:${address.port}`;
  chrome = spawn(chromePath, [
    "--headless=new", "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=cova.localhost;localhost;127.0.0.1",
    "--host-resolver-rules=MAP cova.localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "about:blank",
  ], { stdio: ["ignore", "pipe", "pipe"] });
  chrome.once("error", (error) => { chromeError = error; });
  chrome.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

  const cdpPort = await waitForDevToolsActivePort();
  await waitForJson(`http://127.0.0.1:${cdpPort}/json/version`);
  const targets = await waitForJson(`http://127.0.0.1:${cdpPort}/json/list`);
  const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
  assert.ok(page, "No Chrome page target.");
  cdp = await connectCdp(page.webSocketDebuggerUrl);
  const send = cdp.send;
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Runtime exception");
    return result.result.value;
  };
  const waitFor = async (expression, timeoutMs = 10_000) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (await evaluate(`Boolean(${expression})`)) return;
      await sleep(50);
    }
    throw new Error(`Timed out waiting for ${expression}`);
  };


  await Promise.all([send("Page.enable"), send("Runtime.enable"), send("Log.enable"), send("Network.enable")]);
  const injectConsoleError = process.env.COVA_QA_INJECT_CONSOLE_ERROR === "true";
  const injectRuntimeException = process.env.COVA_QA_INJECT_RUNTIME_EXCEPTION === "true";
  const forceRequestMethod = process.env.COVA_QA_FORCE_REQUEST_METHOD === "PUT" ? "PUT" : "";
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      if (window !== window.top) return;
      window.__covaRecoveryRequests = [];
      window.__covaAuthSessionWrites = 0;
      window.__covaWorkspaceEverRendered = false;
      window.__covaRecoveryEverRendered = false;
      const nativeFetch = window.fetch.bind(window);
      // Compare in the page; only counts and booleans leave it.
      const originalShared = new Map(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)]));
      // auth-js tests localStorage writability by writing a random key as its
      // own value, then removing exactly that key. It carries no session data.
      const probes=new Set();
      window.__unchangedShared = () => !probes.size && Object.keys(localStorage).length === originalShared.size && [...originalShared].every(([k,v])=>localStorage.getItem(k)===v);
      window.__sharedMutations = 0;
      for (const name of ['removeItem','clear']) {
        const original=Storage.prototype[name];Storage.prototype[name]=function(...args){
          if(this===localStorage && !(name==='removeItem' && probes.delete(args[0])))window.__sharedMutations++;
          return original.apply(this,args);
        };
      }
      const nativeSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (this === localStorage) {
          if (/^lswt-[0-9.e+-]+$/.test(key) && key === value && this.getItem(key) === null) probes.add(key);
          else window.__sharedMutations++;
          if (key === 'cova-auth-session-v1') window.__covaAuthSessionWrites++;
        }
        return nativeSetItem.call(this, key, value);
      };
      const workspaceObserver = new MutationObserver(() => {
        if (document.querySelector('.workspace-sidebar, .workspace-shell')) window.__covaWorkspaceEverRendered = true;
        if (document.querySelector('[role="dialog"] h2')?.textContent?.trim() === 'Set a new password') window.__covaRecoveryEverRendered = true;
      });
      workspaceObserver.observe(document, { childList: true, subtree: true });
      ${injectConsoleError ? "console.error('QA_INJECTED_CONSOLE_ERROR');" : ""}
      ${injectRuntimeException ? "setTimeout(() => { throw new Error('QA_INJECTED_RUNTIME_EXCEPTION'); }, 0);" : ""}
      const user = {
        id: 'user-recovery', aud: 'authenticated', role: 'authenticated', email: 'recovery@example.com',
        email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email', providers: ['email'] },
        user_metadata: {}, identities: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      };
      const otherUser = { ...user, id: 'user-other', email: 'other@example.com' };
      window.fetch = async (input, init = {}) => {
        const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const url = new URL(raw, location.href);
        const actualMethod = String(init.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase();
        const method = ${JSON.stringify(forceRequestMethod)} || actualMethod;
        window.__covaRecoveryRequests.push({ host: url.hostname, path: url.pathname, method });
        if (url.hostname === 'synthetic.supabase.test' && url.pathname === '/auth/v1/user' && actualMethod === 'GET') {
          const authorization = new Headers(init.headers || (typeof input === 'object' ? input.headers : undefined)).get('Authorization') || '';
          return new Response(JSON.stringify(authorization.endsWith(${JSON.stringify(mismatchedAccessToken)}) ? otherUser : user), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.hostname === 'synthetic.supabase.test' && url.pathname === '/auth/v1/user') {
          return new Response(JSON.stringify({ error: 'unexpected user mutation' }), { status: 405, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.hostname === 'synthetic.supabase.test' && url.pathname.includes('/auth/v1/token')) {
          return new Response(JSON.stringify({ error: 'unexpected token exchange' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.hostname === 'synthetic.supabase.test' && url.pathname === '/rest/v1/user_profiles' && actualMethod === 'GET') {
          return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.origin === location.origin && url.pathname === '/api/auth/consent') {
          return new Response(JSON.stringify({ accepted: true, privacyVersion: ${JSON.stringify(privacyVersion)}, termsVersion: ${JSON.stringify(termsVersion)} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.origin === location.origin && url.pathname === '/api/passport' && actualMethod === 'POST') { const body=JSON.parse(init.body); if(body.action!=='plan') throw Error('Unexpected Passport action in auth fixture'); return new Response(JSON.stringify({plan:{id:1,created_at:new Date().toISOString(),limits:body.limits}}),{status:200,headers:{'Content-Type':'application/json'}}); }
        if (url.origin !== location.origin) throw Error("Non-loopback fixture request blocked");
        return nativeFetch(input, init);
      };
    })();`,
  });
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, screenWidth: 1280, screenHeight: 800 });
  const pathname = providerFixture ? "/__cova_ordinary_reload__.html" : mismatchedRecovery ? "/__cova_recovery_mismatch__.html" : "/";
  const navigationUrl = providerFixture ? `${origin}${pathname}#dashboard` : `${origin}${pathname}?recoveryBrowser=1#${callbackHash}`;
  await send("Page.navigate", { url: navigationUrl });
  await waitFor("document.readyState === 'complete'", 45_000);
  if (ordinaryReload) {
    await waitFor("Boolean(document.querySelector('.workspace-sidebar')) && window.__covaRecoveryRequests.some(r => r.host === 'synthetic.supabase.test' && r.path === '/rest/v1/user_profiles' && r.method === 'GET')", 45_000);
  } else if (forgedRecoveryMarker) {
    await waitFor("document.querySelector('#root')?.childElementCount > 0 && typeof window.__seedIntact === 'function'", 45_000);
  } else if (mismatchedRecovery) {
    await waitFor("document.querySelector('#root')?.childElementCount > 0 && (window.__covaRecoveryEverRendered || (location.hash === '' && localStorage.getItem('cova-supabase-auth-v1') === null))", 45_000);
  } else {
    await waitFor("document.querySelector('[role=\"dialog\"] h2')?.textContent?.trim() === 'Set a new password'", 45_000);
  }

  const readState = () => evaluate(`(() => ({
    appMounted: Boolean(document.querySelector('#root')?.childElementCount),
    dialogLabel: document.querySelector('[role="dialog"]')?.getAttribute('aria-label') ?? null,
    heading: document.querySelector('[role="dialog"] h2')?.textContent?.trim() ?? null,
    urlHash: location.hash.includes('=') ? '(unscrubbed)' : location.hash,
    urlPathname: location.pathname,
    workspaceVisible: Boolean(document.querySelector('.workspace-sidebar, .workspace-shell')),
    workspaceEverRendered: window.__covaWorkspaceEverRendered,
    recoveryEverRendered: window.__covaRecoveryEverRendered,
    appSessionPresent: localStorage.getItem('cova-auth-session-v1') !== null,
    appSessionWrites: window.__covaAuthSessionWrites,
    providerSessionPresent: localStorage.getItem('cova-supabase-auth-v1') !== null,
    recoveryMarkerPresent: localStorage.getItem('cova-supabase-recovery-v1') !== null,
    requests: window.__covaRecoveryRequests,
  }))()`);
  const expectedState = mismatchedRecovery || forgedRecoveryMarker ? {
    appMounted: true,
    dialogLabel: forgedRecoveryMarker ? "Sign in to Cova" : null,
    heading: forgedRecoveryMarker ? "Sign in to Cova" : null,
    urlHash: forgedRecoveryMarker ? "#overview" : "",
    urlPathname: forgedRecoveryMarker ? "/__cova_ordinary_reload__.html" : "/__cova_recovery_mismatch__.html",
    workspaceVisible: false,
    workspaceEverRendered: false,
    recoveryEverRendered: false,
    appSessionPresent: false,
    appSessionWrites: forgedRecoveryMarker ? 1 : 0,
    providerSessionPresent: forgedRecoveryMarker,
    recoveryMarkerPresent: forgedRecoveryMarker,
    requests: forgedRecoveryMarker ? [] : [{ host: "synthetic.supabase.test", path: "/auth/v1/user", method: "GET" }],
  } : {
    appMounted: true,
    dialogLabel: "Reset Cova password",
    heading: "Set a new password",
    urlHash: "",
    urlPathname: "/",
    workspaceVisible: false,
    workspaceEverRendered: false,
    recoveryEverRendered: true,
    appSessionPresent: false,
    appSessionWrites: 0,
    providerSessionPresent: false,
    recoveryMarkerPresent: false,
    requests: [{ host: "synthetic.supabase.test", path: "/auth/v1/user", method: "GET" }],
  };
  if (forgedRecoveryMarker) {
    assert.ok(await evaluate("window.__seedIntact()"), "An unproven marker cannot publish or destroy an installed provider row.");
    // Security is immediate; the sign-in dialog mounts in a subsequent React commit.
    const initial = await readState();
    const { dialogLabel: _initialDialog, heading: _initialHeading, ...immediateBoundary } = initial;
    const { dialogLabel: _expectedDialog, heading: _expectedHeading, ...expectedBoundary } = expectedState;
    assert.deepEqual(immediateBoundary, expectedBoundary, "Forged markers must fail closed before sign-in presentation settles.");
    // An untrusted marker must not authorize recovery. Whether startup also opens
    // ordinary sign-in is presentation-only and depends on provider invalidation
    // ordering. Exercise the real sign-in action instead of requiring an incidental
    // auto-open. The immediate boundary above and ever-rendered checks stay strict.
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    if ((await readState()).dialogLabel !== "Sign in to Cova") {
      await waitFor("[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Sign in' && !b.closest('[inert]'))");
      const point = await evaluate(`(() => {
        const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Sign in' && !b.closest('[inert]'));
        button.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const r = button.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    }
    await waitFor("document.querySelector('[role=\"dialog\"] h2')?.textContent?.trim() === 'Sign in to Cova'", 15_000);
  }
  if (ordinaryReload) {
    const normalizeOrdinary = state => { const planRequests=state.requests.filter(r=>r.path==="/api/passport"); assert.ok(planRequests.length<=1 && planRequests.every(r=>r.method==="POST" && r.host==="cova.localhost")); return {...state,requests:state.requests.filter(r=>r.path!=="/api/passport")}; };
    const ordinaryState = {
      appMounted: true,
      dialogLabel: null,
      heading: null,
      urlHash: "#dashboard",
      urlPathname: "/__cova_ordinary_reload__.html",
      workspaceVisible: true,
      workspaceEverRendered: true,
      recoveryEverRendered: false,
      appSessionPresent: true,
      appSessionWrites: 2,
      providerSessionPresent: true,
      recoveryMarkerPresent: false,
      requests: [
        { host: "cova.localhost", path: "/api/auth/consent", method: "GET" },
        { host: "synthetic.supabase.test", path: "/rest/v1/user_profiles", method: "GET" },
      ],
    };
    assert.deepEqual(normalizeOrdinary(await readState()), ordinaryState, "A matching validated Cova/Supabase session must survive ordinary reload validation.");
    const freshAccountStats = await evaluate(`(() => {
      const tradeLedgers = Object.keys(localStorage).flatMap((key) => {
        try {
          const value = JSON.parse(localStorage.getItem(key) || 'null');
          return Array.isArray(value?.trades) ? [value.trades.length] : [];
        } catch {
          return [];
        }
      });
      const bodyText = document.body.innerText;
      return {
        derivedStatsVisible: Boolean(document.querySelector('#overview-widgets, #equity-curve, [data-dashboard-trade-count]')) || ['Cova Score', 'Reported P&L', 'Risk needs attention', '0 trades checked'].some(copy=>document.querySelector('.dashboard-workspace').innerText.includes(copy)),
        scoreLabel: document.querySelector('.workspace-risk-status')?.getAttribute('aria-label'),
        emptyStateVisible: Boolean(document.querySelector('[data-dashboard-empty="true"]')),
        riskStatus: document.querySelector('.workspace-risk-status strong')?.textContent?.trim() ?? null,
        sampleAnalysisVisible: bodyText.includes('Sample analysis'),
        tradeLedgers,
      };
    })()`);
    assert.deepEqual(freshAccountStats, {
      derivedStatsVisible: false,
      emptyStateVisible: true,
      riskStatus: "—",
      scoreLabel: "Cova Score unavailable",
      sampleAnalysisVisible: false,
      tradeLedgers: [0],
    }, "A fresh account must show an import-first state with no derived account statistics.");
    await sleep(750);
    assert.deepEqual(normalizeOrdinary(await readState()), ordinaryState, "Ordinary validated reload must remain stable after auth events settle.");
    // A second member opens their legitimate recovery link on this device.
    await send("Page.navigate", { url: `${origin}/?private-recovery=1#${mismatchedCallbackHash}` });
    await waitFor("document.querySelector('[role=\"dialog\"] h2')?.textContent?.trim() === 'Set a new password'",45_000);
    const privateState={...expectedState,appSessionPresent:true,providerSessionPresent:true};
    for (const settled of [false,true]) {
      if (settled) await sleep(750);
      assert.deepEqual(await readState(),privateState,"Recovery stays private in the presence of a different installed login.");
      assert.ok(await evaluate("window.__unchangedShared() && window.__sharedMutations === 0"), "Existing login, receipt and ledger stay byte-identical, without even transient writes.");
    }
  } else {
    assert.deepEqual(await readState(), expectedState);
    await sleep(750);
    assert.deepEqual(await readState(), expectedState, mismatchedRecovery
      ? "A mismatched recovery bearer must remain locally rejected."
      : forgedRecoveryMarker
      ? "A forged browser marker must not create recovery authority."
      : "Recovery must remain locked after auth events settle.");
  if (forgedRecoveryMarker) assert.ok(await evaluate("window.__seedIntact()"), "An unverified marker never changes the ordinary provider row or its surrounding state.");
  else assert.ok(await evaluate("window.__unchangedShared() && window.__sharedMutations === 0"), "Private recovery must not write credentials, receipts or workspace state to shared storage.");
  if (reloadRecovery) {
    await send("Page.reload", { ignoreCache: true });
    await waitFor("document.readyState === 'complete'", 45_000);
    await waitFor("document.querySelector('#root')?.childElementCount > 0 && localStorage.getItem('cova-supabase-auth-v1') === null", 45_000);
    const expectedReloadState = {
      appMounted: true,
      dialogLabel: null,
      heading: null,
      urlHash: "",
      urlPathname: "/",
      workspaceVisible: false,
      workspaceEverRendered: false,
      recoveryEverRendered: false,
      appSessionPresent: false,
      appSessionWrites: 0,
      providerSessionPresent: false,
      recoveryMarkerPresent: false,
      requests: [],
    };
    assert.deepEqual(await readState(), expectedReloadState, "Reload without fresh callback evidence must purge provider state and require a new reset link.");
    await sleep(750);
    assert.deepEqual(await readState(), expectedReloadState, "Fail-closed recovery reload must remain locked after auth events settle.");
    assert.ok(await evaluate("window.__unchangedShared() && window.__sharedMutations === 0"),"A scrubbed reload must not publish any recovery state.");
  }
  }
  assert.equal(await evaluate("import('/src/lib/authEnvironment.ts').then((module) => module.isDemoPreviewEnabled())"), false, "Recovery browser regression must execute production auth mode.");
  assert.equal(new URL(await evaluate("location.href")).hostname, "cova.localhost");
  if (process.env.COVA_QA_INJECT_HTTP_ERROR === "true") {
    await evaluate("fetch('/__cova_qa_http_error__').then((response) => response.status)");
  }
  if (process.env.COVA_QA_INJECT_NETWORK_FAILURE === "true") {
    await evaluate("fetch('http://127.0.0.1:1/__cova_qa_network_failure__').catch(() => null)");
  }
  await sleep(100);
  const isKnownMotionReact18DevWarning = (message) => (
    message.method === "Runtime.consoleAPICalled"
    && message.params?.type === "error"
    && message.params?.args?.[0]?.value?.includes("`ref` is not a prop")
    && JSON.stringify(message.params?.stackTrace || {}).includes("motion_react.js")
  );
  const badEvents = cdp.events.filter((message) => !isKnownMotionReact18DevWarning(message) && (
    message.method === "Runtime.exceptionThrown"
    || (message.method === "Runtime.consoleAPICalled" && message.params?.type === "error")
    || (message.method === "Log.entryAdded" && message.params?.entry?.level === "error")
    || (message.method === "Network.loadingFailed" && !message.params?.canceled)
    || (message.method === "Network.responseReceived" && message.params?.response?.status >= 400)
  ));
  assert.deepEqual(badEvents.map(event=>event.method), [], "Recovery callback browser probe must finish without runtime, console, or HTTP/network failures.");
  console.log(ordinaryReload
    ? "recovery-callback-browser-regression: ordinary reload stayed authenticated; private recovery preserved the different installed login and ledger"
    : forgedRecoveryMarker
    ? "recovery-callback-browser-regression: forged browser recovery marker was ignored"
    : mismatchedRecovery
    ? "recovery-callback-browser-regression: mismatched recovery bearer stayed locked out"
    : reloadRecovery
    ? "recovery-callback-browser-regression: token-free recovery reload failed closed"
    : "recovery-callback-browser-regression: token-bearing recovery stayed locked on Set a new password");
} catch (error) {
  primaryError = error;
} finally {
  const cleanupErrors = [];
  const cleanup = async (label, operation, timeoutMs = 5_000) => {
    try {
      await withDeadline(label, operation, timeoutMs);
    } catch (error) {
      cleanupErrors.push(error);
    }
  };
  await cleanup("Owned Chrome cleanup", terminateChrome, 10_000);
  await cleanup("CDP websocket close", () => cdp?.close(), 2_000);
  await cleanup("HTTP server close", async () => {
    if (server?.listening) {
      server.closeAllConnections?.();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    if (process.env.COVA_QA_HANG_SERVER_CLOSE === "true") await new Promise(() => {});
  });
  await cleanup("Vite close", () => vite?.close(), 5_000);
  await cleanup("HTTP port closure", () => confirmPortClosed(serverPort), 2_000);
  await cleanup("Chrome profile removal", async () => {
    if (profileDir) {
      await rm(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    }
  }, 5_000);
  if (process.env.COVA_QA_INJECT_CLEANUP_ERROR === "true") cleanupErrors.push(new Error("QA_INJECTED_CLEANUP_ERROR"));
  const errors = [...(primaryError ? [primaryError] : []), ...cleanupErrors];
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new AggregateError(errors, "Recovery callback browser probe failed.");
}