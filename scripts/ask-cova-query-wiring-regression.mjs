// Narrow authority propagation guard; behavioral checks live in the browser suites.
import test from 'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';
test('standalone Ask route propagates complete saved-state authority, not only trade props',()=>{
 const app=readFileSync('src/App.tsx','utf8'),ui=readFileSync('src/components/AskCova.tsx','utf8');
 const mount=app.match(/<AskCova\s[^>]*\/>/g);assert.equal(mount?.length,1);
 for(const prop of ['authorityKey={workspaceSync.askCovaAuthorityKey}','captureAuthority={captureAskScope}','interactionCurrent={askScopeCurrent}'])assert.ok(mount[0].includes(prop),prop);
 assert.match(app,/const askScopeCurrent = \(\) => window\.location\.hash === '#ask-cova' && dashboardSelectionCurrent\(\) && reviewRange\.current\(\);/);
 assert.match(app,/if \(!askScopeCurrent\(\)\) return null;\s*const savedCurrent = await workspaceSync\.captureAskCovaAuthority\(\);\s*return savedCurrent && askScopeCurrent\(\) \? \(\) => askScopeCurrent\(\) && savedCurrent\(\) : null;/);
 assert.doesNotMatch(ui,/buildAskCovaCatalog|renderAskCovaAnswer|resolveAskCovaIntent/);
 assert.match(ui,/request = requestAskCovaQuery/);
});
