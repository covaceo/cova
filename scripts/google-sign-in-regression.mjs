import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import ts from 'typescript';

const source = fileURLToPath(new URL('../src/lib/googleAuth.ts', import.meta.url));
const require = createRequire(import.meta.url);
const config = { VITE_SUPABASE_URL: 'https://auth.invalid', VITE_SUPABASE_ANON_KEY: 'public-test-key' };
const originalFetch = globalThis.fetch;
let unexpectedFetches = 0;
globalThis.fetch = async () => { unexpectedFetches++; throw new Error('Unexpected offline test request'); };
test.after(() => { globalThis.fetch = originalFetch; assert.equal(unexpectedFetches, 0); });
function load(flag) {
  assert.ok(existsSync(source), 'Google sign-in must have its own rollout boundary');
  const env = { ...config, VITE_GOOGLE_AUTH_ENABLED: flag };
  function compile(file) {
    const result = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    const resolve = id => ['./supabaseClient','./sessionCoordinator','./storageScope'].includes(id) ? compile(new URL('../src/lib/'+id.slice(2)+'.ts', import.meta.url)) : require(id);
    new Function('module', 'exports', 'require', 'viteEnv', result.outputText.replaceAll('import.meta.env', 'viteEnv'))(module, module.exports, resolve, env);
    return module.exports;
  }
  return compile(source);
}

test('only exact true + configured Supabase + non-demo enables Google', () => {
  for (const flag of [undefined, '', 'false', 'TRUE', '1', ' true', 'true']) {
    const { isGoogleAuthEnabled } = load(flag);
    for (const ready of [false, true]) for (const demo of [false, true]) {
      assert.equal(isGoogleAuthEnabled(ready, demo), flag === 'true' && ready && !demo);
    }
  }
});

function storage() {
  const values = new Map();
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}
function browser() {
  const tab = storage(), shared = storage();
  let url = new URL('https://app.invalid/?returnTo=https://other.invalid#pricing');
  const win = { sessionStorage: tab, localStorage: shared, crypto: globalThis.crypto, navigator:{locks:{}},
    get location() { return { origin: url.origin, pathname: url.pathname, search: url.search, hash: url.hash, href: url.href, assign: to => { url = new URL(to, url); } }; },
    history: { replaceState: (_state, _title, to) => { url = new URL(to, url); } } };
  return { win, tab, shared, navigate: to => { url = new URL(to); }, url: () => url };
}

test('real SDK starts only a Google S256 redirect with a clean same-origin return', async () => {
  const google = load('true'), b = browser();
  assert.equal(typeof google.startGoogleSignIn, 'function', 'expected a Google-specific PKCE starter');
  await google.startGoogleSignIn('signup', false, b.win);
  const target = b.url();
  assert.equal(target.origin, 'https://auth.invalid');
  assert.equal(target.pathname, '/auth/v1/authorize');
  assert.equal(target.searchParams.get('provider'), 'google');
  assert.equal(target.searchParams.get('redirect_to'), 'https://app.invalid/');
  assert.equal(target.searchParams.get('code_challenge_method')?.toLowerCase(), 's256');
  assert.match(target.searchParams.get('code_challenge') ?? '', /^[a-zA-Z0-9_-]{43}$/);
  for (const key of ['client_secret', 'access_type', 'scopes', 'login_hint']) assert.equal(target.searchParams.has(key), false);
  assert.doesNotMatch(JSON.stringify([...b.tab.values, ...b.shared.values]), /other\.invalid|returnTo=https|provider_token/);
  assert.equal([...b.shared.values.keys()].some(k => k.endsWith('code-verifier')), false);
  for (const [flag, demo] of [['false', false], ['true', true]]) {
    const blocked = browser();
    await assert.rejects(load(flag).startGoogleSignIn('login', demo, blocked.win));
    assert.equal(blocked.url().origin, 'https://app.invalid');
    assert.equal(blocked.tab.values.size + blocked.shared.values.size, 0);
  }
});

