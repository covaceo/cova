import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (...parts) => readFileSync(join(root, ...parts), "utf8");
const legalPagePath = join(root, "src", "components", "LegalPages.tsx");

assert.ok(existsSync(legalPagePath), "Public legal pages should exist.");

const legalPages = read("src", "components", "LegalPages.tsx");
const routes = read("src", "lib", "appRoutes.ts");
const app = read("src", "App.tsx");
const footer = read("src", "components", "PlanSections.tsx");
const publicSite = read("src", "components", "publicSite", "PublicSite.tsx");
const shared = read("src", "components", "publicSite", "Shared.tsx");
assert.match(app, /<PublicSite section=\{section\}/);
assert.match(shared,/href=\{.\#\$\{to\}/);
assert.match(shared,/go\(to\)/);
assert.match(publicSite,/policies\.map.+<Link key=\{to\} to=\{to\}/);
assert.match(publicSite, /<InlineRiskDisclosures\s*\/>/);

for (const route of ["privacy", "terms", "security"]) {
  assert.match(routes, new RegExp(`"${route}"`), `${route} should be a public route.`);
  assert.ok(publicSite.includes('case "' + route + '":return <'), route + " renders in the public router");
  assert.ok(publicSite.includes('["'+route+'","'), route + " is a public footer link");
  if (route === "security") assert.ok(footer.includes('go("security")'), "Security remains reachable in the footer");
  else {
    assert.ok(footer.includes(`['${route}', '${route === 'terms' ? 'Terms' : 'Privacy'}']`), `${route} is a public footer link`);
    assert.ok(footer.includes('href={`#${route}`}') && footer.includes('go(route)'), "Legal links support native and in-app navigation");
  }
}

for (const heading of [
  "Privacy Policy",
  "Information we collect",
  "How we use information",
  "How we share information",
  "Data retention",
  "Your privacy rights",
  "Terms of Service",
  "Not financial advice",
  "Subscriptions and billing",
  "Warranty disclaimer",
  "Limitation of liability",
  "Security & Data Handling",
  "Broker connections",
  "Incident reporting",
]) {
  assert.match(legalPages, new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), `Legal pages should include: ${heading}`);
}

assert.match(legalPages, /support@covadesk\.com/g, "Legal pages should publish the verified support contact.");
assert.match(legalPages, /Rafael Lino, Founder and CEO of Cova/i, "Legal pages should identify the owner-confirmed operator.");
assert.doesNotMatch(legalPages, /Supabase production setup is pending/i, "Approved auth copy must not describe Supabase as pending.");
assert.match(legalPages, /Supabase Auth for email and password authentication/i, "Privacy copy should identify the active authentication provider and method.");
assert.match(legalPages, /records the Terms and Privacy Policy versions accepted with a server timestamp/i, "Privacy copy should disclose durable policy acceptance data.");
assert.match(legalPages, /Supabase email and password authentication protects member routes/i, "Security copy should describe the active member gate.");
assert.match(legalPages, /current server-recorded Terms and Privacy Policy acceptance/i, "Security copy should disclose the server-owned consent gate.");
assert.doesNotMatch(legalPages, /Provider access tokens are encrypted before database storage/i, "Security copy must not describe pending token storage as active production behavior.");
assert.match(legalPages, /18 years of age|at least 18/i, "Terms should require adult users.");
assert.match(legalPages, /do not sell|does not sell/i, "Privacy Policy should state Cova's sale position.");

const authPanels = read("src", "components", "AuthPanels.tsx");
const supabaseClient = read("src", "lib", "supabaseClient.ts");
const consentHandler = read("api", "auth", "consent.js");
const policySchema = read("supabase", "migrations", "20260807010000_auth_policy_acceptances.sql");
const indexHtml = read("index.html");
const mainTsx = read("src", "main.tsx");
const packageJson = read("package.json");

assert.match(authPanels, /policyAccepted/, "Signup should require an affirmative policy checkbox.");
assert.match(authPanels, /I agree to the Terms of Service and Privacy Policy/i, "Signup consent should name both controlling documents.");
assert.match(app, /termsVersion:\s*CURRENT_TERMS_VERSION/, "Authenticated confirmation should submit the current Terms version.");
assert.match(app, /privacyVersion:\s*CURRENT_PRIVACY_VERSION/, "Authenticated confirmation should submit the current Privacy version.");
assert.match(consentHandler, /requireAuthenticatedUser/, "Only an authenticated member action may record policy acceptance.");
assert.match(consentHandler, /recordPolicyAcceptance/, "Authenticated signup should write a durable server-owned acceptance row.");
assert.match(policySchema, /accepted_at timestamptz not null default now\(\)/i, "Policy acceptance time should be assigned by the database.");
assert.match(policySchema, /auth\.uid\(\) = user_id/i, "Members should only read their own policy acceptance rows.");
assert.match(supabaseClient, /shouldCreateUser:\s*false/, "Passwordless login fallback must not create an unconsented user.");
assert.doesNotMatch(supabaseClient, /terms_accepted_at|terms_version/, "User-editable Supabase metadata must not be acceptance evidence.");
assert.doesNotMatch(indexHtml, /fonts\.googleapis\.com|fonts\.gstatic\.com/, "Visitors should not contact Google merely to render typography.");
assert.doesNotMatch(indexHtml, /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i, "The production document should not ship inline executable scripts that its CSP blocks.");
assert.match(mainTsx, /@fontsource\//, "Cova should bundle the fonts used by the interface.");
assert.match(packageJson, /"test:legal"\s*:\s*"node scripts\/legal-trust-regression\.mjs"/, "The legal trust gate should be part of package scripts.");
assert.match(packageJson, /test:legal/, "The canonical test command should run the legal trust gate.");

const requiredSecurityFiles = [
  ["api", "_lib", "auth.js"],
  ["api", "_lib", "oauth-context.js"],
  ["server", "connectors", "disconnect.js"],
  ["api", "account", "delete.js"],
  ["src", "lib", "apiClient.ts"],
];
for (const parts of requiredSecurityFiles) {
  assert.ok(existsSync(join(root, ...parts)), `${parts.join("/")} should exist.`);
}

const sensitiveHandlers = [
  ["api", "tradovate", "connect.js"],
  ["api", "tradovate", "sync.js"],
  ["server", "connectors", "status.js"],
  ["server", "connectors", "disconnect.js"],
  ["api", "account", "delete.js"],
];
for (const parts of sensitiveHandlers) {
  assert.match(read(...parts), /require(?:AuthenticatedUser|PolicyAcceptedUser|DirectSyncUser)/, `${parts.join("/")} should require a signed-in Cova user.`);
}

const callback = read("api", "tradovate", "callback.js");
const contextCheckIndex = callback.indexOf("verifyOAuthContext");
const providerErrorIndex = callback.indexOf("authError");
assert.ok(contextCheckIndex >= 0 && providerErrorIndex >= 0 && contextCheckIndex < providerErrorIndex, "OAuth context and state should be validated before provider denial is processed.");
assert.match(callback, /userId/, "Tradovate callback should bind the connection to the initiating user.");

const supabaseServer = read("api", "_lib", "supabase.js");
assert.match(supabaseServer, /user_id/, "Server connector storage should persist an owner ID.");
assert.match(supabaseServer, /deleteBrokerConnection/, "Server storage should support connector deletion.");
assert.match(supabaseServer, /deleteAuthUser/, "Server storage should support account deletion.");

const schema = read("supabase", "tradovate_connector.sql");
assert.match(schema, /user_id uuid not null/i, "Connector rows should require an owner.");
assert.match(schema, /auth\.uid\(\)/i, "Database RLS should enforce owner access.");
assert.doesNotMatch(schema, /projectx/i, "The retired TopstepX direct connector must not remain in the connector schema bootstrap.");

const apiClient = read("src", "lib", "apiClient.ts");
const importDesk = read("src", "components", "ImportDesk.tsx");
const importPanels = read("src", "components", "ImportPanels.tsx");
const workspaceShell = read("src", "components", "WorkspaceShell.tsx");
assert.match(apiClient, /Authorization/, "Connector requests should send the Supabase bearer token.");
assert.match(importDesk, /authorizedFetch/, "Trade History should use authenticated API requests.");
assert.match(importPanels, /disconnectBroker/, "Connected users should have an in-product disconnect control.");
assert.match(workspaceShell, /deleteAccount/, "Signed-in users should have an in-product account deletion control.");

const marketingHero = read("src", "components", "publicSite", "reviews.ts");
assert.match(read("src","components","publicSite","Home.tsx"),/reviews\.map/);
const dashboardBriefs = read("src", "components", "DashboardBriefs.tsx");
const workspaceSections = read("src", "components", "WorkspaceSections.tsx");
const authEnvironment = read("src", "lib", "authEnvironment.ts");
const storageScope = read("src", "lib", "storageScope.ts");
const disconnect = read("server", "connectors", "disconnect.js");
const vercelConfig = read("vercel.json");
const securityTxt = read("public", ".well-known", "security.txt");

assert.match(marketingHero, /Marcus R\.[\s\S]*Daniel C\.[\s\S]*Jasmine B\./, "Permissioned customer testimonials should remain present.");
// The approved cleanup removes repetitive panel disclaimers, not the legal boundary.
const riskDisclosures = read("src", "components", "RiskDisclosureFooter.tsx");
assert.match(workspaceShell, /<SiteFooter go=\{go\} \/>/, "Member routes retain the full legal footer.");
assert.match(footer, /<InlineRiskDisclosures \/>/, "The site footer must render the expanded risk notices.");
assert.match(riskDisclosures, /FUTURES_RISK_DISCLOSURE/);
assert.match(riskDisclosures, /HYPOTHETICAL_PERFORMANCE_DISCLOSURE/);
assert.match(riskDisclosures, /does not execute trades or provide trading signals/);
assert.match(legalPages, /Not financial advice/);
assert.match(dashboardBriefs, /scoreFactors|ScoreFactor/, "The score still exposes its actual factors and limitations.");
assert.doesNotMatch(workspaceSections, /setVisibility|setExpiry|No expiry|24 hours/, "A local Passport PNG must not expose fake privacy or expiry controls.");
assert.doesNotMatch(workspaceSections, /PassportShareComposer|go\("passport"\)|export function Passport\(/, "Retired workspace export must not be offered.");
assert.match(legalPages, /Cova does not host, revoke, or expire downloaded images and cannot control copies after you disclose them/i, "Retirement must not imply Cova can revoke previously downloaded images.");
assert.match(legalPages, /retained for the periods needed[\s\S]*?complete a verified deletion request/i);
assert.doesNotMatch(legalPages, /use Risk Passport features|operate Passport features|creating Risk Passport images/i, "Privacy scope and the service description must not offer the retired feature.");
assert.match(app, /captureOwnedStorageKey\(STORAGE_KEY, owner, \(\) =>/, "Member journal state should use an identity-scoped key.");
assert.match(app, /setActiveStorageIdentity/, "Verified sign-in should select the member storage namespace.");
assert.match(storageScope, /ACTIVE_STORAGE_IDENTITY_KEY/, "The storage namespace helper should exist.");
assert.doesNotMatch(authEnvironment, /hostname\.endsWith\("\.vercel\.app"\)/, "Vercel preview URLs must not automatically unlock Pro demo mode.");
assert.doesNotMatch(supabaseClient, /user_metadata\?\.plan/, "User-editable profile metadata must not grant Pro access.");
assert.equal(existsSync(join(root, "api", "projectx")), false, "The retired TopstepX connector endpoints must not ship.");
assert.doesNotMatch(`${importDesk}\n${importPanels}`, /ProjectX|projectx|Paste API key/, "Trade History must not collect TopstepX credentials or call a retired connector.");
assert.match(disconnect, /provider === "all"/, "Sign-out should be able to delete every connector record for the member.");
assert.match(vercelConfig, /Content-Security-Policy/, "Production should send a Content Security Policy.");
assert.match(vercelConfig, /Strict-Transport-Security/, "Production should send HSTS.");
assert.match(securityTxt, /support@covadesk\.com/, "security.txt should publish the security contact.");

console.log("legal-trust-regression: legal routes, consent, truthful claims, scoped storage, connector ownership, and deletion passed");
