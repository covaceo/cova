import {beforePublicRetirement} from './helpers/public-retirement-seams.mjs';
import {restoreApprovedPublicRefreshSource} from './helpers/approved-public-page-refresh.mjs';
import {restoreApprovedHeroCtaSource} from './helpers/approved-hero-cta.mjs';
import assert from "node:assert/strict";
import {restoreApprovedPricingSource} from "./helpers/approved-minimal-pricing.mjs";
import {restoreApprovedTestimonialSource} from './helpers/approved-testimonial-hero.mjs';
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = async (path) => {
  try {
    return await readFile(join(root, path), "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return "";
    throw error;
  }
};
// Git blobs use LF; Windows checkouts may use CRLF. Protect content, not checkout encoding.
const LF = String.fromCharCode(10), CRLF = String.fromCharCode(13, 10);
const digest = (source) => createHash("sha256").update(source.split(CRLF).join(LF)).digest("hex");
assert.equal(digest(["protected", "content", ""].join(CRLF)), digest(["protected", "content", ""].join(LF)), "Preservation hashes must be checkout-independent.");
assert.notEqual(digest(["protected", "content", ""].join(LF)), digest(["changed", "content", ""].join(LF)), "Line-ending normalization must still reject content edits.");

// Compare every reconstructed file to launch-seven, not to a moving candidate.
const beforeRetirement = {
  "src/components/PlanSections.tsx": "5e1672bd243959969584b28f6d355e2fdfce7587b100126967a495649a3e94ba",
  "src/components/MarketingPages.tsx": "f5204d408c7fb26d4b86ac048a91f15a0ad93a4b10081eec85ca1afb72d38631",
  "src/components/landing/MinimalPlanPricing.tsx": "0ff25bbf17c5b6ce14345322b784d49cebe4cfed59dcf3ef7b444d321f82d1ed",
  "src/components/FeaturesShowcasePage.tsx": "4530e0c32c908552da3a62054b579f002c38a82dc6a0b4c3f754b2db6baf4683",
  "src/components/ResourcesQuickStartPage.tsx": "f081e8420b892fd9643a9cc5768faf70c73909ab6dd525883376d01ecef4a9fe"
};
for (const [path, hash] of Object.entries(beforeRetirement)) {
  assert.equal(digest(beforePublicRetirement(path, await read(path))), hash, path);
}
for (const [path, anchor, mutation] of [
  ['src/components/PlanSections.tsx', '25 stored trades total', '250 stored trades total'],
  ['src/components/FeaturesShowcasePage.tsx', 'route: "dashboard"', 'route: "import"'],
]) {
  const source = await read(path);
  assert.equal(source.split(anchor).length, 2, 'One mutation target: ' + path);
  assert.throws(() => assert.equal(digest(beforePublicRetirement(path, source.replace(anchor, mutation))), beforeRetirement[path]));
}

const [packageJson, marketingPages, features, css, main, hero, story, plans, landingCss, browserAudit] = await Promise.all([
  read("package.json"),
  read("src/components/MarketingPages.tsx"),
  read("src/components/FeaturesShowcasePage.tsx"),
  read("src/styles/featuresShowcase.css"),
  read("src/main.tsx"),
  read("src/components/MarketingHero.tsx"),
  read("src/components/StoryStrip.tsx"),
  read("src/components/PlanSections.tsx"),
  read("src/styles/threeUiLanding.css"),
  Promise.all([read("scripts/features-showcase-browser-regression.mjs"),read("scripts/public-page-refresh-browser.mjs")]).then(parts=>parts.join(LF)),
]);

assert.match(packageJson, /"test":\s*"[^"]*test:features-showcase/, "The aggregate suite must include the Features showcase contract.");
assert.match(packageJson, /"test:features-showcase":\s*"node scripts\/features-showcase-regression\.mjs"/);
assert.match(packageJson, /"test":\s*"[^"]*test:features-showcase-browser/, "The aggregate suite must run rendered Features behavior.");
assert.match(packageJson, /"test:features-showcase-browser":\s*"npm run build && node scripts\/features-showcase-browser-regression\.mjs"/);

assert.equal(digest(restoreApprovedTestimonialSource(hero)), "83ad1f5e4ff78c5df233b32a0b9d21c07cf45c8504dd69503d8058d8686659d8", "The owner-approved orbital landing hero must remain content-stable (LF normalized).");
assert.equal(story, "", "The retired homepage Passport story must not be reintroduced.");
// Founder correction extracts the original footer for every tab and moves providers before the unchanged CTA.
assert.equal(digest(restoreApprovedPricingSource(beforePublicRetirement("src/components/PlanSections.tsx", plans)).toString()), "fd5fda299c03bc6e7b6786ec38448c471212c42d74eee72a879514b470a21500", "Pricing and footer source must remain content-stable (LF normalized).");
assert.equal(digest(restoreApprovedHeroCtaSource("src/styles/threeUiLanding.css",landingCss)), "632d8716b9790625823c223b2bc75c7203439c5b04dba5e2dac4372e190ddfc3", "The approved landing stylesheet must remain content-stable (LF normalized).");
const oldMarketing = restoreApprovedPublicRefreshSource("src/components/MarketingPages.tsx",beforePublicRetirement("src/components/MarketingPages.tsx",marketingPages));
const pricingSection = oldMarketing.slice(oldMarketing.indexOf("export function PricingPage"));
assert.equal(digest(pricingSection), "df97decaa65f05ab4690d8994f8daf9734b4df548ba9e23a0f4d0e9ad72679e0", "Pricing must remain content-stable (LF normalized) inside the final marketing release.");