test('return requires a live tab verifier; exchanges once and stages only Supabase credentials', async () => {
  const google = load('true'), b = browser();
  assert.equal(typeof google.captureGoogleReturn, 'function', 'expected an isolated callback consumer');
  await google.startGoogleSignIn('signup', false, b.win);
  const challenge = b.url().searchParams.get('code_challenge');
  b.navigate('https://app.invalid/?code=once');
  const resume = google.captureGoogleReturn(b.win);
  assert.equal(b.url().href, 'https://app.invalid/');
  const user = { id: 'synthetic-owner', email: 'a@example.invalid' };
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const session = { access_token: [encode({alg:'none'}), encode({exp:Math.floor(Date.now()/1000)+3600,session_id:crypto.randomUUID()}), 'offline'].join('.'), refresh_token: crypto.randomUUID(), expires_in: 3600, token_type: 'bearer', user };
  const exchanges = []; let validated = 0;
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://auth.invalid/auth/v1/user') {
      validated++; assert.ok(new Headers(init.headers).get('Authorization') === 'Bearer ' + session.access_token);
      return Response.json(user);
    }
    assert.equal(String(url), 'https://auth.invalid/auth/v1/token?grant_type=pkce');
    const body = JSON.parse(init.body); exchanges.push(body.auth_code);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.code_verifier));
    assert.equal(Buffer.from(hash).toString('base64url'), challenge);
    return Response.json({ ...session, provider_token: 'GOOGLE-ACCESS-TEST', provider_refresh_token: 'GOOGLE-REFRESH-TEST' });
  };
  try {
    const [a, c] = await Promise.all([resume(false), resume(false)]);
    assert.equal(a, c); assert.deepEqual(exchanges, ['once']);
    assert.equal(validated,1); assert.ok(a.ok && a.token === session.access_token && a.session.refresh_token === session.refresh_token);
    assert.equal(a.owner,user.id); assert.equal(a.section,'pricing'); assert.equal(a.mode,'signup');
    assert.equal(a.isCurrent(),true); assert.equal('provider_token' in a.session || 'provider_refresh_token' in a.session,false);
    assert.ok([...b.tab.values.values(),...b.shared.values.values()].every(v => ![session.access_token,session.refresh_token,'GOOGLE-ACCESS-TEST','GOOGLE-REFRESH-TEST'].some(t => v.includes(t))));
    google.cancelGoogleSignIn(false,b.win); assert.equal(a.isCurrent(),false);
  } finally { globalThis.fetch = original; }
});

test('denial and stale/uninitiated returns cannot adopt an ambient session; email/recovery stays separate', async () => {
  const google = load('true'), b = browser();

  await google.startGoogleSignIn('login', false, b.win);
  b.navigate('https://app.invalid/?error=access_denied#error_description=DO_NOT_ECHO');
  const denied = google.captureGoogleReturn(b.win);
  assert.equal(typeof denied, 'function', 'denial should be scrubbed and handled');
  const result = await denied(false);
  assert.equal(result.ok, false); assert.match(result.notice, /cancel/i); assert.doesNotMatch(result.notice, /DO_NOT_ECHO/);
  assert.equal(b.url().href, 'https://app.invalid/'); assert.deepEqual([...b.tab.values.keys()], ['cova-google-require-sign-in-v1']);
  for (const hash of ['#type=recovery&access_token=mail', '#type=signup&access_token=mail']) {
    b.navigate('https://app.invalid/' + hash);
    assert.equal(google.captureGoogleReturn(b.win), null); assert.equal(b.url().hash, hash);
  }
  for (const reason of ['revoked', 'absent', 'disabled']) {
    if (reason !== 'absent') await google.startGoogleSignIn('login', false, b.win);
    if (reason === 'revoked') google.cancelGoogleSignIn(true, { ...b.win, sessionStorage: storage() });
    b.navigate('https://app.invalid/?code=stale');
    assert.equal((await load(reason === 'disabled' ? 'false' : 'true').captureGoogleReturn(b.win)(false)).ok, false);
  }
});

