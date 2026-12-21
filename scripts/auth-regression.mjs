import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import load from "./helpers/load-ts.cjs";
const {ManualTradeAuth}=load("src/lib/manualTradeAuth.ts");
const {toImportPrincipalIdentity}=load("src/lib/importGuard.ts");

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...parts) => readFileSync(join(root, ...parts), "utf8");

function extractAdvanceAuthGeneration(app) {
  const matches = [...app.matchAll(/function advanceAuthGeneration\(\)\s*\{[\s\S]*?\n  \}/g)];
  assert.equal(matches.length, 1, "expected the actual App auth-generation helper exactly once");
  const source = matches[0][0];
  const parsed = ts.createSourceFile("advanceAuthGeneration.ts", source, ts.ScriptTarget.Latest, true);
  assert.deepEqual(Array.from(parsed.statements[0].body.statements, (statement) => statement.getText(parsed)), [
    "workspaceSearchRef.current?.revoke();",
    "revokeAskCovaAccess();",
    "authGenerationRef.current += 1;",
  ], "search and beta access must synchronously revoke before the original generation increment");
  return source;
}

function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

test("passwordless login fallback cannot create a new account", () => {
  const source = read("src", "lib", "supabaseClient.ts");
  assert.match(source, /export async function sendSupabaseLoginLink/);
  assert.match(source, /shouldCreateUser:\s*false/);
  assert.doesNotMatch(source, /shouldCreateUser:\s*mode\s*===/);
});