assert.match(marketingPages, /export \{ FeaturesPage \} from "\.\/FeaturesShowcasePage";/, "MarketingPages must hand Features to its dedicated approved owner.");
assert.doesNotMatch(marketingPages, /featureGroups|FeatureActionCard|Everything a trader needs after the trade closes|Built for review/, "The retired generic Features card grid must leave source truth.");

assert.match(features, /export function FeaturesPage/);
assert.match(features, /One account\.[\s\S]*One review system\./);
assert.match(features, /Review your trades, check your limits, and see which sessions need a closer look\./);
assert.match(features, /useState<FeatureId>\("risk-review"\)/, "Risk Review must be the default selected system from the approved concept.");
assert.match(features, /role="tablist"/);
assert.match(features, /aria-orientation=\{compactTabs \? "horizontal" : "vertical"\}/, "ARIA orientation must follow the rendered desktop/mobile selector axis.");
assert.match(features, /role="tab"/);
assert.match(features, /aria-selected=\{isActive\}/);
assert.match(features, /aria-controls=\{`feature-panel-\$\{feature\.id\}`\}/);
assert.match(features, /role="tabpanel"/);
assert.match(features, /aria-live="polite"/);
assert.doesNotMatch(features, /(?:initial|exit)=\{\{\s*opacity:\s*0,/, "Feature transitions must not blank the central instrument between selections.");
assert.match(features, /ArrowDown|ArrowRight/);
assert.match(features, /ArrowUp|ArrowLeft/);
assert.match(features, /event\.key === "Home"/);
assert.match(features, /event\.key === "End"/);
assert.match(features, /useReducedMotion/);
assert.match(features, /const OA_LAYOUT_SPRING = \{ type: "spring", stiffness: 550, damping: 40 \} as const;/, "Dashboard transitions must use OA's shared LAYOUT spring.");
assert.match(features, /<FeaturesTabHighlight activeId=\{activeId\}/, "The selected system retains one rail-owned surface across selections.");
const pill = await read("src/components/FeaturesTabHighlight.tsx");
assert.match(pill, /className="features-system-tab-highlight"/, "The traveling selected surface needs a dedicated visual owner.");
assert.doesNotMatch(features, /layoutId="features-oa-active-surface"/, "Do not reintroduce per-tab shared-layout remounts.");
assert.doesNotMatch(features, /features-frame-corner/, "OA dashboard anatomy should replace the decorative corner brackets.");
assert.match(features, /data-features-showcase/);
assert.match(features, /data-feature-instrument=\{activeFeature\.id\}/);
assert.match(features, /data-journal-scroll/);
assert.match(features, /className="features-journal-table"[\s\S]*tabIndex=\{0\}/, "The wide mobile journal must expose a keyboard-reachable scroll owner.");

const expectedFeatures = [
  ["trade-journal", "Trade Journal", "import", "Upload trades"],
  ["risk-review", "Risk Review", "dashboard", "Review account"],
  ["limits", "Limits", "rules", "Set limits"],
  ["insights", "Insights", "coach", "See insights"],
];
for (const [id, label, route, action] of expectedFeatures) {
  assert.match(features, new RegExp(`id: "${id}"[\\s\\S]*label: "${label}"[\\s\\S]*route: "${route}"[\\s\\S]*action: "${action}"`), `Missing approved feature wiring for ${label}.`);
}
assert.equal((features.match(/id: "(?:trade-journal|risk-review|limits|insights)"/g) ?? []).length, 4, "Features must expose exactly four approved systems.");
assert.match(features, /SAMPLE REVIEW/);
assert.match(features, /IMPORTED HISTORY/);
assert.doesNotMatch(features, /Passport|exportable trading cards/i);
assert.match(features, /SAMPLE IMPORT/);
assert.match(features, /Cova reviews history only\. No orders\. No money movement\./);
assert.doesNotMatch(features, /liquid-glass|FeatureActionCard|LucideIcon|rounded-\[/, "The new feature explorer must not regress into generic glass/card primitives.");
assert.doesNotMatch(`${features}\n${css}`, /#18c887|#b9f5df|#f0bb91|emerald|copper/i, "Features must use Cobalt Market without legacy green or copper identity.");

assert.match(main, /import "\.\/styles\/featuresShowcase\.css";/);
assert.ok(main.indexOf('./styles/featuresShowcase.css') > main.indexOf('./styles/threeUiLanding.css'), "The scoped Features stylesheet must load after the settled landing styles.");
assert.match(css, /\.features-showcase-layout\s*\{[\s\S]*grid-template-columns:/);
assert.match(css, /--features-ink:\s*#e8eeff/);
assert.match(css, /--features-wash:\s*color-mix\(in srgb, var\(--features-ink\) 5%, transparent\)/, "OA dark neutrals must derive from Cova's polar ink.");
assert.match(css, /\.features-showcase-frame\s*\{[\s\S]*padding:\s*0\.25rem[\s\S]*border-radius:\s*18px[\s\S]*corner-shape:\s*squircle/, "The dashboard frame must use OA's restrained two-layer squircle anatomy.");
assert.match(css, /\.features-showcase-layout\s*\{[\s\S]*gap:\s*0\.25rem[\s\S]*border-radius:\s*14px/, "The page stage between OA plates must be the visible divider.");
const pillRule = css.match(/\.features-system-tab-highlight\s*\{([^}]+)\}/)?.[1];
assert.ok(pillRule, "The traveling pill must have its own style rule.");
for (const declaration of [/position:\s*absolute\s*;/, /top:\s*0\s*;/, /left:\s*0\s*;/, /border-radius:\s*999px\s*;/, /transition:\s*transform 260ms\s/]) {
  assert.match(pillRule, declaration, "The retained pill's geometry and motion must belong to its own selector.");
}
assert.match(css, /\.features-outcome-action\s*\{[\s\S]*border-radius:\s*999px/, "The primary dashboard action must use OA pill anatomy.");
assert.match(css, /\.features-outcome-action:active\s*\{[\s\S]*transform:\s*translateY\(1px\) scale\(0\.98\)/, "OA actions should physically press instead of lifting on hover.");
assert.doesNotMatch(css, /\.features-outcome-action:hover\s*\{[\s\S]{0,180}?transform:/, "OA hover must be color-only; geometry belongs to press state.");
assert.match(css, /\.features-showcase-page :where\(h1, h2, h3, strong, button\)\s*\{[\s\S]*font-weight:\s*500/, "OA's 500 weight ceiling must govern the dashboard surface.");
assert.match(css, /@media \(max-width: 1100px\)/);
assert.match(css, /@media \(min-width: 901px\) and \(max-height: 760px\)[\s\S]*\.features-showcase-layout[\s\S]*min-height:/, "Short laptops need a compact first-fold showcase instead of scrolling the headline under fixed chrome.");
assert.match(css, /@media \(max-width: 767px\)/);
assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
assert.match(css, /\.features-system-tab:focus-visible/);
assert.match(css, /\.features-system-tab\[aria-selected="true"\]/);
assert.match(css, /\.features-journal-table\s*\{[\s\S]*overflow-x:\s*auto/);
assert.match(css, /\.features-journal-row\s*\{[\s\S]*min-width:\s*34rem/);
assert.match(css, /\.features-instrument-footer\s*\{[\s\S]*color:\s*rgba\(232,\s*238,\s*255,\s*0\.64\)/, "Instrument caveats need AA contrast.");
assert.match(css, /\.features-outcome-panel small\s*\{[\s\S]*color:\s*rgba\(232,\s*238,\s*255,\s*0\.64\)/, "Selected-system trust copy needs AA contrast.");
assert.match(css, /\.features-showcase-trust\s*\{[\s\S]*color:\s*rgba\(232,\s*238,\s*255,\s*0\.64\)/, "No-orders/no-money-movement copy needs AA contrast.");
assert.doesNotMatch(css, /backdrop-filter|border-radius:\s*(?:2[4-9]|[3-9]\d)px/i, "The showcase must stay matte and sharp rather than glassy or over-rounded.");

assert.match(browserAudit, /data-journal-scroll[\s\S]*scrollWidth[\s\S]*clientWidth[\s\S]*scrollLeft/, "Rendered QA must prove the mobile journal really scrolls to its Review column.");
assert.match(browserAudit, /contrastRatio[\s\S]*4\.5/, "Rendered QA must retain AA contrast for relocated native truth and safety caveats.");
assert.match(browserAudit, /Data details[\s\S]*gross before fees/, "Rendered QA must open and verify the native accounting disclosure.");
assert.match(browserAudit, /keyboard.press\('Home'\)[\s\S]*keyboard.press\('End'\)/, "Rendered QA must verify the preserved roving keyboard behavior.");
assert.match(browserAudit, /import \{ preview as startPreview \} from "vite"/, "Rendered QA must own the Vite preview server in-process.");
assert.match(browserAudit, /previewServer\.httpServer\.address\(\)/);
assert.match(browserAudit, /await previewServer\.close\(\)/, "Rendered QA teardown must close the exact owned preview server.");
assert.doesNotMatch(browserAudit, /reservePort|waitForHttp|spawn[^;]*vite[\/]bin/, "Rendered QA must not release a reserved port, spawn its Vite server or borrow readiness from an unrelated listener.");
assert.match(browserAudit, /COVA_REFRESH_FEATURES_ONLY/, "The owned preview must invoke the current feature-behavior audit rather than the retired chart probes.");

console.log("features-showcase-regression: isolated interactive product showcase contract passed");
