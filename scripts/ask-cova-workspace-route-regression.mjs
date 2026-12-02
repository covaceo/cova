import assert from 'node:assert/strict';
import test from 'node:test';
import load from './helpers/load-ts.cjs';
const { sections, isProtectedSection, retiredPassportDestination } = load('src/lib/appRoutes.ts');
const { buildWorkspaceSearchIndex, searchWorkspace } = load('src/lib/workspaceSearch.ts');

test('Ask Cova replaces Passport as a protected destination', () => {
  assert.ok(sections.includes('ask-cova'));
  assert.ok(isProtectedSection('ask-cova'));
  assert.ok(!sections.includes('passport'));
});
test('only a granted member can discover Ask Cova in workspace search', () => {
  const snapshot = {owner:'member',trades:[],names:{},journals:[]};
  for (const grant of [undefined,false,true]) {
    const index = buildWorkspaceSearchIndex(snapshot, 'member', [], grant);
    assert.equal(searchWorkspace(index, 'Ask Cova').some(item => item.section === 'ask-cova'), grant === true);
    assert.equal(searchWorkspace(index, 'Passport').length, 0);
  }
});
test('discard historical self-contained public cards instead of opening private Ask Cova', () => {
  assert.equal(retiredPassportDestination('#passport=synthetic'), 'overview');
  assert.equal(retiredPassportDestination('#passport'), 'ask-cova');
  assert.equal(retiredPassportDestination('#passport=%invalid'), 'overview');
  assert.equal(retiredPassportDestination('#access_token=passport'), null);
});
