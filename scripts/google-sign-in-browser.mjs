// Full App and installed SDK, synthetic HTTPS origins. No server, network, account or credentials required.
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
import { mkdir, readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { chromium, devices } from 'playwright';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = 'https://cova.test', supabase = 'https://supabase.test';
// Native worker policy instead of Playwright's serviceWorkers:'block' script: that script reads
// navigator.serviceWorker in Cova's sandboxed decorative iframes and itself raises a SecurityError.
const isolationHeaders = { 'content-security-policy': "worker-src 'none'", 'x-dns-prefetch-control': 'off', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' };
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.avif': 'image/avif' };
let stage = 'build fixture';
function check(value, label) { if (!value) { stage = label; throw new Error('check'); } }
async function bundle(enabled, sourceRoot = root, workspaceSync = false) {
  // A unique envPrefix and disabled envDir keep real VITE_* and local dotenv files out of the fixture.
  const result = await build({ root: sourceRoot, configFile: resolve(sourceRoot, 'vite.config.ts'), configLoader: 'runner', envDir: false, envPrefix: `OFFLINE_${randomUUID().replaceAll('-', '')}_`, logLevel: 'silent',
    define: Object.fromEntries(Object.entries({ ...(workspaceSync ? {VITE_WORKSPACE_SYNC_ENABLED:'true'} : {}), VITE_GOOGLE_AUTH_ENABLED: String(enabled), VITE_SUPABASE_URL: supabase, VITE_SUPABASE_ANON_KEY: 'offline-public-fixture' }).map(([k,v]) => [`import.meta.env.${k}`, JSON.stringify(v)])),
    build: { write: false, reportCompressedSize: false } });
  const files = new Map();
  for (const out of [result].flat()) for (const f of out.output) files.set('/' + f.fileName, f.type === 'chunk' ? f.code : f.source);
  check(files.has('/index.html'), 'fixture index built');
  return files;
}
async function asset(route, path, files, sourceRoot = root) {
  if (path === '/') path = '/index.html';
  let body = files.get(path);
  if (body === undefined) {
    const dir = resolve(sourceRoot, 'public'), file = resolve(dir, '.' + decodeURIComponent(path));
    if (!file.startsWith(dir + sep)) return route.abort();
    try { body = await readFile(file); } catch { return route.fulfill({ status: 404, body: '' }); }
  }
  return route.fulfill({ body: typeof body === 'string' ? body : Buffer.from(body), contentType: mime[extname(path)] || 'application/octet-stream', headers: isolationHeaders });
}
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const googleButton = scope => button(scope, 'Continue with Google');
const entry = app + '/?campaign=offline#overview';
async function openLogin(page) {
  stage = 'open public account sheet';
  await page.goto(entry);
  await page.locator('header').first().waitFor();
  const signIn = button(page, 'Sign in').filter({ visible: true }).first();
  if (!await signIn.isVisible()) await button(page, 'Toggle menu').click();
  await signIn.click();
  const sheet = page.getByRole('dialog', { name: 'Sign in to Cova', exact: true });
  await sheet.waitFor();
  return sheet;
}
const google = 'https://google.test';
const evidence = resolve(process.env.COVA_GOOGLE_EVIDENCE_DIR || resolve(root, '../../reviews/cova-google-sign-in'));
const desktop = { viewport: { width: 1440, height: 1000 } };
const phone = { ...devices['Pixel 7'], deviceScaleFactor: 1 };
const json = (route, data, status = 200) => route.fulfill({ json: data, status, headers: { 'access-control-allow-origin': app } });
const html = (route, body) => route.fulfill({ contentType: 'text/html', body, headers: isolationHeaders });
// Only the pre-existing typed email flows use implicit fragments.
function identity(recovery = false, id = randomUUID()) {
  const now = Math.floor(Date.now() / 1000), stamp = new Date().toISOString();
  const provider = recovery ? 'email' : 'google', sessionId = randomUUID();
  const user = { id, email: 'offline@example.invalid', role: 'authenticated', aud: 'authenticated', email_confirmed_at: stamp,
    app_metadata: { provider, providers: [provider] }, user_metadata: {}, identities: [], created_at: stamp, updated_at: stamp };
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  // Deliberately unsigned and not usable with any real service. Only the in-process transport accepts this value.
  const access = [encode({ alg: 'none', typ: 'JWT' }), encode({ sub: id, session_id: sessionId, aud: user.aud, iat: now, exp: now + 3600, role: user.role }), 'fixture'].join('.');
  const session = { access_token: access, refresh_token: randomUUID(), expires_in: 3600, expires_at: now + 3600, token_type: 'bearer', user };
  const fragment = recovery && new URLSearchParams({ access_token: access, refresh_token: session.refresh_token, expires_in: '3600', token_type: 'bearer', type: 'recovery' });
  return { access, user, session, fragment, providerAccess: randomUUID(), providerRefresh: randomUUID() };
}
async function fixture(browser, files, device, scenario, run) {
  const ctx = await browser.newContext({ ...device, reducedMotion: 'reduce', acceptDownloads: false });
  const who = identity(['recovery','email-link','recovery-replaced','recovery-complete'].includes(scenario)), previous = identity(true);
  const later = identity(true, ['delayed-logout','legacy-retirement'].includes(scenario) ? previous.user.id : scenario === 'recovery-replaced' ? who.user.id : undefined);
  const calls = { authorizations: 0, clean: false, provider: false, pkce: false, approved: false, providerVisits: 0,
    userValidated: false, exchanges: 0, exchanged: false, policyReads: 0, policyWrites: 0, unexpected: false, jsFault: false };
  let challenge = null, callback = null;
  const code = randomUUID();
  try {
    await ctx.routeWebSocket('**/*', ws => ws.close());
    // Every HTTP(S) request is fulfilled from memory/disk or aborted. No route.continue, external redirects,
    // tracing, failure screenshots, console forwarding, request dumps or persisted browser state.
    await ctx.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url()), { origin, pathname } = url, method = req.method();
      const nav = req.isNavigationRequest() && req.resourceType() === 'document';
      if (origin === supabase && pathname === '/auth/v1/authorize' && nav && method === 'GET') {
        calls.authorizations++;
        calls.provider = url.searchParams.getAll('provider').length === 1 && url.searchParams.get('provider') === 'google';
        const redirects = url.searchParams.getAll('redirect_to');
        calls.clean = redirects.length === 1 && redirects[0] === app + '/';
        challenge = url.searchParams.get('code_challenge');
        calls.pkce = url.searchParams.get('code_challenge_method')?.toUpperCase() === 'S256' && /^[A-Za-z0-9_-]{43}$/.test(challenge || '');
        if (!calls.clean || !calls.provider || !calls.pkce) return html(route, '<h1>Invalid authorization</h1>');
        callback = redirects[0];
        // The SDK supplied the authorize URL. Everything beyond it is explicitly a synthetic provider fixture.
        return html(route, `<script>location.replace(${JSON.stringify(google + '/account')})</script>`);
      }
      if (origin === google && pathname === '/account' && nav && method === 'GET' && callback) {
        calls.providerVisits++;
        return html(route, '<h1>Offline provider</h1><a href="/finish">Finish fixture</a> <a href="/cancel">Cancel fixture</a>');
      }
      if (origin === google && nav && method === 'GET' && callback && ['/finish','/cancel'].includes(pathname)) {
        const destination = new URL(callback);
        if (pathname === '/cancel') destination.hash = new URLSearchParams({ error: 'access_denied', error_description: 'Offline cancellation' });
        else destination.searchParams.set('code', code);
        return html(route, `<script>location.replace(${JSON.stringify(destination.href)})</script>`);
      }
      if (origin === supabase && pathname === '/auth/v1/token' && method === 'POST' && challenge && url.searchParams.get('grant_type') === 'pkce') {
        calls.exchanges++;
        const input = req.postDataJSON();
        calls.exchanged = input?.auth_code === code && typeof input?.code_verifier === 'string' && createHash('sha256').update(input.code_verifier).digest('base64url') === challenge;
        return json(route, calls.exchanged ? { ...who.session, provider_token: who.providerAccess, provider_refresh_token: who.providerRefresh } : {}, calls.exchanged ? 200 : 400);
      }
      if (origin === supabase && pathname === '/auth/v1/token' && method === 'POST' && url.searchParams.get('grant_type') === 'password') {
        if (scenario === 'abandoned-password' && !calls.passwordStarted) {
          calls.passwordStarted = true;
          await new Promise(resolve => { calls.releasePassword = resolve; });
          return json(route, who.session);
        }
        return json(route, scenario === 'policy-logout' ? who.session : later.session);
      }
      if (scenario === 'policy-logout' && origin === supabase && pathname === '/auth/v1/logout' && method === 'POST') {
        calls.logoutOwned = req.headers().authorization === 'Bearer ' + who.access && url.searchParams.get('scope') === 'local';
        return json(route, {});
      }
      if (scenario === 'password-signup' && origin === supabase && pathname === '/auth/v1/signup' && method === 'POST') {
        calls.signups = (calls.signups || 0) + 1;
        return json(route, calls.signups === 1 ? who.user : who.session);
      }
      if (['delayed-logout','logout-response-error'].includes(scenario) && method === 'POST') {
        if (origin === app && pathname === '/api/connectors/disconnect') {
          calls.disconnectOwned = req.headers().authorization === 'Bearer ' + previous.access;
          if (scenario === 'delayed-logout') await new Promise(resolve => { calls.releaseDisconnect = resolve; });
          return json(route, {});
        }
        if (origin === supabase && pathname === '/auth/v1/logout') {
          calls.logoutOwned = req.headers().authorization === 'Bearer ' + previous.access && url.searchParams.get('scope') === 'local';
          if (scenario === 'logout-response-error') {
            calls.logoutCount = (calls.logoutCount || 0) + 1;
            if (calls.logoutCount === 1) await new Promise(resolve => { calls.releaseLogout = resolve; });
            return json(route, {message:'Offline service unavailable'}, 400);
          }
          return json(route, {});
        }
      }
      if (origin === supabase && pathname === '/auth/v1/user' && method === 'PUT' && scenario.startsWith('recovery-')) {
        calls.passwordUpdates = (calls.passwordUpdates || 0) + 1;
        const owned = req.headers().authorization === 'Bearer ' + who.access;
        if (!owned) calls.unexpected = true;
        return json(route, owned ? who.user : {}, owned ? 200 : 401);
      }
      if (origin === supabase && pathname === '/auth/v1/user' && method === 'GET') {
        const member = [who, previous, later].find(x => req.headers().authorization === 'Bearer ' + x.access);
        if (member === who && calls.holdRecoveryCheck) {
          await new Promise(resolve => { calls.releaseRecoveryCheck = resolve; });
        }
        if (member === who) calls.userValidated = true;
        return json(route, member?.user || {}, member ? 200 : 401);
      }
      if (origin === app && pathname === '/api/auth/consent' && ['GET', 'POST'].includes(method)) {
        if ([previous, later].some(x => req.headers().authorization === 'Bearer ' + x.access) && method === 'GET') return json(route, { accepted: true, privacyVersion, termsVersion });
        if (req.headers().authorization !== 'Bearer ' + who.access) { calls.unexpected = true; return json(route, {}, 401); }
        if (method === 'GET') calls.policyReads++; else { calls.policyWrites++; calls.approved = true; }
        return json(route, { accepted: calls.approved, privacyVersion, termsVersion });
      }
      if (origin === supabase && pathname === '/rest/v1/user_profiles' && method === 'GET') return json(route, []);
      if (scenario === 'previous-owner' && method === 'POST' && ((origin === app && pathname === '/api/connectors/disconnect') || (origin === supabase && pathname === '/auth/v1/logout'))) {
        if (req.headers().authorization !== 'Bearer ' + who.access) calls.unexpected = true;
        return json(route, {});
      }
      if (origin === app && method === 'GET' && !pathname.startsWith('/api/')) return asset(route, pathname, files);
      if (nav || (origin === supabase && pathname.startsWith('/auth/'))) calls.unexpected = true;
      return route.abort('blockedbyclient');
    });
    // Check for transient disclosure as well as the final visible state. Never inspect member records.
    await ctx.addInitScript(() => {
      // Assert only key presence at send time. Never collect message payloads.
      window.__providerFieldsSent = false;
      window.__appSessionSent = false;
      window.__acceptedNotices = 0;
      const postMessage = BroadcastChannel.prototype.postMessage;
      BroadcastChannel.prototype.postMessage = function (message) {
        const s = message?.session;
        if (s && ('provider_token' in s || 'provider_refresh_token' in s)) window.__providerFieldsSent = true;
        if (this.name === 'cova-session-changes-v1' && Object.keys(message || {}).some(k => !['event','owner'].includes(k))) window.__providerFieldsSent = true;
        if (['cova-supabase-auth-v1','cova-session-changes-v1'].includes(this.name) && message?.event === 'SIGNED_IN') window.__appSessionSent = true;
        if (this.name === 'cova-session-changes-v1' && message?.event === 'SIGNED_IN') window.__acceptedNotices++;
        return postMessage.call(this, message);
      };
      if (location.origin === 'https://cova.test' && window === window.top) {
        new BroadcastChannel('cova-session-changes-v1').onmessage = ({data}) => {
          if (data?.event === 'SIGNED_IN') window.lastNotifiedOwner = data.owner;
        };
      }
      window.__seenWorkspace = false;
      new MutationObserver(records => {
        if (records.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && (n.matches('.workspace-shell') || n.querySelector('.workspace-shell'))))) window.__seenWorkspace = true;
      }).observe(document, { subtree: true, childList: true });
    });
    const page = await ctx.newPage(); page.setDefaultTimeout(12000); page.setDefaultNavigationTimeout(12000);
    page.on('pageerror', () => { calls.jsFault = true; });
    ctx.on('page', tab => tab.on('pageerror', () => { calls.jsFault = true; }));
    await run(page, calls, who, previous, later);
    check(!calls.unexpected, scenario + ' has no unexpected navigation or auth operation');
    check(!calls.jsFault, scenario + ' has no uncaught JS fault');
  } finally { await ctx.close(); }
}
async function accountTab(sheet, page, signup) {
  stage = 'select credential sheet mode';
  const name = signup ? 'Sign up' : 'Sign in';
  const tab = button(sheet.getByRole('group', {name:'Account access'}), name);
  check(await tab.count() === 1, 'one visible action for the opposite credential mode');
  await tab.click();
  const next = page.getByRole('dialog', { name: name + ' to Cova', exact: true }); await next.waitFor(); return next;
}
async function credentials(sheet, signup, enabled) {
  stage = 'check email credentials and Google visibility';
  for (const label of ['Email', 'Password']) {
    const input = sheet.getByLabel(label, { exact: true });
    check(await input.isVisible() && await input.isEditable(), 'email credential inputs accessible');
  }
  const submit = sheet.locator('form').getByRole('button', { name: signup ? 'Create account' : 'Sign in', exact: true });
  check(await submit.isVisible() && await submit.isEnabled(), 'email submission accessible');
  if (!signup) check(await button(sheet, 'Email me a sign-in link').isEnabled() && await button(sheet, 'Forgot password?').isVisible(), 'email login and recovery available');
  check(await googleButton(sheet).isVisible() === enabled, (enabled ? 'enabled ' : 'disabled ') + (signup ? 'signup' : 'login') + ' sheet Google visibility');
  if (enabled) check(await googleButton(sheet).isEnabled(), 'Google button actionable without email credentials');
}
async function capture(page, sheet, filename) {
  stage = 'capture empty credential sheet';
  // Screenshots only before any auth request, with blank fields and no callback URL.
  check(page.url() === entry && await sheet.locator('input').evaluateAll(inputs => inputs.every(i => i.value === '')), 'screenshot is on pre-auth empty credential sheet');
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await googleButton(sheet).click({ trial: true });
  check(await googleButton(sheet).evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2)); }), 'Google button visible and unobscured in viewport');
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, filename), animations: 'disabled' });
}
async function workspaceLocked(page) {
  return page.evaluate(() => !window.__seenWorkspace && !document.querySelector('.workspace-shell') && !localStorage.getItem('cova-auth-session-v1') && !localStorage.getItem('cova-auth-session-v1-customer'));
}
async function previouslySignedIn(page, member) {
  await page.evaluate(session => {
    localStorage.setItem('cova-supabase-auth-v1', JSON.stringify(session));
    const sid = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).session_id;
    localStorage.setItem('cova-auth-session-v1', JSON.stringify({ source:'supabase', userId:session.user.id, providerSessionId:sid, email:session.user.email, mode:'login', signedInAt:new Date().toISOString(), plan:'free' }));
  }, member.session);
  const sibling = await page.context().newPage();
  await sibling.goto(app + '/#dashboard');
  await sibling.locator('.workspace-shell').waitFor();
  return sibling;
}
async function unchangedLegacy(page) {
  await page.evaluate(()=>{
    const installed=['cova-supabase-auth-v1','cova-auth-session-v1','cova-active-storage-identity-v1'].map(k=>[k,localStorage.getItem(k)]);
    window.qaLegacyUnchanged=()=>installed.every(([k,v])=>v!==null && localStorage.getItem(k)===v);
  });
  return ()=>page.evaluate(()=>window.qaLegacyUnchanged());
}
async function persistedOwner(page, member, customer = false) {
  return page.evaluate(({id,suffix}) => JSON.parse(localStorage.getItem('cova-supabase-auth-v1'+suffix) || 'null')?.user.id === id && JSON.parse(localStorage.getItem('cova-auth-session-v1'+suffix) || 'null')?.userId === id && localStorage.getItem('cova-active-storage-identity-v1'+suffix) === id, {id:member.user.id,suffix:customer?'-customer':''});
}
async function exactSession(page, member, slot) {
  check(slot === 'legacy' || slot === 'customer', 'fixture must name the expected installation');
  return page.evaluate(({ owner, sid, suffix }) => {
    const stored = JSON.parse(localStorage.getItem('cova-supabase-auth-v1'+suffix) || 'null');
    const receipt = JSON.parse(localStorage.getItem('cova-auth-session-v1'+suffix) || 'null');
    return stored?.user?.id === owner && JSON.parse(atob(stored.access_token.split('.')[1])).session_id === sid && receipt?.userId === owner && receipt.providerSessionId === sid;
  }, { owner: member.user.id, suffix: slot === 'customer' ? '-customer' : '', sid: JSON.parse(Buffer.from(member.access.split('.')[1], 'base64url')).session_id });
}
async function passwordLogin(sheet, member) {
  await sheet.getByLabel('Email', {exact:true}).fill(member.user.email);
  await sheet.getByLabel('Password', {exact:true}).fill(randomUUID());
  await button(sheet.locator('form'), 'Sign in').click();
}
async function reloadAccepted(page, member, slot = 'customer') {
  await page.goto(app + '/#dashboard'); await page.reload(); await page.locator('.workspace-shell').waitFor();
  check(await exactSession(page, member, slot), 'the exact accepted session survives reload');
}
async function handoff(page, sheet, calls, touch) {
  stage = 'SDK starts Google authorization';
  const before = calls.authorizations, visits = calls.providerVisits;
  if (touch) await googleButton(sheet).tap(); else await googleButton(sheet).click();
  await page.waitForURL(url => [google,supabase].includes(url.origin));
  check(calls.provider, 'SDK requested Google'); check(calls.clean, 'SDK requested a single clean allowed callback');
  check(calls.pkce, 'SDK initiated S256 PKCE');
  await page.getByRole('heading', { name: 'Offline provider' }).waitFor();
  check(calls.authorizations === before + 1 && calls.providerVisits === visits + 1, 'one authorization navigates to the offline provider');
}
async function emailRecoveryView(page, sheet) {
  stage = 'email sign-in still validates an empty address without sending';
  await button(sheet, 'Email me a sign-in link').click();
  await sheet.getByText('Enter your email first.', { exact: true }).waitFor();
  stage = 'open password recovery from login';
  await button(sheet, 'Forgot password?').click();
  const reset = page.getByRole('dialog', { name: 'Reset Cova password' }); await reset.waitFor();
  check(await button(reset, 'Send reset link').isVisible() && !await googleButton(reset).isVisible(), 'email reset has no Google action');
  await button(reset, 'Back to sign in').click(); await sheet.waitFor();
}
async function waitUntil(predicate) {
  const end = Date.now() + 6000;
  while (!predicate() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20));
  check(Boolean(predicate()), 'expected owned fixture operation completed');
}
let browser;
try {
  check(!['DEBUG','NODE_DEBUG','PWDEBUG','CHROME_LOG_FILE'].some(key => process.env[key]), 'verbose diagnostics must be off for private browser fixtures');
  const off = await bundle(false), on = await bundle(true);
  stage = 'start isolated browser';
  const ownerOnly = process.argv.includes('--owner-only');
  browser = await chromium.launch({ ...workspaceBrowserOptions, args: [...workspaceBrowserOptions.args, '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server', '--disable-background-networking'], headless: true });
  const compat = process.argv.includes('--compat-only'), policyOnly = process.argv.includes('--policy-workspace-only');
  if (compat || policyOnly || process.argv.includes('--mixed-only')) {
    const {mixedBuild,withMixedReference} = await import('./google-sign-in-mixed-browser.mjs');
    const compatRoot = compat ? process.env.COVA_GOOGLE_COMPAT_ROOT : undefined;
    check(!compat || !!compatRoot,'supply the actual patched #180 worktree for --compat-only');
    await withMixedReference(root,compatRoot,async before=>{
      if (!compat) {
        stage = 'check shipped saved workspace against candidate policy writes';
        const {policyWorkspace} = await import('./google-policy-workspace-browser.mjs');
        await policyWorkspace({browser,old:await bundle(false,before,true),root,fixture,desktop,app,previouslySignedIn,json,html,check});
      }
      if (!policyOnly) await mixedBuild({browser,on,old:await bundle(false,before),before,asset,app,supabase,
        fixture,desktop,openLogin,button,handoff,passwordLogin,persistedOwner,exactSession,check,json,compat});
    });
    await browser.close(); process.exit(0);
  }
  if (ownerOnly) {
    const {ownerJourneys} = await import('./session-owner-browser.mjs');
    await ownerJourneys({browser,files:off,fixture,desktop,identity,app,supabase,entry,button,check,exactSession,waitUntil});
    await browser.close();process.exit(process.exitCode || 0);
  }
  await fixture(browser, on, desktop, 'pricing-return', async (page, calls, who) => {
    stage = 'start Google from the pricing page';
    await page.goto(app + '/#pricing');
    const plan = page.locator('[data-pricing-page] [data-minimal-plan="free"]');
    await button(plan,'Sign up').click();
    await handoff(page, page.getByRole('dialog',{name:'Sign up to Cova'}), calls, false);
    await page.getByRole('link',{name:'Finish fixture'}).click();
    const terms = page.getByRole('dialog',{name:'Accept Cova terms'}); await terms.waitFor();
    check(await workspaceLocked(page) && !calls.policyWrites, 'pricing entry does not bypass consent');
    await terms.getByRole('checkbox').check(); await button(terms,'Accept and continue').click();
    stage = 'complete the ordinary observer revalidation after Google acceptance';
    // First notice publishes the staged login; the next is sent by accepted resume.
    await page.waitForFunction(() => window.__acceptedNotices >= 2);
    check(calls.policyReads >= 2 && calls.policyWrites === 1 && calls.exchanges === 1 && await persistedOwner(page,who,true), 'ordinary observer rechecked the installed login');
    check(page.url() === app + '/#pricing', 'accepted observer must keep the explicit Google pricing destination');
    await plan.getByText('Current plan',{exact:true}).waitFor();
    const beforeReload = calls.policyReads;
    await page.reload(); await page.waitForFunction(() => window.__acceptedNotices >= 1);
    check(page.url() === app + '/#pricing' && calls.policyReads > beforeReload && calls.policyWrites === 1 && calls.exchanges === 1, 'reload rechecks pricing without repeating consent or exchange');
    await plan.getByText('Current plan',{exact:true}).waitFor();
  });
  console.log('PASS Google pricing return: checked consent, installed observer revalidation and reload');
  if (process.argv.includes('--pricing-only')) { await browser.close(); process.exit(0); }
  for (const scenario of ['delayed-logout','abandoned-password','recovery-replaced','recovery-complete','policy-logout','password-flag-off','password-no-weblocks','logout-response-error','password-signup']) {
    try { await fixture(browser, scenario === 'password-flag-off' ? off : on, desktop, scenario, async (page, calls, who, previous, later) => {
      if (scenario === 'password-flag-off') {
        const form = await openLogin(page), sibling = await previouslySignedIn(page,previous);
        const legacyIntact = await unchangedLegacy(sibling);
        check(await persistedOwner(sibling,previous) && !await googleButton(form).count(), 'ordinary email sheet with Google disabled and a complete legacy installation');
        await passwordLogin(form,later); await page.locator('.workspace-shell').waitFor();
        check(await persistedOwner(page,later,true), 'fresh password uses its own session, receipt and owner');
        await reloadAccepted(page,later);
        check(await legacyIntact(), 'password publication and reload leave legacy storage byte-identical');
      } else if (scenario === 'password-signup') {
        let sheet = await accountTab(await openLogin(page),page,true);
        const submit = async () => {
          await sheet.getByLabel('Email',{exact:true}).fill(who.user.email);
          await sheet.getByLabel('Password',{exact:true}).fill(randomUUID());
          await button(sheet.locator('form'),'Create account').click();
        };
        await submit(); await page.getByRole('dialog',{name:'Check your email'}).waitFor();
        check(!calls.policyReads && await workspaceLocked(page), 'signup without a session requests verification only');
        stage = 'retry signup from the confirmation sheet';
        await button(page.getByRole('dialog',{name:'Check your email'}),'Use another email').click();
        sheet = page.getByRole('dialog',{name:'Sign up to Cova',exact:true}); await sheet.waitFor();
        await submit();
        const terms = page.getByRole('dialog',{name:'Accept Cova terms'}); await terms.waitFor();
        check(calls.signups === 2 && !calls.policyWrites && await workspaceLocked(page), 'signup session remains private before assent');
        await terms.getByRole('checkbox').check(); await button(terms,'Accept and continue').click();
        await page.locator('.workspace-shell').waitFor(); await reloadAccepted(page,who);
      } else if (scenario === 'password-no-weblocks') {
        await page.addInitScript(() => { Object.defineProperty(navigator, 'locks', { value: undefined }); });
        const sheet = await openLogin(page); check(!await googleButton(sheet).isVisible(), 'Google requires Web Locks');
        await passwordLogin(sheet, later); await page.locator('.workspace-shell').waitFor();
        await reloadAccepted(page,later);
      } else if (scenario === 'policy-logout') {
        const sheet = await openLogin(page), sibling = await previouslySignedIn(page,previous);
        await passwordLogin(sheet,who);
        const terms = page.getByRole('dialog',{name:'Accept Cova terms'}); await terms.waitFor();
        await button(terms,'Sign out').click(); await waitUntil(() => calls.logoutOwned !== undefined);
        check(calls.logoutOwned && !calls.policyWrites && await exactSession(sibling,previous,'legacy'), 'restricted sign-out revokes only the pending session');
        await reloadAccepted(sibling,previous,'legacy');
      } else if (scenario === 'delayed-logout' || scenario === 'logout-response-error') {
        // Cover both an earlier disconnect and the actual revocation response.
        await page.goto(entry);
        const actor = await previouslySignedIn(page, previous);
        await actor.evaluate(() => { location.hash = '#overview'; });
        await button(actor,'Sign out').filter({visible:true}).first().click();
        const held = scenario === 'delayed-logout' ? 'releaseDisconnect' : 'releaseLogout';
        await waitUntil(() => calls[held]);
        try {
          const sheet = await openLogin(page); await passwordLogin(sheet, later);
          await page.locator('.workspace-shell').waitFor();
          check(await exactSession(page,later,'customer'), 'successor accepted before releasing original disconnect');
        } finally { calls[held](); }
        if (scenario === 'logout-response-error') {
          await actor.getByText('Signed out locally. Remote session or connector cleanup could not be fully confirmed.',{exact:true}).waitFor();
          check(calls.logoutCount === 1, 'failed logout never retries using ambient credentials');
        }
        await waitUntil(() => calls.logoutOwned !== undefined);
        check(calls.disconnectOwned && calls.logoutOwned, 'remote logout uses only the initiating login and session scope');
        await reloadAccepted(page,later);
      } else if (scenario === 'abandoned-password') {
        const sheet = await openLogin(page);
        const other = await page.context().newPage(), otherSheet = await openLogin(other);
        const accepted = await previouslySignedIn(page, previous);
        await passwordLogin(sheet, who); await waitUntil(() => calls.releasePassword);
        try {
          await page.keyboard.press('Escape'); await sheet.waitFor({state:'hidden'});
          check(await exactSession(accepted,previous,'legacy'), 'closing pending credentials preserves the accepted sibling');
          await reloadAccepted(accepted,previous,'legacy');
          await passwordLogin(otherSheet, later); await other.locator('.workspace-shell').waitFor();
          check(await exactSession(other,later,'customer'), 'second tab accepted while abandoned password response is held');
        } finally { calls.releasePassword(); }
        await button(page,'Sign in').filter({visible:true}).first().click();
        await sheet.locator('form button[type=submit]:enabled').waitFor();
        check(await exactSession(other,later,'customer') && await page.evaluate(() => !window.__seenWorkspace), 'abandoned response cannot replace or delete accepted login');
        await reloadAccepted(other,later);
        await page.reload(); await page.locator('header').first().waitFor();
        check(await page.evaluate(() => !window.__seenWorkspace), 'abandoned tab remains signed out after reload');
      } else {
        const other = await page.context().newPage(), otherSheet = await openLogin(other);
        const legacyIntact = scenario === 'recovery-complete' ? await unchangedLegacy(await previouslySignedIn(other,previous)) : null;
        await page.goto(app + '/#' + who.fragment);
        const reset = page.getByRole('dialog', { name:'Reset Cova password' }); await reset.waitFor();
        if (scenario === 'recovery-replaced') {
          calls.holdRecoveryCheck = true;
          const value = randomUUID(); await reset.getByLabel('New password',{exact:true}).fill(value);
          await reset.getByLabel('Confirm new password',{exact:true}).fill(value);
          await button(reset,'Update password').click(); await waitUntil(() => calls.releaseRecoveryCheck);
          stage = 'ordinary tab retains password login during sibling recovery';
          try { await passwordLogin(otherSheet, later); await other.locator('.workspace-shell').waitFor(); }
          finally { calls.releaseRecoveryCheck(); }
          stage = 'originating recovery tab rejects replacement without changing shared session';
          await reset.waitFor({state:'hidden'});
          check(!calls.passwordUpdates && !calls.policyReads && await exactSession(other,later,'customer'), 'old recovery never adopts a new session even for the same user');
          await reloadAccepted(other,later); await page.reload(); await page.locator('header').first().waitFor();
          check(await page.evaluate(() => !window.__seenWorkspace) && !await reset.isVisible(), 'old recovery tab stays closed after reload');
        } else {
          calls.approved = true;
          const value = randomUUID(); const fields = reset.locator('input[type=password]');
          await fields.nth(0).fill(value); await fields.nth(1).fill(value);
          await button(reset,'Update password').click(); await page.locator('.workspace-shell').waitFor();
          check(calls.passwordUpdates === 1 && calls.policyReads > 0, 'original recovery updates once then checks policy');
          await reloadAccepted(page,who);
          check(await persistedOwner(page,who,true) && await legacyIntact(), 'recovery publication retains the independent legacy installation');
        }
      }
    }); console.log('PASS ' + scenario); } catch { console.error('FAIL ' + scenario + ': ' + stage + ': false'); process.exitCode = 1; }
  }
  if (process.argv.includes('--lifecycle-only')) { await browser.close(); process.exit(process.exitCode || 0); }
  await fixture(browser, off, desktop, 'off', async (page, calls) => {
    const login = await openLogin(page); await credentials(login, false, false);
    await credentials(await accountTab(login, page, true), true, false); check(!calls.authorizations, 'disabled sheets start no authorization');
  });
  console.log('PASS disabled: login and signup retain email only');
  await fixture(browser, on, desktop, 'recovery', async (page, calls, who) => {
    stage = 'old recovery callback enters restricted reset sheet';
    await page.goto(app + '/#' + who.fragment);
    const reset = page.getByRole('dialog', { name: 'Reset Cova password' }); await reset.waitFor();
    check(await button(reset, 'Update password').isVisible() && !await googleButton(reset).isVisible() && calls.userValidated && !calls.policyReads && await workspaceLocked(page), 'recovery callback remains restricted');
  });
  console.log('PASS recovery: existing reset callback cannot enter workspace or start Google');
  await fixture(browser,off,desktop,'email-link',async (page,calls,who,previous) => {
    stage = 'genuine typed email link survives Google cancellation latch';
    await page.goto(app+'/?read-policy=terms');
    const legacyIntact = await unchangedLegacy(await previouslySignedIn(page,previous));
    calls.approved = true;
    await page.addInitScript(() => { if (window === window.top && location.origin === 'https://cova.test') sessionStorage.setItem('cova-google-require-sign-in-v1','1'); });
    who.fragment.set('type','magiclink');
    await page.goto(app + '/#' + who.fragment); await page.locator('.workspace-shell').waitFor();
    check(calls.userValidated && calls.policyReads > 0 && !calls.exchanges && !calls.policyWrites && await persistedOwner(page,who,true) && await legacyIntact(), 'email callback uses its own proof and policy without changing legacy storage');
  }); console.log('PASS typed email-link login after cancellation');
  try { await fixture(browser, on, desktop, 'policy-superseded', async (page, calls, who, previous, later) => {
    const sheet = await openLogin(page), other = await page.context().newPage(), otherSheet = await openLogin(other);
    await page.addInitScript(() => {
      const fetch = window.fetch;
      window.fetch = async (...args) => {
        const response = await fetch(...args);
        if (String(args[0]) === '/api/auth/consent' && args[1]?.method === 'POST') {
          await new Promise(resolve => { window.finishConsent = resolve; });
          window.consentReleased = true;
        }
        return response;
      };
    });
    await handoff(page, sheet, calls, false); await page.getByRole('link', {name:'Finish fixture'}).click();
    const terms = page.getByRole('dialog', {name:'Accept Cova terms'}); await terms.waitFor();
    await terms.getByRole('checkbox').check(); await button(terms,'Accept and continue').click();
    await page.waitForFunction(() => typeof window.finishConsent === 'function');
    await otherSheet.getByLabel('Email',{exact:true}).fill(later.user.email);
    await otherSheet.getByLabel('Password',{exact:true}).fill(randomUUID());
    await button(otherSheet.locator('form'), 'Sign in').click(); await other.locator('.workspace-shell').waitFor();
    check(await persistedOwner(other,later,true), 'new deliberate login completed before earlier policy response');
    await page.evaluate(() => window.finishConsent()); await page.waitForFunction(() => window.consentReleased);
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve,0)));
    check(await persistedOwner(other,later,true) && await page.evaluate(() => !window.__seenWorkspace) && calls.policyWrites === 1, 'older accepted policy response cannot publish over a newer login');
    await page.reload(); await page.locator('header').first().waitFor();
    check(await page.evaluate(() => !window.__seenWorkspace) && await persistedOwner(page,later,true), 'superseded tab stays signed out on reload without deleting the new account');
  }); console.log('PASS later password login supersedes an in-flight policy receipt'); } catch { console.error('FAIL policy-superseded: ' + stage + ': false'); process.exitCode = 1; }
  for (const scenario of ['previous-owner', 'local-cancel']) {
    try { await fixture(browser, on, desktop, scenario, async (page, calls, who, previous, later) => {
      const sheet = await openLogin(page), sibling = await previouslySignedIn(page, previous);
      if (scenario === 'local-cancel') await page.addInitScript(() => {
        if (location.origin !== 'https://cova.test' || !location.search.includes('code=')) return;
        const fetch = window.fetch;
        window.fetch = async (...args) => {
          const response = await fetch(...args);
          if (new URL(response.url).pathname === '/auth/v1/user') {
            await new Promise(resolve => { window.releaseValidation = resolve; });
            window.validationReleased = true;
          }
          if (new URL(response.url).searchParams.get('grant_type') === 'password') await new Promise(resolve => { window.finishPassword = resolve; });
          return response;
        };
      });
      await handoff(page, sheet, calls, false);
      await page.getByRole('link', { name:'Finish fixture' }).click();
      if (scenario === 'local-cancel') {
        stage = 'held validation and local cancel';
        await page.waitForFunction(() => typeof window.releaseValidation === 'function');
        await button(page,'Cancel sign-in').click();
        await page.locator('header').first().waitFor();
        check(await page.evaluate(() => typeof window.releaseValidation === 'function' && !window.__seenWorkspace), 'local Cancel stays signed out without rebooting into the saved account');
        check(await persistedOwner(sibling, previous), 'local Cancel leaves the other account intact');
        stage = 'fresh deliberate password login after Cancel';
        await button(page, 'Sign in').filter({visible:true}).first().click();
        const retry = page.getByRole('dialog', { name:'Sign in to Cova' });
        await retry.getByLabel('Email',{exact:true}).fill(later.user.email);
        await retry.getByLabel('Password',{exact:true}).fill(randomUUID());
        await button(retry.locator('form'), 'Sign in').click();
        await page.waitForFunction(() => typeof window.finishPassword === 'function');
        await page.evaluate(() => { window.lastNotifiedOwner = null; });
        await sibling.reload(); await sibling.locator('.workspace-shell').waitFor();
        await page.waitForFunction(id => window.lastNotifiedOwner === id, previous.user.id);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        check(await page.evaluate(() => !window.__seenWorkspace), 'pending password retry cannot adopt a previously saved account broadcast');
        await page.evaluate(() => window.finishPassword());
        await page.locator('.workspace-shell').waitFor();
        await page.evaluate(() => window.releaseValidation());
        await page.waitForFunction(() => window.validationReleased);
        await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
        check(!calls.policyReads && !calls.policyWrites && await persistedOwner(page,later,true), 'late Google validation cannot overwrite or log out the newer login');
        await page.reload(); await page.locator('.workspace-shell').waitFor();
        check(await persistedOwner(page,later,true), 'new login survives reload after stale completion');
      } else {
        stage = 'previous owner remains while Google policy is pending';
        const terms = page.getByRole('dialog', { name:'Accept Cova terms' }); await terms.waitFor();
        await sibling.reload(); await sibling.locator('.workspace-shell').waitFor();
        check(await persistedOwner(sibling,previous) && !calls.policyWrites && await page.evaluate(() => !window.__seenWorkspace), 'previous account survives reload without adopting the pending owner');
        await terms.getByRole('checkbox').check(); await button(terms,'Accept and continue').click();
        await page.locator('.workspace-shell').waitFor();
        stage = 'existing signed-in sibling sees only the accepted account switch';
        await sibling.waitForFunction(id => window.lastNotifiedOwner === id, who.user.id, {timeout:5000});
        await sibling.reload(); await sibling.locator('.workspace-shell').waitFor();
        check(calls.policyWrites === 1 && await persistedOwner(sibling,who,true), 'only accepted new owner survives account switch and reload');
        stage = 'deliberate sign-out revokes both ordinary tabs';
        // The public header exposes the desktop sign-out action directly.
        await sibling.evaluate(() => { location.hash = '#overview'; });
        const signOut = button(sibling,'Sign out').filter({visible:true}).first();
        await signOut.waitFor({timeout:5000});
        stage = 'click deliberate sign-out';
        await signOut.click();
        stage = 'initiating tab revokes its signed-in view';
        await button(sibling,'Sign in').filter({visible:true}).first().waitFor({timeout:5000});
        stage = 'first tab receives deliberate sign-out';
        await page.locator('.workspace-shell').waitFor({state:'detached',timeout:5000});
        check(await page.evaluate(() => localStorage.getItem('cova-supabase-auth-v1-customer') === 'null' && !localStorage.getItem('cova-auth-session-v1-customer')), 'explicit sign-out removes the accepted owner from shared persistence');
      }
    }); console.log('PASS ' + scenario); } catch { console.error('FAIL ' + scenario + ': ' + stage + ': false'); process.exitCode = 1; }
  }
  for (const [name, device] of [['desktop', desktop], ['phone', phone]]) {
    try { await fixture(browser, on, device, name, async (page, calls, who) => {
      const login = await openLogin(page); await credentials(login, false, true);
      await capture(page, login, `google-sign-in-${name}-login.png`);
      await emailRecoveryView(page, login);
      const signup = await accountTab(login, page, true); await credentials(signup, true, true);
      await capture(page, signup, `google-sign-in-${name}-signup.png`);
      await handoff(page, name === 'phone' ? signup : await accountTab(signup, page, false), calls, name === 'phone');
      if (name === 'phone') {
        stage = 'provider cancellation leaves member signed out and can retry';
        await page.getByRole('link', { name: 'Cancel fixture' }).click(); await page.waitForURL(url => url.origin === app);
        await page.getByText(/Google sign-in was cancel[l]?ed/i).waitFor();
        check(await page.evaluate(() => !location.search && !location.hash.includes('=')), 'cancelled callback URL is clean');
        // A cancelled provider might reopen the credential sheet itself or leave a signed-out public opener.
        const sheet = page.getByRole('dialog', { name: /Sign (in|up) to Cova/ });
        if (!await sheet.isVisible()) {
          const signIn = button(page, 'Sign in').filter({ visible: true }).first();
          if (!await signIn.isVisible()) await page.getByRole('button', { name: /open menu|open navigation|toggle menu/i }).first().click();
          await signIn.click();
        }
        await sheet.waitFor(); check(await workspaceLocked(page) && !calls.policyReads && !calls.policyWrites && !calls.userValidated && !calls.exchanges && await googleButton(sheet).isEnabled(), 'cancelled provider preserves signed-out retry');
        await handoff(page, sheet, calls, true);
        check(calls.exchanges === 0 && calls.policyReads === 0, 'retry starts a new handoff without granting access');
      } else {
        stage = 'Google PKCE callback reaches mandatory policy gate';
        await page.getByRole('link', { name: 'Finish fixture' }).click();
        const terms = page.getByRole('dialog', { name: 'Accept Cova terms' }); await terms.waitFor();
        const accept = button(terms, 'Accept and continue');
        check(calls.exchanges === 1 && calls.exchanged && calls.userValidated && calls.policyReads > 0 && !calls.policyWrites && await workspaceLocked(page), 'provider-resolved identity checked before granting workspace');
        check(await accept.isDisabled() && !await terms.getByRole('checkbox').isChecked() && !await googleButton(terms).isVisible(), 'policy explicitly required with no Google shortcut');
        for (const title of ['Terms of Service', 'Privacy Policy']) {
          stage = 'read ' + title + ' in its own tab without interrupting sign-in';
          const [documentTab] = await Promise.all([page.context().waitForEvent('page'), terms.getByRole('link', { name: title }).click()]);
          await documentTab.getByRole('heading', { level: 1, name: title, exact: true }).waitFor({ timeout: 6000 });
          await documentTab.reload();
          await documentTab.getByRole('heading', { level: 1, name: title, exact: true }).waitFor({ timeout: 6000 });
          check(await workspaceLocked(documentTab) && !calls.policyWrites, 'reading a policy cannot grant access or accept it');
          await documentTab.close();
          check(await terms.isVisible() && await accept.isDisabled(), 'original tab keeps its pending sign-in');
        }
        stage = 'ordinary sibling reload before consent';
        const ordinary = await page.context().newPage();
        await ordinary.goto(app + '/#dashboard');
        await ordinary.locator('header').first().waitFor();
        await ordinary.reload();
        await ordinary.locator('header').first().waitFor();
        check(await workspaceLocked(ordinary) && await terms.isVisible(), 'ordinary sibling does not acquire the pending owner');
        check(await page.evaluate(() => !window.__appSessionSent && !localStorage.getItem('cova-supabase-auth-v1') && !localStorage.getItem('cova-supabase-auth-v1-customer')), 'pending Google credentials never replace or broadcast shared SDK state');
        stage = 'explicit policy consent unlocks only the synthetic member dashboard';
        await terms.getByRole('checkbox').check(); await accept.click(); await page.locator('.workspace-shell[data-workspace-section="dashboard"]').waitFor();
        check(calls.policyWrites === 1 && await page.evaluate(id => { const session = JSON.parse(localStorage.getItem('cova-auth-session-v1-customer') || 'null'); return session?.source === 'supabase' && session?.userId === id && !location.search && location.hash === '#dashboard'; }, who.user.id), 'safe authenticated dashboard handoff with cleaned URL');
        check(await page.evaluate(values => [sessionStorage,localStorage].every(store => Object.values(store).every(raw => values.every(value => !raw.includes(value)))), [who.providerAccess,who.providerRefresh]), 'Google provider credentials never retained in final browser storage');
        check(await page.evaluate(() => window.__appSessionSent && !window.__providerFieldsSent), 'accepted login notification contains only event and owner; no credentials');
        stage = 'reloading the original tab restores the verified dashboard';
        await page.reload();
        await page.locator('.workspace-shell[data-workspace-section="dashboard"]').waitFor();
        check(calls.policyWrites === 1 && calls.exchanges === 1, 'reload needs neither fresh consent nor a second exchange');
      }
    });
    console.log(`PASS ${name}: login/signup, email alternatives, SDK Google handoff, ${name === 'desktop' ? 'policy gate and signed-in dashboard' : 'cancel and signed-out retry'}`);
    } catch { console.error(`FAIL ${name}: ${stage}: false`); process.exitCode = 1; }
  }
} catch { console.error(`FAIL ${stage}: false`); process.exitCode = 1; }
finally { await browser?.close(); }
