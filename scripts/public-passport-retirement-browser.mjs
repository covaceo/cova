// Exercise the real signed-out app without a deployed site, external requests or dist writes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = await build({ root, envDir: false, logLevel: 'error', build: { write: false } });
const assets = new Map([output].flat().flatMap(bundle => bundle.output.map(file => [file.fileName, file.type === 'chunk' ? file.code : file.source])));
const origin = 'http://cova.test';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' };
const systemChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (existsSync(systemChrome) ? systemChrome : undefined) });
const retired = /passport|worth sharing|shareable trading card|proof of discipline|exportable trading cards|choose what to share|export tools/i;
const clean = (value, label) => assert.equal(value.match(retired)?.[0], undefined, `${label}: ${value.match(retired)?.[0]}`);
try {
  const context = await browser.newContext({ reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    const key = url.pathname.slice(1) || 'index.html';
    const publicDir = path.resolve(root, 'public');
    const disk = path.resolve(publicDir, key);
    const body = assets.get(key) ?? (disk.startsWith(publicDir + path.sep) && existsSync(disk) ? readFileSync(disk) : undefined);
    return body === undefined ? route.fulfill({ status: 404 }) : route.fulfill({ contentType: types[path.extname(key)], body: Buffer.from(body) });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  async function open(route, selector) {
    await page.goto(`${origin}/#${route}`);
    await page.locator(selector).first().waitFor({ state: 'visible' });
  }
  async function checkSurface(name) {
    clean(await page.locator('body').innerText(), name);
    const attrs = await page.locator('main [href], main [aria-label], main img').evaluateAll(nodes => nodes.map(n => ['href', 'aria-label', 'alt', 'src'].map(k => n.getAttribute(k) || '').join(' ')).join('\n'));
    clean(attrs, `${name} links, images and accessible names`);
    assert.equal(await page.locator('[data-passport-feature], [data-passport-tier], .proof-passport-card').count(), 0, `${name} teaser`);
  }
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 850 });
    await open('overview', '[data-feature="risk-desk"]');
    await checkSurface('home');
    await page.getByRole('button', { name: 'See how it works' }).click();
    await page.waitForFunction(() => {
      const box = document.querySelector('[data-feature="risk-desk"]').getBoundingClientRect();
      return box.top >= 0 && box.top < innerHeight / 2;
    });
    assert.ok(await page.locator('#plans').getByText('Unlimited trade imports', { exact: true }).isVisible());
    await page.locator('.cova-closing-primary').click();
    await page.getByText(/Create a free account to save imports/).waitFor();
    clean(await page.locator('body').innerText(), 'signup');
    await page.keyboard.press('Escape');
    await open('pricing', '[data-pricing-page]');
    for (const details of await page.locator('.minimal-plan-boundaries summary').all()) await details.click();
    await checkSurface('pricing');
    const offers = await page.locator('[data-pricing-page]').innerText();
    assert.doesNotMatch(offers, /ask cova/i);
    for (const kept of ['25 stored trades total', 'Unlimited trade imports', 'Full editable risk limits', 'No trade signals', '$29']) assert.ok(offers.includes(kept), kept);
    await open('resources', '.resources-oa-board');
    const paidLink = page.getByRole('link', { name: 'Visit NinjaTrader (paid link, opens in a new tab)' });
    assert.ok((await paidLink.getAttribute('rel')).split(' ').includes('sponsored'));
    assert.equal(await paidLink.getAttribute('href'), 'https://ninjatraderus.pxf.io/rEqk5d');
    assert.ok(await page.getByText('Paid link', { exact: true }).isVisible());
    const steps = page.locator('.resources-guide-toggle');
    assert.equal(await steps.count(), 4);
    for (const [i, step] of (await steps.all()).entries()) {
      if (await step.getAttribute('aria-expanded') === 'false') await step.click();
      await page.locator('.resources-guide-body').waitFor();
      await checkSurface('guide step');
      await page.locator('.resources-guide-action').click();
      await page.waitForURL(`**/#${['import', 'import', 'dashboard', 'rules'][i]}`);
      await page.getByText('Sign in to view account stats.').waitFor();
      await checkSurface('onboarding');
      await open('resources', '.resources-oa-board');
    }
    await open('features', '[role="tablist"]');
    const tabs = page.getByRole('tablist', { name: 'Cova product systems' }).getByRole('tab');
    assert.equal(await tabs.count(), 4);
    for (const [i, tab] of (await tabs.all()).entries()) {
      await tab.click();
      await checkSurface('feature tab');
      await page.locator('.features-outcome-panel[data-active="true"] button').click();
      await page.waitForURL(`**/#${['import', 'dashboard', 'rules', 'coach'][i]}`);
      await page.getByText('Sign in to view account stats.').waitFor();
      await open('features', '[role="tablist"]');
    }
    await open('community', '.community-social-links');
    await checkSurface('community');
    assert.equal(await page.locator('.community-social-links a').count(), 3);
    await page.getByRole('button', { name: 'Read Resources' }).click();
    await page.waitForURL('**/#resources');
  }
  clean(await page.locator('head meta').evaluateAll(nodes => nodes.map(n => n.content).join(' ')), 'metadata');
  const manifest = JSON.parse(readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
  clean(JSON.stringify(manifest), 'PWA');
  assert.deepEqual(errors, []);
  console.log('Public retirement verified: home, signup, pricing, four guide steps, sign-in gate, four feature tabs, community, metadata and manifest (desktop/phone).');
} finally { await browser.close(); }