test('credential screens have a non-submit Google action; proof is processed before trading app starts', () => {
  const panels = readFileSync(new URL('../src/components/AuthPanels.tsx', import.meta.url), 'utf8');
  const entry = panels.indexOf('<form onSubmit={submitCredentials}');
  assert.ok(entry >= 0, 'credential form is present');
  const credentials = panels.slice(entry).split('</form>')[0];
  assert.match(credentials, /<button[^>]+onClick=\{continueWithGoogle\}[^>]*type="button"[^>]*>[\s\S]*?Continue with Google\s*<\/button>/);
  assert.doesNotMatch(panels.slice(0, entry), />Continue with Google</);
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /captureGoogleReturn\(/);
  assert.match(app, /googleProof\.current\.token === session\.access_token/);
});

test('a Google PKCE return rejects unexpected implicit provider credentials, even with a typed fragment', async () => {
  const b = browser(), google = load('true');
  for (const hash of ['#access_token=unexpected&provider_token=never-store', '#type=signup&access_token=unexpected&provider_refresh_token=never-store']) {
    await google.startGoogleSignIn('login', false, b.win);
    b.navigate('https://app.invalid/' + hash);
    const resume = google.captureGoogleReturn(b.win);
    assert.equal(typeof resume, 'function');
    assert.equal((await resume(false)).ok, false);
    assert.equal(b.url().href, 'https://app.invalid/');
    assert.deepEqual([...b.tab.values.keys()], ['cova-google-require-sign-in-v1']);
    assert.deepEqual([...b.shared.values.keys()], ['cova-google-active-v1']);
  }
});

test('the read-only route accepts ordinary navigation but never handles an auth return', async () => {
  for (const flag of ['false', 'true']) {
    const b = browser(), google = load(flag);
    b.navigate('https://app.invalid/#stop-history');
    assert.equal(google.captureGoogleReturn(b.win), null);
    for (const field of ['code', 'provider_token', 'provider_refresh_token', 'access_token', 'refresh_token', 'error', 'type']) {
      const sample = new URL('https://app.invalid/#stop-history');
      sample.searchParams.set(field, 'fixture-only');
      b.navigate(sample.href);
      const finish = google.captureGoogleReturn(b.win);
      assert.equal(typeof finish, 'function', 'auth fields must be removed before read-only route initialization');
      assert.equal(b.url().href, 'https://app.invalid/');
      assert.equal((await finish(false)).ok, false);
    }
  }
});

test('an in-flight Google proof does not grant a different saved owner or a different bearer', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const body = app.match(/function hasOrdinarySupabaseAuthAuthority\(session: SupabaseSession\) \{([\s\S]+?)\r?\n  \}/)[1];
  const compiled = ts.transpileModule('function authorize(session: any) {' + body + '}', {compilerOptions:{ target: ts.ScriptTarget.ES2022 }}).outputText;
  const saved = { source: 'supabase', userId: 'other', providerSessionId: 'also-saved' };
  const authorize = new Function('googleProof', 'authCeremonyActiveRef', 'isSupabaseAuthCallback', 'localStorage', 'AUTH_SESSION_KEY', 'getSupabaseAuthSessionId', compiled + '; return authorize;')(
    { current: { token: 'from-exchange', owner: 'owner' } }, {current: false}, () => false, { getItem: () => JSON.stringify(saved) }, '', () => 'also-saved');
  assert.equal(authorize({ user: {id:'owner'}, access_token: 'from-exchange' }), true);
  assert.equal(authorize({ user: {id:'other'}, access_token: 'ambient' }), false);
  assert.equal(authorize({ user: {id:'owner'}, access_token: 'ambient' }), false);
});

