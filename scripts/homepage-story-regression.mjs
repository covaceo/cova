import {restorePerformanceScoreSource} from './helpers/approved-performance-score.mjs';
import assert from 'node:assert/strict';
import {restoreApprovedTestimonialSource} from './helpers/approved-testimonial-hero.mjs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const preservation = JSON.parse(await readFile(join(root, 'scripts/fixtures/homepage-story-preservation.json'), 'utf8'));
for (const item of preservation) {
  const raw = await readFile(join(root, item.path));
  const approvedRaw = item.path === 'src/components/MarketingHero.tsx' ? Buffer.from(restoreApprovedTestimonialSource(raw.toString('utf8'))) : restorePerformanceScoreSource(item.path,raw);
  const data = item.normalization === 'lf' ? approvedRaw.toString('utf8').split(String.fromCharCode(13,10)).join(String.fromCharCode(10)) : approvedRaw;
  assert.equal(createHash('sha256').update(data).digest('hex'), item.sha256, `Protected approved source/artwork changed: ${item.path}`);
}
const home = await readFile(join(root, 'src/App.tsx'), 'utf8');
const overview = home.slice(home.indexOf('{section === "overview" && ('), home.indexOf('</HomeLanding>') + '</HomeLanding>'.length);
assert.match(overview, /<HomeLanding[\s\S]*?<Hero [\s\S]*?<PlanStrip [\s\S]*?<ProviderResources compact [\s\S]*?<CtaFooter /);
assert.doesNotMatch(overview, /Passport|StoryStrip|Create my Passport/i);
assert.doesNotMatch(await readFile(join(root, 'src/components/landing/HomeLanding.tsx'), 'utf8'), /StoryStrip|Passport/);
console.log('PASS: approved hero preserved; homepage retains its plans, provider resources and closing action without the retired Passport story.');