test("Supabase email callbacks reserve the URL for authentication state", () => {
  const authPanels = read("src", "components", "AuthPanels.tsx");
  const helperSource = authPanels.match(/function buildSupabaseRedirectUrl\(\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(helperSource, "expected a dedicated callback URL builder");
  assert.match(authPanels, /signUpWithSupabasePassword\(email\.trim\(\), password, buildSupabaseRedirectUrl\(\)\)/);
  assert.match(authPanels, /sendSupabasePasswordReset\(email\.trim\(\), buildSupabaseRedirectUrl\(\)\)/);
  assert.match(authPanels, /redirectUrl\.search = ["']["']/);
  assert.match(authPanels, /redirectUrl\.hash = ["']["']/);

  const result = runInNewContext(`
    ${helperSource}
    buildSupabaseRedirectUrl();
  `, {
    URL,
    window: {
      location: {
        href: "https://cova-auth-preview-cova3.vercel.app/#overview",
      },
    },
  });
  const redirectUrl = new URL(result);
  assert.equal(redirectUrl.origin, "https://cova-auth-preview-cova3.vercel.app");
  assert.equal(redirectUrl.pathname, "/");
  assert.equal(redirectUrl.search, "");
  assert.equal(redirectUrl.hash, "");
});

test("policy versions match the current public legal effective date", () => {
  const clientPolicy = read("src", "lib", "legal.ts");
  const serverPolicy = read("api", "_lib", "legal-policy.js");
  const legalPages = read("src", "components", "LegalPages.tsx");
  assert.match(legalPages, /EFFECTIVE_DATE\s*=\s*["']July 22, 2026["']/);
  assert.ok(legalPages.includes("If you choose Continue with Google, Cova and its sign-in provider use your email address, Google account ID, and basic profile information to sign you in. Signing in does not give Cova access to other personal information in your Google account."));
  assert.match(legalPages, /PRIVACY_EFFECTIVE_DATE\s*=\s*["']December 9, 2026["']/);
  for (const policy of [clientPolicy, serverPolicy]) {
    assert.match(policy, /CURRENT_TERMS_VERSION\s*=\s*["']2026-07-22["']/);
    assert.match(policy, /CURRENT_PRIVACY_VERSION\s*=\s*["']2026-12-09["']/);
  }
});

test("auth release documents the required public and server environments plus migration", () => {
  const envExample = read(".env.example");
  const readme = read("README.md");
  assert.match(envExample, /^VITE_SUPABASE_URL=/m);
  assert.match(envExample, /^VITE_SUPABASE_ANON_KEY=/m);
  assert.match(envExample, /^SUPABASE_SERVICE_ROLE_KEY=/m);
  assert.doesNotMatch(envExample, /COVA_AUTH_CONSENT_SECRET|CONSENT_INTENT_SIGNING_SECRET/);
  assert.match(readme, /20260807010000_auth_policy_acceptances\.sql/);
  assert.match(readme, /20260807020000_unique_broker_provider_connections\.sql/);
  assert.match(readme, /20260807030000_retire_projectx_connector\.sql/);
  assert.match(readme, /sb_secret_/);
});

function responseHarness() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function installCompleteTradovateEnvironment() {
  const fixture = {
    COVA_TOKEN_ENCRYPTION_KEY: "fixture-encryption-key",
    KV_REST_API_TOKEN: "fixture-kv-token",
    KV_REST_API_URL: "https://fixture.upstash.io",
    TRADOVATE_CLIENT_ID: "fixture-client-id",
    TRADOVATE_CLIENT_SECRET: "fixture-client-secret",
  };
  const previous = Object.fromEntries(Object.keys(fixture).map((key) => [key, process.env[key]]));
  Object.assign(process.env, fixture);
  return () => {
    Object.entries(previous).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  };
}

test("authenticated member action records exact current policy versions with server time", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", email: "member@example.com", app_metadata: {} }), { status: 200 });
    }
    if (String(url).includes("/rest/v1/policy_acceptances")) {
      return new Response(JSON.stringify([]), { status: 201, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const { default: handler } = await import(`../api/auth/consent.js?test=${Date.now()}`);
    const anonymousResponse = responseHarness();
    await handler({
      method: "POST",
      headers: {},
      body: { termsVersion: "2026-07-22", privacyVersion: "2026-12-09" },
    }, anonymousResponse);
    assert.equal(anonymousResponse.statusCode, 401);
    assert.equal(calls.length, 0);
    const stale = responseHarness();
    await handler({method: "POST", headers: { authorization: "Bearer member-token" }, body: {termsVersion:"2026-07-22", privacyVersion:"2026-07-22"}}, stale);
    assert.equal(stale.statusCode, 400);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith("/auth/v1/user"));
    calls.length = 0;

    const response = responseHarness();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer member-token" },
      body: { termsVersion: "2026-07-22", privacyVersion: "2026-12-09" },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { accepted: true, termsVersion: "2026-07-22", privacyVersion: "2026-12-09" });
    assert.equal(calls.length, 2);
    const insertUrl = new URL(calls[1].url);
    assert.equal(insertUrl.searchParams.get("on_conflict"), "user_id,terms_version,privacy_version");
    const insert = JSON.parse(calls[1].init.body);
    assert.deepEqual(insert, {
      user_id: "11111111-1111-4111-8111-111111111111",
      terms_version: "2026-07-22",
      privacy_version: "2026-12-09",
      source: "web-signup",
    });
    assert.equal("accepted_at" in insert, false);
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("policy acceptance migration is immutable, owner-scoped, and cascade-deleted", () => {
  const schema = read("supabase", "migrations", "20260807010000_auth_policy_acceptances.sql");
  const connectorSchema = read("supabase", "tradovate_connector.sql");
  assert.match(schema, /create table public\.policy_acceptances/i);
  assert.match(schema, /user_id uuid not null references auth\.users\s*\(id\) on delete cascade/i);
  assert.match(schema, /accepted_at timestamptz not null default now\(\)/i);
  assert.match(schema, /unique\s*\(user_id, terms_version, privacy_version\)/i);
  assert.match(schema, /enable row level security/i);
  assert.match(schema, /revoke all on public\.policy_acceptances from anon/i);
  assert.match(schema, /grant select, insert on public\.policy_acceptances to service_role/i);
  assert.match(schema, /auth\.uid\(\) = user_id/i);
  assert.match(schema, /prevent_policy_acceptance_update/i);
  assert.match(connectorSchema, /alter table public\.broker_connections[\s\S]*references auth\.users\s*\(id\) on delete cascade/i);
  assert.doesNotMatch(schema, /alter table public\.broker_connections/i);
  assert.doesNotMatch(schema, /grant insert[\s\S]*to authenticated/i);
});

test("session consent status is read from the server-owned acceptance row", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", email: "member@example.com", app_metadata: {} }), { status: 200 });
    }
    if (String(url).includes("/rest/v1/policy_acceptances")) {
      return new Response(JSON.stringify([{ id: "acceptance-1" }]), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const { default: handler } = await import(`../api/auth/consent.js?status=${Date.now()}`);
    const response = responseHarness();
    await handler({ method: "GET", headers: { authorization: "Bearer member-token" } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { accepted: true, termsVersion: "2026-07-22", privacyVersion: "2026-12-09" });
    assert.equal(calls.length, 2);
    const query = new URL(calls[1].url);
    assert.equal(query.searchParams.get("user_id"), "eq.11111111-1111-4111-8111-111111111111");
    assert.equal(query.searchParams.get("terms_version"), "eq.2026-07-22");
    assert.equal(query.searchParams.get("privacy_version"), "eq.2026-12-09");
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("opaque Supabase secret keys are sent only as apikey and never as a JWT bearer", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  let capturedHeaders;
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_fixture_only";
  global.fetch = async (_url, init = {}) => {
    capturedHeaders = init.headers;
    return new Response(JSON.stringify([{ id: "acceptance-1" }]), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const { hasPolicyAcceptance } = await import(`../api/_lib/supabase.js?opaque-secret=${Date.now()}`);
    const accepted = await hasPolicyAcceptance({
      userId: "11111111-1111-4111-8111-111111111111",
      termsVersion: "2026-07-22",
      privacyVersion: "2026-12-09",
    });
    assert.equal(accepted, true);
    assert.equal(capturedHeaders.apikey, "sb_secret_fixture_only");
    assert.equal(capturedHeaders.Authorization, undefined);
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("opaque Supabase secret keys are never misrepresented as JWTs during admin entitlement checks", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_fixture_only";
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers });
    if (String(url).includes("/auth/v1/admin/users/owner-1")) {
      return new Response(JSON.stringify({ id: "owner-1", email: "owner@example.com", app_metadata: { plan: "pro" } }), { status: 200 });
    }
    if (String(url).includes("/rest/v1/policy_acceptances")) {
      return new Response(JSON.stringify([{ id: "acceptance-1" }]), { status: 200 });
    }
    throw new Error(`unexpected entitlement call ${url}`);
  };
  try {
    const { requireProUserById } = await import(`../api/_lib/auth.js?opaque-admin=${Date.now()}`);
    const user = await requireProUserById("owner-1");
    assert.equal(user.id, "owner-1");
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.headers.apikey, "sb_secret_fixture_only");
      assert.equal(call.headers.Authorization, undefined);
    }
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("connector APIs reject authenticated users without current server-owned assent", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url) => {
    if (String(url).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", email: "member@example.com", app_metadata: {} }), { status: 200 });
    }
    if (String(url).includes("/auth/v1/admin/users/")) {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", email: "member@example.com", app_metadata: { plan: "pro" } }), { status: 200 });
    }
    if (String(url).includes("/rest/v1/policy_acceptances")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    throw new Error(`unexpected auth call ${url}`);
  };
  try {
    const { requirePolicyAcceptedUser, requireProUserById } = await import(`../api/_lib/auth.js?policy=${Date.now()}`);
    await assert.rejects(
      () => requirePolicyAcceptedUser({ headers: { authorization: "Bearer member-token" } }),
      (error) => error?.statusCode === 403,
    );
    await assert.rejects(
      () => requireProUserById("11111111-1111-4111-8111-111111111111"),
      (error) => error?.statusCode === 403,
    );
    for (const path of [
      ["api", "rithmic", "status.js"],
      ["api", "rithmic", "sync.js"],
      ["api", "tradovate", "connect.js"],
      ["api", "tradovate", "sync.js"],
    ]) {
      assert.match(read(...path), /requirePolicyAcceptedUser/);
    }
    const disconnectSource = read("server", "connectors", "disconnect.js");
    assert.match(disconnectSource, /requireAuthenticatedUser/);
    assert.doesNotMatch(disconnectSource, /requirePolicyAcceptedUser/);
    const connectorStatusSource = read("server", "connectors", "status.js");
    assert.match(connectorStatusSource, /requireAuthenticatedUser/);
    assert.match(connectorStatusSource, /listBrokerConnectionsForUser/);
    assert.match(connectorStatusSource, /sendTradovateStatus/);
    assert.doesNotMatch(connectorStatusSource, /requirePolicyAcceptedUser|requireProEntitlement/);
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("restricted connector discovery is owner-scoped and never returns credentials", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url) => {
    const requestUrl = String(url);
    calls.push(requestUrl);
    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "owner-1", email: "owner@example.com", app_metadata: {} }), { status: 200 });
    }
    if (requestUrl.includes("/rest/v1/broker_connections")) {
      return new Response(JSON.stringify([{ provider: "tradovate", status: "connected", expires_at: null, access_token_encrypted: "must-not-return" }]), { status: 200 });
    }
    throw new Error(`unexpected status call ${requestUrl}`);
  };
  try {
    const { default: handler } = await import(`../server/connectors/status.js?test=${Date.now()}`);
    const response = responseHarness();
    await handler({ method: "GET", headers: { authorization: "Bearer owner-token" } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { providers: [{ expiresAt: null, provider: "tradovate", status: "reconnect-required" }] });
    assert.match(calls[1], /user_id=eq\.owner-1/);
    assert.match(calls[1], /select=provider%2Cstatus%2Cexpires_at/);
    assert.doesNotMatch(JSON.stringify(response.body), /access_token|must-not-return/i);
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("provider status routes share one authenticated function within the Hobby deployment limit", async () => {
  const restoreTradovateEnv = installCompleteTradovateEnvironment();
  const apiRoot = join(root, "api");
  const endpointFiles = listFiles(apiRoot).filter((path) => {
    const relative = path.slice(apiRoot.length + 1).replaceAll("\\", "/");
    return /\.(js|ts)$/.test(relative) && !relative.split("/").some((part) => part.startsWith("_"));
  });
  assert.equal(endpointFiles.length, 12, "Billing and Passport remain within the 12-function limit");

  const vercel = JSON.parse(read("vercel.json"));
  assert.deepEqual(vercel.rewrites, [
    { source: "/api/tradovate/status", destination: "/api/connectors/status?provider=tradovate" },
  ]);

  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url) => {
    const requestUrl = String(url);
    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "owner-1", email: "owner@example.com", app_metadata: {} }), { status: 200 });
    }
    if (requestUrl.includes("/rest/v1/broker_connections")) {
      assert.match(requestUrl, /user_id=eq\.owner-1/);
      assert.match(requestUrl, /provider=eq\.tradovate/);
      assert.equal(new URL(requestUrl).searchParams.get("id"), null, "The authenticated owner, not a cookie, selects the retained link");
      assert.equal(new URL(requestUrl).searchParams.get("select"), "id,status,expires_at");
      return new Response(JSON.stringify([{ id: "connection-1", status: "connected", expires_at: "2099-08-08T00:00:00.000Z" }]), { status: 200 });
    }
    throw new Error(`unexpected consolidated status call ${requestUrl}`);
  };
  try {
    const { default: handler } = await import(`../server/connectors/status.js?provider-test=${Date.now()}`);
    const response = responseHarness();
    await handler({
      method: "GET",
      query: { provider: "tradovate" },
      headers: {
        authorization: "Bearer owner-token",
        cookie: "cova_tradovate_connection=connection-1",
      },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      available: true,
      connected: true,
      linked: true,
      connectionId: "connection-1",
      provider: "Tradovate",
      status: "connected",
      expiresAt: "2099-08-08T00:00:00.000Z",
    });
  } finally {
    restoreTradovateEnv();
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("Tradovate status recovers the authenticated owner's durable connection when its browser cookie is missing", async () => {
  const restoreTradovateEnv = installCompleteTradovateEnvironment();
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url) => {
    const requestUrl = String(url);
    calls.push(requestUrl);
    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "owner-1", email: "owner@example.com", app_metadata: {} }), { status: 200 });
    }
    if (requestUrl.includes("/rest/v1/broker_connections")) {
      const query = new URL(requestUrl);
      assert.equal(query.searchParams.get("user_id"), "eq.owner-1");
      assert.equal(query.searchParams.get("provider"), "eq.tradovate");
      assert.equal(query.searchParams.get("status"), "in.(connected,expired)");
      assert.equal(query.searchParams.get("limit"), "1");
      assert.equal(query.searchParams.get("id"), null);
      return new Response(JSON.stringify([{
        id: "durable-connection-1",
        provider: "tradovate",
        status: "connected",
        expires_at: "2099-08-08T00:00:00.000Z",
        access_token_encrypted: "must-not-return",
      }]), { status: 200 });
    }
    throw new Error(`unexpected recovered status call ${requestUrl}`);
  };
  try {
    const { default: handler } = await import(`../server/connectors/status.js?cookie-recovery=${Date.now()}`);
    const response = responseHarness();
    await handler({
      method: "GET",
      query: { provider: "tradovate" },
      headers: { authorization: "Bearer owner-token", cookie: "" },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      available: true,
      connected: true,
      linked: true,
      connectionId: "durable-connection-1",
      provider: "Tradovate",
      status: "connected",
      expiresAt: "2099-08-08T00:00:00.000Z",
    });
    assert.match(String(response.headers["Set-Cookie"] || ""), /^cova_tradovate_connection=durable-connection-1;/);
    assert.doesNotMatch(JSON.stringify(response.body), /access_token|must-not-return/i);
    assert.equal(calls.length, 2);
  } finally {
    restoreTradovateEnv();
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("Tradovate status keeps a retained owner connection revocable while provider configuration is incomplete", async () => {
  const restoreTradovateEnv = installCompleteTradovateEnvironment();
  delete process.env.TRADOVATE_CLIENT_SECRET;
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url) => {
    const requestUrl = String(url);
    if (requestUrl.endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "owner-1", email: "owner@example.com", app_metadata: {} }), { status: 200 });
    }
    if (requestUrl.includes("/rest/v1/broker_connections")) {
      return new Response(JSON.stringify([{
        id: "retained-connection-1",
        provider: "tradovate",
        status: "connected",
        expires_at: "2099-08-08T00:00:00.000Z",
        access_token_encrypted: "must-not-return",
      }]), { status: 200 });
    }
    throw new Error(`unexpected unavailable status call ${requestUrl}`);
  };
  try {
    const { default: handler } = await import(`../server/connectors/status.js?unavailable-retained=${Date.now()}`);
    const response = responseHarness();
    await handler({
      method: "GET",
      query: { provider: "tradovate" },
      headers: { authorization: "Bearer owner-token", cookie: "" },
    }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, {
      available: false,
      connected: true,
      linked: true,
      connectionId: "retained-connection-1",
      provider: "Tradovate",
      status: "configuration-unavailable",
      expiresAt: "2099-08-08T00:00:00.000Z",
    });
    assert.match(String(response.headers["Set-Cookie"] || ""), /^cova_tradovate_connection=retained-connection-1;/);
    assert.doesNotMatch(JSON.stringify(response.body), /access_token|must-not-return/i);
  } finally {
    restoreTradovateEnv();
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("browser signup confirms policy only after Supabase authenticates the member", () => {
  const authPanels = read("src", "components", "AuthPanels.tsx");
  const app = read("src", "App.tsx");
  const legal = read("src", "lib", "legal.ts");
  assert.match(legal, /CURRENT_PRIVACY_VERSION/);
  assert.doesNotMatch(authPanels, /consent-intent|covaConsent/);
  assert.match(authPanels, /pendingPolicyConfirmation/);
  assert.match(authPanels, /onPolicyAccepted/);
  assert.match(app, /pendingSupabaseSession/);
  assert.match(app, /acceptPendingPolicies/);
  assert.match(app, /fetchPolicyAcceptance\([^)]*["']GET["']/);
  assert.match(app, /fetchPolicyAcceptance\([^)]*["']POST["']/);
  assert.match(app, /if\s*\(!consent\.accepted\)[\s\S]*setPendingSupabaseSession\(session\)/);
  assert.match(app, /consent\.accepted[\s\S]*completeAuth\(/);
});

test("logout dispatches only the captured bearer with single-session scope", async () => {
  const src = read("src", "lib", "supabaseClient.ts");
  const fn = src.match(/export async function signOutSupabase\(session: Session\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(fn);
  const calls = [], session = { user: { id: 'member' }, access_token: 'inert' };
  const context = { sessionIdentity: s => s?.user?.id || '', getSupabaseClient: () => ({ auth: {
    admin: { signOut: async (...args) => { calls.push(args); return { error: null }; } },
    getSession: assert.fail, signOut: assert.fail,
  } }) };
  runInNewContext(fn.replace('export ', '').replace('session: Session','session') + '; this.logout = signOutSupabase;', context);
  assert.ok((await context.logout(null)).error); assert.equal(calls.length, 0);
  assert.equal((await context.logout(session)).error, null); assert.deepEqual(calls, [['inert', 'local']]);
});

test("account deletion removes the auth owner first and relies on database cascades", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "11111111-1111-4111-8111-111111111111", email: "member@example.com", app_metadata: {} }), { status: 200 });
    }
    if (String(url).includes("/auth/v1/admin/users/11111111-1111-4111-8111-111111111111") && init.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    throw new Error(`unexpected pre-delete call ${url}`);
  };
  try {
    const { default: handler } = await import(`../api/account/delete.js?test=${Date.now()}`);
    const response = responseHarness();
    await handler({ method: "DELETE", headers: { authorization: "Bearer member-token" } }, response);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body, { deleted: true });
    assert.equal(calls.length, 2);
    assert.doesNotMatch(String(response.headers["Clear-Site-Data"] || ""), /storage/i);
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("temporary auth validation failures hide data without deleting member-scoped storage", () => {
  const app = read("src", "App.tsx");
  const lockBody = app.match(/function lockWorkspace\([^)]*\)\s*\{([\s\S]*?)\r?\n  \}/)?.[1];
  assert.ok(lockBody);
  assert.doesNotMatch(lockBody, /localStorage|removeOwnedSession|removeDeletedOwnerStorage|removeCurrentIdentityStorage|tryPurgeCurrentAccountDeviceData/);
  assert.match(app, /function removeOwnedSessionLocked[\s\S]*?if \(ownsReceipt\)[\s\S]*?localStorage.removeItem\(key\)/);
  assert.match(app, /async function deleteAccount\(\)[\s\S]*?await finishConfirmedDeletion\(deletionSession, false,/);
});

test("account deletion removes every Cova record scoped to the current browser identity", () => {
  const source = read("src", "lib", "storageScope.ts");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const records = new Map();
  const localStorage = {
    get length() { return records.size; },
    getItem(key) { return records.has(key) ? records.get(key) : null; },
    key(index) { return [...records.keys()][index] ?? null; },
    removeItem(key) { records.delete(key); },
    setItem(key, value) { records.set(key, String(value)); },
  };
  const module = { exports: {} };
  runInNewContext(compiled, { exports: module.exports, localStorage, sessionStorage: { length: 0, key: () => null, removeItem() {} }, module });
  const storageScope = module.exports;

  storageScope.setActiveStorageIdentity("member@example.com");
  const currentSuffix = ":member%40example.com";
  localStorage.setItem(`cova-journal-v1${currentSuffix}`, "current");
  localStorage.setItem(`cova-retired-record-v1${currentSuffix}`, "retired");
  localStorage.setItem("cova-journal-v1:other%40example.com", "other");
  localStorage.setItem("cova-global-setting-v1", "global");
  localStorage.setItem(`third-party-record${currentSuffix}`, "unrelated");

  storageScope.removeCurrentIdentityStorage();

  assert.equal(localStorage.getItem(`cova-journal-v1${currentSuffix}`), null);
  assert.equal(localStorage.getItem(`cova-retired-record-v1${currentSuffix}`), null);
  assert.equal(localStorage.getItem("cova-journal-v1:other%40example.com"), "other");
  assert.equal(localStorage.getItem("cova-global-setting-v1"), "global");
  assert.equal(localStorage.getItem(`third-party-record${currentSuffix}`), "unrelated");

  const app = read("src", "App.tsx");
  const purgeBody = app.match(/function tryPurgeCurrentAccountDeviceData\(\)\s*\{([\s\S]*?)\n  \}/)?.[1] || "";
  assert.match(purgeBody, /removeCurrentIdentityStorage\(\)/);
  assert.doesNotMatch(purgeBody, /removeScopedStorage/);
});

test("identity preparation synchronously invalidates in-flight deletion cleanup before deferred validation", () => {
  const app = read("src", "App.tsx");
  const advanceSource = extractAdvanceAuthGeneration(app);
  const prepareSource = app.match(/function prepareSupabaseIdentity\(session: SupabaseSession\)\s*\{[\s\S]*?\n  \}/)?.[0] || "";
  assert.ok(prepareSource);

  const events = [];
  const context = {
    authGenerationRef: { current: 11 },
    identitySwitchGenerationRef: { current: 3 },
    providerSessionRef: { current: { access_token: "token-A", user: { id: "user-A" } } },
    validatedAccessTokenRef: { current: "token-A" },
    activeProviderUserIdRef: { current: "user-A" },
    pendingPolicyUserIdRef: { current: null },
    passwordRecoveryUserIdRef: { current: null },
    authCeremonyActiveRef: { current: true },
    providerAuthAttemptIdRef: { current: 4 },
    workspaceSearchRef: { current: { revoke: () => events.push(`search:${context.authGenerationRef.current}`) } },
    revokeAskCovaAccess: () => events.push(`revoke:${context.authGenerationRef.current}`),
    hideWorkspaceForAuthCheck: () => events.push("hide-workspace"),
    setPendingSupabaseSession: (value) => events.push(`pending:${value?.user?.id || "none"}`),
    setPasswordRecoverySession: (value) => events.push(`recovery:${value?.user?.id || "none"}`),
    setAuthMode: (value) => events.push(`mode:${value || "none"}`),
  };
  const executable = prepareSource.replace("session: SupabaseSession", "session");
  runInNewContext(`${advanceSource}\n${executable}; globalThis.prepareSupabaseIdentity = prepareSupabaseIdentity;`, context);

  context.prepareSupabaseIdentity({ access_token: "token-B", user: { id: "user-B" } });

  assert.equal(context.authGenerationRef.current, 12);
  assert.equal(context.identitySwitchGenerationRef.current, 4);
  assert.equal(context.providerSessionRef.current, null);
  assert.equal(context.validatedAccessTokenRef.current, "");
  assert.equal(context.authCeremonyActiveRef.current, false);
  assert.equal(context.providerAuthAttemptIdRef.current, 5);
  assert.equal(
    context.authGenerationRef.current === 11 && context.providerSessionRef.current?.user.id === "user-A",
    false,
  );
  assert.deepEqual(events, ["search:11", "revoke:11", "hide-workspace", "pending:none", "recovery:none", "mode:none"]);
});

test("password recovery pins the mutation to the captured bearer and aborts on identity switch", async () => {
  const app = read("src", "App.tsx");
  const guardSource = app.match(/function isCurrentPasswordRecoveryTask\(session: SupabaseSession, generation: number, identityGeneration: number\)\s*\{[\s\S]*?\n  \}/)?.[0] || "";
  const updateSource = app.match(/async function updatePendingPassword\(password: string\)\s*\{[\s\S]*?\n  \}/)?.[0] || "";
  assert.ok(guardSource && updateSource);

  let resolveVerification;
  const updateCalls = [];
  const context = {
    authGenerationRef: { current: 7 },
    identitySwitchGenerationRef: { current: 3 },
    passwordRecoveryUserIdRef: { current: "user-A" },
    passwordRecoverySessionIdRef: { current: "session-A" },
    providerSessionRef: { current: { access_token: "token-A", user: { id: "user-A", email: "a@example.com" } } },
    providerSessionsBlockedRef: { current: false },
    getSupabaseAuthSessionId: (token) => token === "token-A" ? "session-A" : "session-B",
    emailAttemptIsCurrent: () => true,
    verifySupabaseRecoveryIdentity: () => new Promise((resolve) => { resolveVerification = resolve; }),
    updateSupabasePassword: async (...args) => { updateCalls.push(args); return { data: { user: { id: "user-A" } }, error: null }; },
  };
  const executable = `${guardSource
    .replace("session: SupabaseSession, generation: number, identityGeneration: number", "session, generation, identityGeneration")}\n${updateSource.replace("password: string", "password")}\nglobalThis.updatePendingPassword = updatePendingPassword;`;
  runInNewContext(executable, context);

  const switched = context.updatePendingPassword("next-password");
  assert.equal(typeof resolveVerification, "function");
  context.providerSessionRef.current = { access_token: "token-B", user: { id: "user-B", email: "b@example.com" } };
  context.passwordRecoveryUserIdRef.current = null;
  context.identitySwitchGenerationRef.current = 4;
  resolveVerification({ data: { user: { id: "user-A" } }, error: null });
  await assert.rejects(switched, /session changed/);
  assert.equal(updateCalls.length, 0, "Identity switch must stop before the password mutation dispatches.");

  context.authGenerationRef.current = 9;
  context.identitySwitchGenerationRef.current = 5;
  context.passwordRecoveryUserIdRef.current = "user-A";
  context.providerSessionRef.current = { access_token: "token-A", user: { id: "user-A", email: "a@example.com" } };
  context.verifySupabaseRecoveryIdentity = async () => ({ data: { user: { id: "user-A" } }, error: null });
  await context.updatePendingPassword("final-password");
  assert.deepEqual(updateCalls.at(-1), ["final-password", "token-A", "user-A"]);
});

test("provider auth attempt IDs reject stale responses and stale aborts", () => {
  const app = read("src", "App.tsx");
  const startSource = app.match(/function startProviderAuthAttempt\(\) \{[\s\S]*?\n  \}/)?.[0];
  const abortSource = app.match(/function abortProviderAuthAttempt\(attemptId: number\) \{[\s\S]*?\n  \}/)?.[0]
    ?.replace("attemptId: number", "attemptId");
  const currentSource = app.match(/function acceptPasswordResponse\(session: SupabaseSession, attemptId: number\) \{[\s\S]*?\n  \}/)?.[0]
    ?.replace("session: SupabaseSession, attemptId: number", "session, attemptId");
  assert.ok(startSource && abortSource && currentSource, "Provider attempt guards must be extractable.");

  let invalidations = 0;
  const context = {
    authCeremonyActiveRef: { current: false },
    invalidateProviderSession: () => { invalidations += 1; },
    requireFreshSignIn: () => {}, emailAttempt: { current: null }, localStorage: {},
    getSessionOwner: () => ({capture:() => ({identity:'initial',generation:'g',revision:0})}), emailAttemptIsCurrent: () => true,
    sessionIdentity: session => session.user.id, startSupabaseValidation: session => { context.validated = session; },
    providerAuthAttemptIdRef: { current: 0 },
    providerSessionRef: { current: null },
    providerSessionsBlockedRef: { current: true },
  };
  runInNewContext(`${startSource}\n${abortSource}\n${currentSource}\nthis.start = startProviderAuthAttempt; this.abort = abortProviderAuthAttempt; this.isCurrent = acceptPasswordResponse;`, context);

  const attemptA = context.start();
  const attemptB = context.start();
  const sessionA = { access_token: "A", user: { id: "user-A" } };
  const sessionB = { access_token: "B", user: { id: "user-B" } };
  assert.equal(context.isCurrent(sessionA, attemptA), false); assert.equal(context.validated, undefined);
  assert.equal(context.isCurrent(sessionB, attemptB), true); assert.equal(context.validated, sessionB);

  context.abort(attemptA);
  assert.equal(context.providerAuthAttemptIdRef.current, attemptB);
  assert.equal(context.providerSessionsBlockedRef.current, false);

  context.abort(attemptB);
  assert.equal(context.providerAuthAttemptIdRef.current, attemptB + 1);
  assert.equal(context.providerSessionsBlockedRef.current, true);
  assert.equal(context.authCeremonyActiveRef.current, false);
  assert.equal(invalidations, 3);
});

test("queued session cleanup rechecks user and session under the publication lock", async () => {
  const app = read("src", "App.tsx");
  const methods = ['removeOwnedSession','removeOwnedSessionLocked'].map(name=>{
    const fn=app.match(new RegExp('function '+name+'\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}'))?.[0];
    assert.ok(fn);return fn;
  });
  const fn=methods.join('\n');
  const session = { user: { id: 'member' }, access_token: 'initial' };
  let run, live = 'member:initial', receipt = 'initial'; const removed = [];
  const ctx = { withSessionStore: fn => { run = fn; },
    getSessionOwner: () => ({owns: s => s === session && live === 'member:initial', removeLocked: s => {assert.equal(s,session); assert.equal(live,'member:initial'); removed.push('sdk'); return true;}}),
    getActiveStorageIdentity: () => 'member', sessionIdentity: () => 'member:initial', getSupabaseAuthSessionId: () => 'initial',
    localStorage: { getItem: () => JSON.stringify({ source:'supabase', userId:'member', providerSessionId:receipt }), removeItem: key => removed.push(key) },
    sessionStorageKey: key => key, AUTH_SESSION_KEY:'receipt', OAUTH_FIRM_KEY:'firm', COVA_SUPABASE_STORAGE_KEY:'sdk',
    clearActiveStorageIdentity: () => removed.push('identity'), cancelGoogleSignIn: () => removed.push('attempt') };
  const js = ts.transpileModule(fn, { compilerOptions:{ target:ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(js + '; this.cleanup = removeOwnedSession;', ctx);
  for (const successor of ['other:initial', 'member:new-login', '']) {
    live = 'member:initial'; ctx.cleanup(session); live = successor;
    assert.equal(run(), false); assert.deepEqual(removed, []);
  }
  live = 'member:initial'; receipt = 'new-login'; ctx.cleanup(session); run();
  assert.equal(removed.includes('receipt'), false); assert.equal(removed.includes('identity'), false);
  removed.length = 0; receipt = 'initial'; ctx.cleanup(session);
  assert.equal(run(), true); assert.deepEqual(removed, ['receipt','firm','identity','attempt','sdk']);
});

test("blocked provider events cannot reopen sign-in or password recovery", () => {
  const app = read("src", "App.tsx");
  const listenerBody = app.match(/client\.auth\.onAuthStateChange\(\(event, session\) => \{([\s\S]*?)\n    \}\);/)?.[1] || "";
  assert.ok(listenerBody);
  const events = [];
  const context = {
    emailAttempt: { current: null }, localStorage: {}, storedSupabaseIdentity: () => 'member:session', sessionIdentity: () => 'member:session',
    providerSessionsBlockedRef: { current: true },
    passwordRecoveryUserIdRef: { current: null },
    beginPasswordRecovery: (session) => events.push(`recovery:${session.user.id}`),
    isPersistedSupabasePasswordRecoverySession: () => false,
    consumeSupabasePasswordRecoveryEvent: (event) => event === "PASSWORD_RECOVERY",
    rejectMismatchedPasswordRecoverySession: () => false,
  };
  runInNewContext(`globalThis.listener = (event, session) => {${listenerBody}\n};`, context);
  const session = { access_token: "late", user: { id: "user-A", email: "a@example.com" } };
  context.listener("PASSWORD_RECOVERY", session);
  context.listener("SIGNED_IN", session);
  assert.deepEqual(events, []);
  context.providerSessionsBlockedRef.current = false;
  context.listener("PASSWORD_RECOVERY", session);
  assert.deepEqual(events, [], "Even an unblocked tab cannot start recovery from a sibling notification");
});

test("auth generation prevents stale validation from reopening a signed-out identity", () => {
  const app = read("src", "App.tsx");
  assert.match(app, /authGenerationRef/);
  assert.match(app, /providerSessionsBlockedRef/);
  assert.match(app, /isCurrentSupabaseTask/);
  assert.match(app, /completeSupabaseAuth\(session,\s*generation\)/);
  assert.match(app, /await fetchPolicyAcceptance[\s\S]*if\s*\(!isCurrentSupabaseTask/);
  assert.match(app, /switchingIdentity[\s\S]*hideWorkspaceForAuthCheck/);
  assert.doesNotMatch(app, /event === "SIGNED_IN"\)\s*\{\s*providerSessionsBlockedRef\.current = false/);
});

test("token refresh adopts the new bearer without replaying login completion", () => {
  const app = read("src", "App.tsx");
  assert.match(app, /event === "TOKEN_REFRESHED"[\s\S]*adoptSupabaseSession/);
  assert.match(app, /function adoptSupabaseSession/);
});

test("same-user refresh and sign-out preserve confirmed deletion cleanup while an identity switch blocks it", () => {
  const app = read("src", "App.tsx");
  const advanceSource = extractAdvanceAuthGeneration(app);
  const adoptSource = app.match(/function adoptSupabaseSession\(session: SupabaseSession\)\s*\{[\s\S]*?\n  \}/)?.[0] || "";
  const prepareSource = app.match(/function prepareSupabaseIdentity\(session: SupabaseSession\)\s*\{[\s\S]*?\n  \}/)?.[0] || "";
  const continuitySource = app.match(/function hasDeletionIdentityContinuity\(userId: string, identityGeneration: number\)\s*\{[\s\S]*?\n  \}/)?.[0] || "";
  assert.ok(adoptSource);
  assert.ok(prepareSource);
  assert.ok(continuitySource);

  const acceptedAskGenerations = [];
  const revocations = [];
  const searchRevocations = [];
  const context = {
    authGenerationRef: { current: 11 },
    identitySwitchGenerationRef: { current: 5 },
    authSessionRef: { current: {userId:"user-A"} },
    manualTradeAuth: { current: new ManualTradeAuth() },
    toImportPrincipalIdentity,
    getSupabaseAuthSessionId: () => "session-A",
    providerSessionRef: { current: { access_token: "token-A", user: { id: "user-A", email: "a@example.com" } } },
    validatedAccessTokenRef: { current: "token-A" },
    pendingPolicyUserIdRef: { current: null },
    passwordRecoveryUserIdRef: { current: null },
    authCeremonyActiveRef: { current: true },
    providerAuthAttemptIdRef: { current: 4 },
    activeProviderUserIdRef: { current: "user-A" },
    workspaceSearchRef: { current: { revoke: () => searchRevocations.push([
      context.authGenerationRef.current,
      context.providerSessionRef.current?.access_token,
    ]) } },
    revokeAskCovaAccess: () => revocations.push([
      context.authGenerationRef.current,
      context.providerSessionRef.current?.access_token,
    ]),
    hideWorkspaceForAuthCheck: () => undefined,
    setPendingSupabaseSession: () => undefined,
    setPasswordRecoverySession: () => undefined,
    setAuthMode: () => undefined,
    acceptedAskGenerationRef: { set current(value) { acceptedAskGenerations.push(value); } },
    setAuthSession: () => undefined,
    getSupabaseUserPlan: () => "free",
    normalizePlan: () => "free",
  };
  const executable = `${adoptSource.replace("session: SupabaseSession", "session")}\n${prepareSource.replace("session: SupabaseSession", "session")}\n${continuitySource.replace("userId: string, identityGeneration: number", "userId, identityGeneration")}\nglobalThis.adoptSupabaseSession = adoptSupabaseSession; globalThis.prepareSupabaseIdentity = prepareSupabaseIdentity; globalThis.hasDeletionIdentityContinuity = hasDeletionIdentityContinuity;`;
  runInNewContext(ts.transpileModule(`${advanceSource}\n${executable}`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText, context);

  context.adoptSupabaseSession({ access_token: "token-A-refreshed", user: { id: "user-A", email: "a@example.com" } });
  assert.equal(context.authGenerationRef.current, 12);
  assert.deepEqual(acceptedAskGenerations, [12], "Covee follows the accepted refresh");
  assert.equal(context.identitySwitchGenerationRef.current, 5);
  assert.equal(context.hasDeletionIdentityContinuity("user-A", 5), true);
  assert.deepEqual(revocations, [[11, "token-A"]], "refresh revokes before incrementing or adopting the new bearer");

  context.providerSessionRef.current = null;
  assert.equal(context.hasDeletionIdentityContinuity("user-A", 5), true);
  assert.deepEqual(revocations, [[11, "token-A"]]);

  context.providerSessionRef.current = { access_token: "token-A-refreshed", user: { id: "user-A", email: "a@example.com" } };
  context.prepareSupabaseIdentity({ access_token: "token-B", user: { id: "user-B", email: "b@example.com" } });
  assert.equal(context.authGenerationRef.current, 13);
  assert.equal(context.identitySwitchGenerationRef.current, 6);
  assert.equal(context.hasDeletionIdentityContinuity("user-A", 5), false);
  assert.deepEqual(revocations, [[11, "token-A"], [12, "token-A-refreshed"]]);

  context.activeProviderUserIdRef.current = "user-B";
  context.providerSessionRef.current = { access_token: "token-B", user: { id: "user-B", email: "b@example.com" } };
  context.prepareSupabaseIdentity({ access_token: "token-A-new", user: { id: "user-A", email: "a@example.com" } });
  assert.equal(context.authGenerationRef.current, 14);
  assert.equal(context.identitySwitchGenerationRef.current, 7);
  assert.equal(context.hasDeletionIdentityContinuity("user-A", 5), false);
  assert.deepEqual(revocations, [[11, "token-A"], [12, "token-A-refreshed"], [13, "token-B"]]);
  assert.deepEqual(acceptedAskGenerations, [12], "identity changes cannot grant Covee access");
  assert.deepEqual(searchRevocations, revocations, "search revokes under the same old identity and generation as beta access");

  const normalDeletion = app.match(/async function deleteAccount\(\)\s*\{([\s\S]*?)\r?\n  \}\r?\n\r?\n  function signInAsDevPreview/)?.[1] || "";
  const pendingDeletion = app.match(/async function deletePendingAccount\(\)\s*\{([\s\S]*?)\r?\n  \}\r?\n\r?\n  function handleSupabaseAuthFailure/)?.[1] || "";
  assert.match(normalDeletion, /const deletionIdentityGeneration = identitySwitchGenerationRef\.current/);
  assert.match(normalDeletion, /!hasDeletionIdentityContinuity\(deletingUserId, deletionIdentityGeneration\)/);
  assert.match(pendingDeletion, /const deletionIdentityGeneration = identitySwitchGenerationRef\.current/);
  assert.match(pendingDeletion, /!hasDeletionIdentityContinuity\(session\.user\.id, deletionIdentityGeneration\)/);
});

test("sign-out locks locally before bounded remote cleanup", () => {
  const app = read("src", "App.tsx");
  const body = app.match(/async function signOut\(\)\s*\{([\s\S]*?)\r?\n  \}\r?\n\r?\n  async function deleteAccount/)?.[1] || "";
  assert.ok(body.indexOf("lockWorkspace(") >= 0 && body.indexOf("lockWorkspace(") < body.indexOf("await "));
  assert.match(body, /AbortSignal\.timeout/);
});

test("restricted verified members retain cleanup and deletion controls", () => {
  const authPanels = read("src", "components", "AuthPanels.tsx");
  assert.match(authPanels, /Check saved providers/);
  assert.match(authPanels, /Disconnect saved providers/);
  assert.match(authPanels, /Delete account/);
  assert.match(authPanels, /Sign out/);
});

test("deletion device binding follows the installed login, not verification timestamps or an old-build receipt", () => {
  const app = read('src','App.tsx');
  const source = ['deletedOwnerSlots','deletionDeviceBinding'].map(name=>{
    const fn = app.match(new RegExp('function '+name+'\\([\\s\\S]*?\\n  \\}'))?.[0];
    assert.ok(fn); return fn;
  }).join('\n');
  const {SessionCoordinator} = load('src/lib/sessionCoordinator.ts');
  const {sessionStorageKey, slotStorageKey, CUSTOMER_SESSION_KEY, LEGACY_SESSION_KEY} = load('src/lib/storageScope.ts');
  const records = new Map(), store = {getItem:k=>records.get(k) ?? null, setItem:(k,v)=>records.set(k,v), removeItem:k=>records.delete(k)};
  const owner = new SessionCoordinator({store, key:LEGACY_SESSION_KEY, isolatedKey:CUSTOMER_SESSION_KEY,
    identity:s=>s && s.user.id + ':' + s.access_token, lock:async fn=>fn(), notify() {}, exchange:assert.fail});
  const key = k=>sessionStorageKey(k,false,store);
  const context = {AUTH_SESSION_KEY:'workspace', getSessionOwner:()=>owner, sessionStorageKey:key, slotStorageKey,
    getActiveStorageIdentity:slot=>store.getItem(slot ? slotStorageKey('active',slot) : key('active')) || '', getSupabaseAuthSessionId:t=>t, localStorage:store};
  runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
  const make = (id,sid)=>({user:{id},access_token:sid,refresh_token:'fixture-refresh'});
  owner.installLocked(make('legacy','old'));
  store.setItem('workspace',JSON.stringify({source:'supabase',userId:'legacy',providerSessionId:'old'}));
  store.setItem('active','legacy');
  const session = make('member-a','session-a'); owner.installLocked(session,true);
  const bind=pending=>context.deletionDeviceBinding(session,pending);
  assert.notEqual(bind(true),null); assert.equal(bind(false),null);
  const saved={source:'supabase',userId:'member-a',providerSessionId:'session-a'};
  store.setItem(key('active'),'member-a'); store.setItem(key('workspace'),JSON.stringify(saved));
  const initial=bind(false);assert.notEqual(initial,null);
  store.setItem(key('workspace'),JSON.stringify({...saved,signedInAt:'refreshed'})); assert.equal(bind(false),initial);
  for(const data of [{...saved,userId:'member-b'},{...saved,providerSessionId:'session-b'}]){
    store.setItem(key('workspace'),JSON.stringify(data));assert.equal(bind(true),null);assert.equal(bind(false),null);
  }
  store.setItem(key('workspace'),JSON.stringify(saved));store.setItem(key('active'),'member-b');assert.equal(bind(true),null);
  store.setItem(key('active'),'member-a'); owner.installLocked(make('member-a','session-a'),true);
  assert.equal(bind(true),null,'even the same provider identity cannot inherit a previous installation');
  owner.removeLocked(owner.peek());assert.equal(bind(false),null,'isolated tombstone never falls back to the legacy owner');
});

test("confirmed server deletion checks continuity under the publication lock and never starts an SDK sign-out", () => {
  const app = read('src','App.tsx');
  const cleanup=app.match(/function finishConfirmedDeletion\([\s\S]*?\n  \}/)?.[0] || '';
  assert.match(cleanup,/const revokeLocal = \(\) => \{\s*if \(staged && googleProof.current\) closeStagedGoogle\(\); else abandonAuthSheet\(\)/);
  assert.match(cleanup,/withSessionStore\(\(\) => \{[\s\S]*?!current\(\)[\s\S]*?revokeLocal\(\)[\s\S]*?removeDeletedOwnerStorage\(session.user.id\)/);
  assert.match(cleanup,/for \(const \{slot, login, receiptId, active\} of slots\)[\s\S]*?removeDeletedLoginLocked\(owner, slot, login\)/);
  for (const name of ['deleteAccount','deletePendingAccount']) {
    const body=app.match(new RegExp('async function '+name+'\\(\\)\\s*\\{[\\s\\S]*?\\n  \\}'))?.[0] || '';
    assert.match(body,/await fetch\([\s\S]*?!response\??.ok \|\| !data.deleted[\s\S]*?await finishConfirmedDeletion\(/);
    assert.doesNotMatch(body,/signOutSupabase\(|window.confirm\(/);
  }
  assert.doesNotMatch(cleanup,/setActiveStorageIdentity\(|signOutSupabase\(/);
  assert.match(read('api','account','delete.js'), /await deleteAuthUser\(user.id\)/);
});

test("account deletion pins the validated identity and bearer across the request", () => {
  const app = read("src", "App.tsx");
  const advanceSource = extractAdvanceAuthGeneration(app);
  const events = [];
  let generation = 11;
  const context = {
    authGenerationRef: {
      get current() { return generation; },
      set current(value) { events.push(`generation:${value}`); generation = value; },
    },
    workspaceSearchRef: { current: { revoke: () => events.push(`search:${generation}`) } },
    revokeAskCovaAccess: () => events.push(`revoke:${generation}`),
  };
  runInNewContext(`${advanceSource}\nadvanceAuthGeneration();`, context);
  assert.equal(generation, 12);
  assert.deepEqual(events, ["search:11", "revoke:11", "generation:12"]);
  const body = app.match(/async function deleteAccount\(\)\s*\{([\s\S]*?)\r?\n  \}\r?\n\r?\n  function signInAsDevPreview/)?.[1] || "";
  assert.match(body, /const deletingUserId = authSession\.userId/);
  assert.match(body, /const deletionSession = providerSessionRef\.current/);
  assert.match(body, /deletionSession\.user\.id !== deletingUserId/);
  assert.match(body, /validatedAccessTokenRef\.current !== deletionSession\.access_token/);
  assert.match(body, /Authorization: `Bearer \$\{deletionSession\.access_token\}`/);
  assert.match(body, /const deletionIdentityGeneration = identitySwitchGenerationRef\.current/);
  assert.match(body, /const deletionIdentityGeneration = identitySwitchGenerationRef\.current;\s*advanceAuthGeneration\(\);\s*try \{\s*const response = await fetch\(/);
  assert.equal([...body.matchAll(/\badvanceAuthGeneration\(/g)].length, 1);
  assert.match(body, /!hasDeletionIdentityContinuity\(deletingUserId, deletionIdentityGeneration\)/);
  assert.doesNotMatch(body, /authGenerationRef\.current !== deletionGeneration/);
  assert.doesNotMatch(body, /authorizedFetch\(["']\/api\/account\/delete/);

  const pendingBody = app.match(/async function deletePendingAccount\(\)\s*\{([\s\S]*?)\r?\n  \}\r?\n\r?\n  function handleSupabaseAuthFailure/)?.[1] || "";
  assert.match(pendingBody, /const deletionIdentityGeneration = identitySwitchGenerationRef\.current/);
  assert.match(pendingBody, /const deletionIdentityGeneration = identitySwitchGenerationRef\.current;\s*advanceAuthGeneration\(\);\s*const response = await fetch\(/);
  assert.equal([...pendingBody.matchAll(/\badvanceAuthGeneration\(/g)].length, 1);
  assert.match(pendingBody, /!hasDeletionIdentityContinuity\(session\.user\.id, deletionIdentityGeneration\)/);
  assert.doesNotMatch(pendingBody, /authGenerationRef\.current !== deletionGeneration/);
});

test("provider reconnect is unique per owner and disconnect deletes every owner-provider credential", () => {
  const storage = read("api", "_lib", "supabase.js");
  const disconnect = read("server", "connectors", "disconnect.js");
  const migration = read("supabase", "migrations", "20260807020000_unique_broker_provider_connections.sql");
  assert.match(storage, /on_conflict["']?,\s*["']user_id,provider["']/);
  assert.match(storage, /resolution=merge-duplicates,return=representation/);
  assert.match(storage, /export async function deleteBrokerConnectionsForProvider/);
  assert.match(disconnect, /deleteBrokerConnectionsForProvider\(\{\s*provider,\s*userId:\s*user\.id\s*\}\)/);
  assert.doesNotMatch(disconnect, /parseCookies|connectionId/);
  assert.match(migration, /partition by user_id, provider/i);
  assert.match(migration, /create unique index[\s\S]*\(user_id, provider\)/i);
});

test("provider disconnect removes owner-provider credentials even without a browser cookie", async () => {
  const priorFetch = global.fetch;
  const priorUrl = process.env.SUPABASE_URL;
  const priorKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const calls = [];
  process.env.SUPABASE_URL = "https://cova-auth.example";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fixture-service-role";
  global.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith("/auth/v1/user")) {
      return new Response(JSON.stringify({ id: "owner-1", email: "owner@example.com", app_metadata: {} }), { status: 200 });
    }
    if (String(url).includes("/rest/v1/broker_connections") && init.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    throw new Error(`unexpected disconnect call ${url}`);
  };
  try {
    const { default: handler } = await import(`../server/connectors/disconnect.js?provider-delete=${Date.now()}`);
    const response = responseHarness();
    await handler({ method: "POST", headers: { authorization: "Bearer owner-token" }, body: { provider: "projectx" } }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(calls.length, 2);
    const deletion = new URL(calls[1].url);
    assert.equal(calls[1].init.method, "DELETE");
    assert.equal(deletion.searchParams.get("user_id"), "eq.owner-1");
    assert.equal(deletion.searchParams.get("provider"), "eq.projectx");
    assert.equal(deletion.searchParams.has("id"), false);
  } finally {
    global.fetch = priorFetch;
    if (priorUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = priorUrl;
    if (priorKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = priorKey;
  }
});

test("scoped deletion never erases an unowned legacy base record", () => {
  const storageScope = read("src", "lib", "storageScope.ts");
  const body = storageScope.match(/export function removeScopedStorage\([^)]*\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";
  assert.match(body, /removeItem\(scopedStorageKey\(baseKey\)\)/);
  assert.doesNotMatch(body, /removeItem\(baseKey\)/);
});

test("auth dialog top-aligns when tall and centers only when it fits", () => {
  const authPanels = read("src", "components", "AuthPanels.tsx");
  assert.match(authPanels, /fixed inset-0[^"\n]*items-start[^"\n]*overflow-y-auto[^"\n]*overscroll-y-contain/);
  assert.match(authPanels, /auth-connection-panel auth-sheet relative my-auto/);
  assert.doesNotMatch(authPanels, /md:items-center/);
});

test("auth dialog locks background scroll and keeps modal isolation through its exit", () => {
  const authPanels = read("src", "components", "AuthPanels.tsx");
  assert.match(authPanels, /modalIsolationActive/);
  assert.match(authPanels, /onExitComplete=\{\(\) => setModalIsolationActive\(false\)\}/);
  assert.match(authPanels, /document\.body\.style\.position = "fixed"/);
  assert.match(authPanels, /document\.documentElement\.style\.overflow = "hidden"/);
  assert.match(authPanels, /window\.scrollTo\(scrollX, scrollY\)/);
  assert.match(authPanels, /overscroll-y-contain/);
  assert.match(authPanels, /matchMedia\("\(max-width: 767px\)"\)/);
  assert.match(authPanels, /data-auth-mobile-initial-focus/);
});
