import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('approved search precedes the flat Accounts route while navigation remains functional',()=>{
 const source=read('src/components/WorkspaceShell.tsx');
 assert.ok(source.indexOf('<label className="workspace-sidebar-search"')<source.indexOf('<button className="astra-rail-account'),'Search must precede Accounts');
 assert.match(source,/workspace-sidebar-link-active/);assert.match(source,/go\("import"\)/);
});
test('active workspace does not mount retired Passport progress or share controls',()=>{
 const app=read('src/App.tsx'); assert.doesNotMatch(app,/<Passport(?:Progress|PlanSync|ShareComposer)?[\s/>]/);
});
test('broker branding identifies both available routes without hardcoded demo accounts',()=>{
 const source=read('src/components/ImportPanels.tsx');
 assert.match(source,/BrokerBrand/);assert.match(source,/data-platform="rithmic"/);assert.match(source,/data-platform="tradovate"/);assert.doesNotMatch(source,/Demo account 01/);
});