test('stored navigation is untrusted: a successful exchange cannot inherit an injected mode or route', async () => {
  const google = load('true'), b = browser();
  await google.startGoogleSignIn('login', false, b.win);
  const tuple = [...b.tab.values].find(([k]) => k.includes('attempt'));
  const intent = JSON.parse(tuple[1]);
  intent.section = 'oauth'; intent.mode = 'pro';
  b.tab.setItem(tuple[0], JSON.stringify(intent)); b.navigate('https://app.invalid/?code=unused');
  let dispatched = false; const old = globalThis.fetch;
  globalThis.fetch = async () => { dispatched = true; return Response.json({}, {status: 400}); };
  try {
    const result = await google.captureGoogleReturn(b.win)(false);
    assert.equal(result.ok, false); assert.equal(dispatched, false);
  } finally { globalThis.fetch = old; }
});

test('a sign-out during the exchange stops adoption; a fresh deliberate launch still works', async () => {
  const b = browser(), google = load('true');
  await google.startGoogleSignIn('login', false, b.win);
  b.navigate('https://app.invalid/?code=delayed');
  let acknowledge, reply;
  const sent = new Promise(resolve => { acknowledge = resolve; });
  const old = globalThis.fetch;
  globalThis.fetch = () => { acknowledge(); return new Promise(resolve => { reply = resolve; }); };
  try {
    const job = google.captureGoogleReturn(b.win)(false);
    await sent; google.cancelGoogleSignIn(true, { ...b.win, sessionStorage: storage() });
    reply(Response.json({ user: { id: 'fixture', email: 'fixture@example.invalid' }, expires_in: 3600,
      token_type: 'bearer', access_token: 'discard', refresh_token: 'discard' }));
    assert.equal((await job).ok, false);
    b.navigate('https://app.invalid/'); await google.startGoogleSignIn('login', false, b.win);
    assert.equal(b.url().searchParams.get('provider'), 'google');
  } finally { globalThis.fetch = old; }
});

test('the pending callback offers a local cancellation without waiting on a provider', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /onClick=\{cancelGoogleReturn\}[^>]*>Cancel sign-in</);
});

test('cancel during real SDK user validation: await the stale job after a new login, with zero shared writes or removals', async () => {
  const b = browser(), google = load('true');
  const make = () => {
    const id = crypto.randomUUID(), encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
    return { user:{id,email:'offline@example.invalid'}, access_token:[encode({alg:'none'}),encode({sub:id,session_id:crypto.randomUUID(),exp:Math.floor(Date.now()/1000)+3600}),'offline'].join('.'),refresh_token:crypto.randomUUID() };
  };
  const candidate = make(), saved = make(), successor = make();
  const key = 'cova-supabase-auth-v1'; b.shared.setItem(key,JSON.stringify(saved));
  await google.startGoogleSignIn('login',false,b.win); b.navigate('https://app.invalid/?code=delayed');
  const original = globalThis.fetch;
  let reached, release;
  const pending = new Promise(resolve => { reached = resolve; });
  globalThis.fetch = async (url,init) => {
    if (String(url) === 'https://auth.invalid/auth/v1/token?grant_type=pkce') return Response.json(candidate);
    assert.ok(String(url) === 'https://auth.invalid/auth/v1/user' && new Headers(init.headers).get('Authorization') === 'Bearer ' + candidate.access_token);
    reached(); await new Promise(resolve => { release = resolve; }); return Response.json(candidate.user);
  };
  try {
    const result = google.captureGoogleReturn(b.win)(false); await pending;
    google.cancelGoogleSignIn(false,b.win); b.shared.setItem(key,JSON.stringify(successor));
    let mutations = 0;
    for (const name of ['setItem','removeItem']) { const original = b.shared[name]; b.shared[name] = (...args) => { mutations++; return original(...args); }; }
    release(); assert.equal((await result).ok,false); assert.equal(mutations,0);
    assert.ok(b.shared.getItem(key) === JSON.stringify(successor)); assert.equal(google.requiresFreshSignIn(b.win),true);
  } finally { globalThis.fetch = original; }
});
