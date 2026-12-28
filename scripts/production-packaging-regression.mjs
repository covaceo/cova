import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve, relative, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..');
async function apiEntries(dir) {
  const result = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('_') || entry.name.startsWith('.')) continue;
    const path = resolve(dir, entry.name);
    if (entry.isDirectory()) result.push(...await apiEntries(path));
    else if (/\.(?:js|ts|mjs)$/.test(entry.name)) result.push(relative(root, path).split(sep).join('/'));
  }
  return result.sort();
}

test('the connected source checkout has exactly the twelve deployable API entrypoints', async () => {
  assert.deepEqual(await apiEntries(resolve(root, 'api')), [
    'api/account/delete.js', 'api/auth/consent.js', 'api/auth/logout.js',
    'api/billing.js', 'api/connectors/[action].js', 'api/passport.js',
    'api/rithmic/status.js', 'api/rithmic/sync.js', 'api/tradovate/callback.js',
    'api/tradovate/connect.js', 'api/tradovate/sync.js', 'api/workspace.js',
  ]);
});

test('deployment staging rejects a descendant directory before inspecting or copying source', async () => {
  const target = resolve(root, '.unsafe-deploy-stage-test');
  await assert.rejects(access(target), { code: 'ENOENT' });
  const result = spawnSync(process.execPath, ['scripts/prepare-test-deployment.mjs', target], { cwd: root, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Supply a new staging directory outside this checkout/);
  await assert.rejects(access(target), { code: 'ENOENT' });
});

test('Cova Pro advertises the monthly checkout amount and live builds use the verified product',async()=>{
  const { LIVE_PRO } = await import('../api/_lib/billing.js');
  const { readFile } = await import('node:fs/promises');
  const plans = await readFile(resolve(root, 'src/components/PlanSections.tsx'), 'utf8');
  const offer = plans.match(/id:\s*"pro",\s*name:\s*"Cova Pro",\s*price:\s*"\$(\d+)",\s*priceNote:\s*\["month",/);
  assert.ok(offer, 'Missing monthly Cova Pro offer');
  assert.equal(Number(offer[1]) * 100, LIVE_PRO.monthlyCents);
  assert.equal(LIVE_PRO.monthlyCents, 1000);
  if (process.env.VERCEL_ENV === 'production' && process.env.COVA_BILLING_MODE === 'live') {
    assert.ok([LIVE_PRO.original, LIVE_PRO.monthly].includes(process.env.STRIPE_PRO_PRICE_ID),
      'Check STRIPE_PRO_PRICE_ID before deploying the $10 offer.');
  }
});
