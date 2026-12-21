import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

test('operational rows are readable on first paint, without nested fade/blur/stagger entrances', () => {
  const file = ts.createSourceFile('WorkspaceSections.tsx', readFileSync(new URL('../src/components/WorkspaceSections.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const rows = [];
  function visit(node) {
    if (ts.isJsxOpeningElement(node) && node.attributes.properties.some(a => ts.isJsxAttribute(a) && a.name.getText(file) === 'className' && /oa-limit-row|oa-insight-primary|oa-insight-locked/.test(a.initializer?.getText(file) || ''))) rows.push(node);
    ts.forEachChild(node, visit);
  }
  visit(file);
  assert.deepEqual(rows.map(row => row.attributes.getText(file).match(/oa-limit-row|oa-insight-empty|oa-insight-primary|oa-insight-locked/g)).flat().sort(),
    ['oa-insight-empty', 'oa-insight-locked', 'oa-insight-primary', 'oa-insight-primary', 'oa-limit-row'], 'Limits, empty, populated and locked Insights are all covered');
  assert.equal(rows.length, 4);
  for (const row of rows) {
    const attributes = row.attributes.properties.map(a => a.name?.getText(file));
    for (const entry of ['initial', 'whileInView', 'viewport', 'transition']) assert.ok(!attributes.includes(entry), `${row.attributes.getText(file)} must not replay a ${entry} entrance under the shared route motion`);
  }
});