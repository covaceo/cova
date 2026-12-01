import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import load from './helpers/load-ts.cjs';

const { analyze, defaultRules } = load('src/lib/risk.ts');
const { OaDisciplineReview } = load('src/components/OaDisciplineReview.tsx');
const row = { id: 'manual-test', date: '2026-01-02', market: 'ES', side: 'Long', contracts: 1, entry: 100, exit: 102, pnl: 100, risk: 0, notes: '', setup: '', manual: { accountKey: 'local', currency: 'USD', pnlBasis: 'reported_net' } };
const render = analysis => renderToStaticMarkup(React.createElement(OaDisciplineReview, { analysis, go() {} }));

test('full-account score has six explorable topics, not six invented grades', () => {
  const analysis = analyze([row], []);
  const html = render(analysis);
  assert.ok(html.includes(`aria-label="Cova Score ${analysis.score} out of 100"`));
  assert.equal((html.match(/aria-pressed=/g) || []).length, 6);
  assert.ok(html.includes('All account history'));
  assert.ok(html.includes('Setups &amp; timing: Not graded'));
  assert.ok(!html.includes('Clear'));
});

test('unavailable account shows the exact reason and no fabricated numerical or directional grades', () => {
  const { manual, ...unknown } = row;
  const analysis = analyze([unknown], defaultRules);
  assert.equal(analysis.score, null);
  const html = render(analysis);
  assert.ok(html.includes('Cova Score unavailable'));
  assert.ok(html.includes('<small>Unavailable</small>'));
  assert.ok(html.includes(renderToStaticMarkup(analysis.performanceScore.reason)));
  assert.equal((html.match(/aria-label="[^"<>]+: Not graded"/g) || []).length, 6);
});

test('sizing reports the evaluated rule and never adds points to profitability', () => {
  const { covaScoreTopics } = load('src/lib/covaScorePresentation.ts');
  const trades = [{ ...row, contracts: 9 }];
  const assess = rules => { const results = analyze(trades, rules); return [results.score, covaScoreTopics(results)]; };
  const [before, topics] = assess([{ id:'limit', name:'Size', metric:'maxContracts', limit:3, severity:'warning', enabled:true }]);
  const [after, relaxed] = assess([{ id:'limit', name:'Size', metric:'maxContracts', limit:10, severity:'warning', enabled:true }]);
  assert.equal(before, after);
  assert.equal(topics[4].status, 'Needs review'); assert.match(topics[4].detail, /9 contracts/);
  assert.equal(relaxed[4].status, 'Within size limit'); assert.match(relaxed[4].detail, /10 contracts/);
  assert.equal(topics[2].status, 'Not graded'); assert.equal(topics[0].status, 'Positive');
});

test('sample history is distinguished from saved account history', () => {
  const { sampleTrades } = load('src/lib/risk.ts');
  assert.ok(render(analyze(sampleTrades, defaultRules)).includes('Sample history'));
});

test('presented recorded amounts retain each supported cent', () => {
  const { covaScoreTopics } = load('src/lib/covaScorePresentation.ts');
  const trades = [ { ...row, pnl: 75000000000000 }, { ...row, id:'cent', pnl:0.01 } ];
  assert.match(covaScoreTopics(analyze(trades, []))[0].detail, /\$75,000,000,000,000\.01/);
});
