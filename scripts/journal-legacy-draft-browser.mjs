// From the repo root, with the shipped commit available locally. No server or real workspace.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {chromium} from 'playwright';
import {build} from 'vite';
import {workspaceBrowserOptions, workspaceEvidence} from './workspace-browser-support.mjs';

const shipped = 'f7a54d4af20800b8ea309aaf02da043f2f7b142f';
const gitFile = path => execFileSync('git', ['show', `${shipped}:${path}`], {maxBuffer: 4_000_000});
assert.ok(gitFile('package-lock.json').toString() === readFileSync('package-lock.json','utf8').replaceAll('\r\n','\n'), 'verify shared dependencies');
const entry = resolve('legacy-trade-fixture.jsx').replaceAll('\\','/');
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {DashboardTradeDialog} from './src/components/DashboardTradeDialog';
import {saveDashboardTradeNote} from './src/lib/dashboardTradeNotes';
import {setActiveStorageIdentity} from './src/lib/storageScope';
import {prepareAccountRemoval,commitAccountRemoval} from './src/lib/accountRemoval';
import '@fontsource/inter/latin-400.css';import '@fontsource/inter/latin-500.css';import '@fontsource/inter/latin-600.css';
import './src/index.css';import './src/styles/astraWorkspace.css';import './src/styles/astraDashboard.css';
import './src/styles/approvedDashboard.css';import './src/styles/approvedWorkspace.css';import './src/styles/deskJournal.css';
import './src/styles/mobileWorkspace.css';import './src/styles/dashboardRefinement.css';import './src/styles/riskDeskControls.css';
const root = createRoot(document.querySelector('main'));
window.row = {id:'csv-1700000000000-0',date:'2026-11-01',market:'ES',setup:'Opening range',side:'Long',contracts:1,entry:5000,exit:5001,risk:0,pnl:50,notes:''};
window.owner = 'synthetic-a';
const ledger = () => 'cova-react-risk-os-v2:' + owner;
window.rows = () => JSON.parse(localStorage.getItem(ledger())).trades;
window.seed = (trades=[row], member='synthetic-a') => {
  window.owner = member; setActiveStorageIdentity(owner);
  localStorage.setItem(ledger(), JSON.stringify({trades,rules:[],tradeAccount:'all'}));
};
window.remove = account => {
  const current = rows(); const p = prepareAccountRemoval(owner,account,current,[account]);
  return commitAccountRemoval(owner,p,current,[],'all').error;
};
const close = () => root.render(null);
window.mount = (trade=rows()[0], member=owner, editable=true) => {
  const principal = {identity:member,authGeneration:1,identityGeneration:1};
  function save(id,notes,account){
    const next = saveDashboardTradeNote(rows(),id,notes,principal,principal,account);
    if(!next) return false;
    seed(next,member); return true;
  }
  flushSync(()=>root.render(<DashboardTradeDialog draftOwner={member} trade={trade} onClose={close} onSave={editable?save:undefined}/>));
};`;

async function bundle(old) {
  const loaded = new Set();
  const result = await build({configFile:false, envDir:false, publicDir:false, logLevel:'error',
    define:{'process.env.NODE_ENV':'"production"'}, plugins:[{
      name:'pinned-risk-desk', enforce:'pre',
      resolveId(id){if(id.endsWith('legacy-trade-fixture.jsx'))return entry},
      load(id){
        if(id===entry) return fixture;
        const path=relative(process.cwd(),id).replaceAll('\\','/');
        if(old && path.startsWith('src/') && /\.(tsx?|css)$/.test(path)) {
          loaded.add(path); return gitFile(path).toString('utf8');
        }
      },
    }],build:{write:false,lib:{entry,name:'fixture',formats:['iife']}}});
  if(old) for(const path of ['src/components/DashboardTradeDialog.tsx','src/lib/journalDrafts.ts']) assert.ok(loaded.has(path),path);
  const output = (Array.isArray(result)?result[0]:result).output;
  const script = output.find(x=>x.type==='chunk').code, css = output.find(x=>x.fileName.endsWith('.css')).source;
  console.log(old?shipped:'working tree',createHash('sha256').update(script).digest('hex'));
  return {script,css};
}
const before = await bundle(true), after = await bundle(false);
const origin = 'https://risk-desk.invalid/';
const browser = await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,
  '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
const errors = [], requests = [];
const original = 'Waited for the retest.\nNo chase.';
const field = p => p.getByRole('textbox',{name:'Trade journal note',exact:true});
const reveal = p => p.getByRole('button',{name:'View unassigned draft',exact:true});
const preview = p => p.getByRole('textbox',{name:'Unassigned draft',exact:true});
const capture = async (p,name) => {
  if(process.env.COVA_WORKSPACE_EVIDENCE_DIR) await p.screenshot({path:join(workspaceEvidence('legacy-drafts'),name+'.png'),animations:'disabled'});
};
async function open(p, build) {
  await p.goto(origin); await p.addStyleTag({content:build.css}); await p.addScriptTag({content:build.script});
  assert.deepEqual(errors,[]);
}
async function start(phone=false) {
  const ctx = await browser.newContext({serviceWorkers:'block',hasTouch:phone,isMobile:phone,viewport:phone?{width:390,height:844}:{width:1440,height:900}});
  await ctx.route('**/*',r=>r.request().url()===origin?r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body class="oa-dashboard-app"><main class="dashboard-workspace astra-dashboard" data-dashboard-visual="reference"></main>'}):(requests.push(r.request().url()),r.abort()));
  ctx.on('page',p=>{p.setDefaultTimeout(4000);p.on('pageerror',e=>errors.push(e.message))});
  const p = await ctx.newPage(); await open(p,before);
  await p.evaluate(()=>{seed();mount()}); await field(p).fill(original);
  const key = await p.evaluate(()=> 'cova-journal-draft-v1:'+encodeURIComponent(JSON.stringify(['trade',owner,row.id]))+':'+owner);
  assert.deepEqual(await p.evaluate(k=>[sessionStorage[k],localStorage[k]],key),[JSON.stringify(original),JSON.stringify(original)]);
  return {ctx,p,key};
}
try {
  for(const phone of [false,true]) {
    const {ctx,p,key} = await start(phone);
    const target = phone ? await ctx.newPage() : p;
    await open(target,after); await target.evaluate(()=>mount());
    assert.equal(await field(target).inputValue(),'','no automatic assignment');
    await capture(target,phone?'phone':'desktop');
    assert.ok(await reveal(target).isVisible(),'unchanged trade: shipped unsaved note must have a visible recovery action');
    assert.equal(await preview(target).count(),0);
    if(phone) await reveal(target).tap(); else {await target.keyboard.press('Tab'); assert.ok(await reveal(target).evaluate(b=>b===document.activeElement));await target.keyboard.press('Enter')}
    assert.equal(await preview(target).inputValue(),original);
    assert.ok(await preview(target).evaluate(t=>t.readOnly));
    assert.equal(await field(target).inputValue(),'');
    assert.equal(await target.evaluate(()=>rows()[0].notes),'');
    await capture(target,phone?'phone-open':'desktop-open');
    assert.ok(await target.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth));
    // Select in the real read-only field, then transfer through keyboard input, not the OS clipboard.
    await preview(target).selectText();
    const text = await preview(target).evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd));
    assert.equal(text,original);await field(target).focus();await target.keyboard.insertText(text);
    await target.getByRole('button',{name:'Save note',exact:true}).click();
    await open(target,after);await target.evaluate(()=>mount());
    assert.equal(await field(target).inputValue(),original);
    assert.equal(await target.evaluate(()=>rows()[0].notes),original);
    assert.equal(await target.evaluate(k=>localStorage[k],key),JSON.stringify(original));
    console.log('PASS '+(phone?'new tab / phone':'same tab / desktop')+': shipped draft → explicit preview → manual transfer → Save note → reload');
    await ctx.close();
  }
  {
    const {ctx,p,key} = await start();
    const peer = await ctx.newPage(); await open(peer,before);
    await peer.evaluate(()=>mount()); await field(peer).fill('another private draft');
    await open(p,after); await p.evaluate(()=>{seed([{...row,notes:'newer saved text'}]);mount()});
    assert.equal(await field(p).inputValue(),'newer saved text');
    await field(p).fill('newer scoped draft');
    await open(p,after); await p.evaluate(()=>mount());
    const stores = () => p.evaluate(()=>[Object.entries(sessionStorage).sort(),Object.entries(localStorage).sort()]);
    const snapshot = await stores();
    await reveal(p).click();assert.equal(await preview(p).inputValue(),original);
    assert.equal(await field(p).inputValue(),'newer scoped draft');
    assert.equal(await p.evaluate(()=>rows()[0].notes),'newer saved text');
    await p.getByRole('button',{name:'Hide unassigned draft'}).click();
    assert.equal(await preview(p).count(),0);assert.deepEqual(await stores(),snapshot);
    assert.equal(await p.evaluate(k=>localStorage[k],key),JSON.stringify('another private draft'));
    await p.evaluate(()=>mount({...row,id:'neighbor'}));assert.equal(await reveal(p).count(),0);
    await p.evaluate(()=>{seed([row],'synthetic-b');mount()});assert.equal(await reveal(p).count(),0);
    await p.evaluate(()=>mount(row,'synthetic-a'));assert.equal(await reveal(p).count(),0,'inactive owner');
    await ctx.close();console.log('PASS private draft has priority; saved, scoped and sibling text unchanged; neighbor and owner isolation');
  }
  {
    const {ctx,p,key} = await start();
    await open(p,after);await p.evaluate(()=>mount());
    const peer = await ctx.newPage();await open(peer,after);
    await reveal(p).click();assert.equal(await preview(p).inputValue(),original);
    await peer.evaluate(()=>seed([row],'synthetic-b'));
    await preview(p).waitFor({state:'detached'});
    await peer.evaluate(()=>seed());
    await p.waitForFunction(()=>!!document.querySelector('button[aria-expanded]'));
    assert.equal(await preview(p).count(),0,'owner return requires a fresh reveal');
    await reveal(p).click();
    await peer.evaluate(()=>seed([row,{...row,source:{provider:'Tradovate',accountId:'9'}}]));
    await preview(p).waitFor({state:'detached'});assert.equal(await reveal(p).count(),0,'duplicate hidden by account filter');
    assert.equal(await peer.evaluate(()=>remove('Tradovate:9')),null);
    assert.equal(await p.evaluate(k=>localStorage[k],key),JSON.stringify(original),'ambiguous backup retained');
    await open(p,after);await p.evaluate(()=>mount());
    assert.equal(await reveal(p).count(),0,'surviving ID must not inherit removed sibling writing');
    await ctx.close();console.log('PASS live duplicate revokes preview; surviving sibling never inherits ambiguous writing');
  }
  for(const writer of [before,after]) {
    const {ctx,p,key}=await start();
    await open(p,after);await p.evaluate(()=>mount());
    const peer = await ctx.newPage();await open(peer,writer);
    // Suppress storage signals in the reader before remounting it. Then exercise the retained button.
    await p.addInitScript(()=>window.addEventListener('storage',e=>e.stopImmediatePropagation(),true));
    await open(p,after);await p.evaluate(()=>mount());assert.ok(await reveal(p).isVisible());
    assert.equal(await peer.evaluate(()=>remove('local')),null);await peer.evaluate(()=>seed());
    assert.equal(await p.evaluate(k=>sessionStorage[k],key),JSON.stringify(original));
    await reveal(p).click();assert.equal(await preview(p).count(),0,'no disclosure through stale control');
    await open(p,after);await p.evaluate(()=>mount());assert.equal(await reveal(p).count(),0);
    assert.equal(await field(p).inputValue(),'');
    await ctx.close();console.log('PASS '+(writer===before?'old':'new')+' removal + reimport: stale tab and remount fenced');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
} finally {await browser.close()}
