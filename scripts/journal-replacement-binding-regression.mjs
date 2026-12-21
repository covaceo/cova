// Run from the repo root. Real replacement callback, Web Locks, IndexedDB and Journal;
// the session and workspace phase are synthetic. No server, profile or remote requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test, { after } from 'node:test';
import { chromium } from 'playwright';
import { build } from 'vite';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';

const app = readFileSync('src/App.tsx', 'utf8').replaceAll('\r\n', '\n');
function extract(start, end) {
  const from = app.indexOf(start), to = app.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return app.slice(from, to);
}
const entry = resolve('src/journal-replacement-fixture.tsx').replaceAll('\\', '/');
const fixture = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { JournalPage } from './components/JournalPage';
import { MiniJournal } from './components/MiniJournal';
import { readJournalDraft, saveJournalDraft } from './lib/journalDrafts';
import { collectWorkspaceLocal } from './lib/workspaceLocal';
import { defaultRules } from './lib/risk';
import { toImportPrincipalIdentity } from './lib/importGuard';
import { setActiveStorageIdentity, getActiveStorageIdentity } from './lib/storageScope';
${app.match(/^import .*from ["']\.\/lib\/(dailyJournal|removalLifecycle|accountRemoval|recapVerification|workspaceAux)["'];/gm).join('\n')}
${extract('async function withCleanupLock', 'const STORAGE_KEY')}
${extract('const hasPending=', '  useEffect(')}
${extract('async function replaceHistory(', '  type CsvReceipt')}
${app.slice(app.indexOf('function loadState(session:'))}
const owner = '11111111-1111-4111-8111-111111111111', key = 'cova-react-risk-os-v2:' + owner;
const dashboardPrincipal = {identity:owner}, tradesRef = {current:[]};
const workspaceSync = {owner, enabled:true, phase:localStorage.getItem('cova-workspace-aux-v1:'+owner)?'saved':'local', canEditNow:()=>true};
const cleanupAccess = () => ({key, login:'fixture', current:()=>getActiveStorageIdentity()===owner});
const announce = () => {}, setCleanupWarning = () => {}, setStatus = message => window.statusMessage = message;
const day = '2026-10-01', read = (date=day, account='all') => readDailyJournalEntry(owner,account,date);
const rows = () => JSON.parse(localStorage.getItem(key)).trades;
const root = createRoot(document.querySelector('main'));
const tradeAccount = 'all', reviewFor = () => null, ledgerKeyNow = () => key;
const dashboardSelectionCurrent = () => true, getCurrentImportPrincipal = () => dashboardPrincipal;
const isImportPrincipalCurrent = (a,b) => a === b;
${extract('const journalActions = {', '  function createManualAccount(')}
const scope = JSON.stringify(['daily',journalActions.draftKey,day]);
window.draft = () => readJournalDraft(scope);
window.legacy = value => saveJournalDraft(scope,value);
function show(editor = 'journal') {
  const trades = tradesRef.current = rows();
  flushSync(()=>root.render(editor === 'journal'
    ? <JournalPage initialDay={day} trades={trades} actions={journalActions}/>
    : <MiniJournal initialDate={day} trades={trades} actions={journalActions} onOpenTrade={()=>{}} seamless/>));
  return document.querySelector('[data-journal-id][aria-pressed=true]')?.dataset.journalId ?? null;
}
function seed(before, saved=false) {
  localStorage.clear(); setActiveStorageIdentity(owner);
  workspaceSync.phase = saved ? 'saved' : 'local';
  if (saved) localStorage.setItem('cova-workspace-aux-v1:'+owner, JSON.stringify({version:1,names:{local:'Keep'},cash:{},notes:{}}));
  else localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
  localStorage.setItem(key,JSON.stringify({trades:before,rules:[],tradeAccount:'all'}));
  tradesRef.current = before;
}
async function replace(next) {
  window.statusMessage = null;
  let published;
  const ok = await replaceHistory(key,next,[],'all',()=>{tradesRef.current=next; published=read()});
  return {ok,published,status:window.statusMessage};
}
async function recover() {
  const authSession={userId:owner}, grant=cleanupAccess(), active=true, o=owner;
  const deviceCleanupMode=()=>true, setTrades=()=>{}, setRules=()=>{}, setTradeAccount=()=>{};
  tradesRef.current=loadState(authSession,key).trades;
  await withCleanupLock(owner, async()=>{
    ${extract('const pending=pendingCleanup(o);if(!pending || !active)', '  }).catch(err=>')}
  });
  return tradesRef.current;
}
async function interruptRemoval(){
  const preview=prepareAccountRemoval(owner,'Tradovate:71',rows(),['Tradovate:71']);
  await stageAccount(preview,'fixture',key,()=>true);
  const undo='cova-account-removal-recovery-v1:'+owner, {removeItem,setItem}=Storage.prototype;
  let interrupted=false;
  Storage.prototype.removeItem=function(k){
    if(k===undo){interrupted=true;throw Error('commit interrupted')}
    return removeItem.call(this,k);
  };
  Storage.prototype.setItem=function(k,v){
    if(interrupted && k===key)throw Error('rollback interrupted');
    return setItem.call(this,k,v);
  };
  try {return !!commitAccountRemoval(owner,preview,rows(),[],'all').error && interrupted}
  finally {Object.assign(Storage.prototype,{setItem,removeItem})}
}
Object.assign(window,{owner,key,day,read,rows,show,seed,replace,recover,interruptRemoval,saveDailyJournal,collectWorkspaceLocal});`;
const bundle = await build({configFile:false, envDir:false, envPrefix:'JOURNAL_FIXTURE_', publicDir:false, logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'journal-replacement', resolveId:id=>id.endsWith('journal-replacement-fixture.tsx') ? entry : null,
    load:id=>id===entry ? fixture : null}],
  build:{write:false,lib:{entry,name:'replacement',formats:['iife']}}});
const script = (Array.isArray(bundle) ? bundle[0] : bundle).output.find(x=>x.type==='chunk' && x.isEntry).code;
const browser = await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,
  '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
after(()=>browser.close());
async function open(t, peer) {
  const context = peer?.context() ?? await browser.newContext({serviceWorkers:'block'});
  const page = await context.newPage(), errors = [], origin = 'https://journal.invalid/';
  if (!peer) t.after(()=>context.close());
  t.after(()=>assert.deepEqual(errors,[]));
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.request().url()===origin ? r.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'}) : (errors.push(r.request().url()),r.abort()));
  await page.goto(origin); await page.addScriptTag({content:script});
  return page;
}
const trade = (accountId, id='tradovate-same') => ({id,date:'2026-10-01',market:'ES',side:'Long',contracts:1,entry:100,exit:101,pnl:50,risk:0,setup:'',notes:'',source:{provider:'Tradovate',accountId}});
const a = trade('71'), b = trade('72'), note = '  Waited for the retest.\nNo chase.  ';
for (const saved of [false,true]) test(`${saved ? 'saved cache' : 'device'}: reused ID cannot select another account’s trade`, async t=>{
  const p = await open(t);
  assert.deepEqual(await p.evaluate(({a,note,saved})=>{
    seed([a],saved);
    return [saveDailyJournal(owner,'all',day,note,a.id),show()];
  },{a,note,saved}),[true,a.id]);
  const result = await p.evaluate(b=>replace([b]),b);
  assert.equal(result.ok,true,result.status);
  await p.reload(); await p.addScriptTag({content:script});
  assert.deepEqual(await p.evaluate(()=>[rows(),show(),read()]),[[b],null,{note,tradeId:null}]);
  assert.deepEqual(result.published,{note,tradeId:null},'detach before publishing the replacement');
});

for (const saved of [false,true]) test(`${saved ? 'saved cache' : 'device'}: only stale links change; reimport does not restore them`, async t=>{
  const p = await open(t), kept = trade('72','tradovate-keep');
  const result = await p.evaluate(async ({a,b,kept,note,saved})=>{
    seed([a,kept],saved);
    const old = '2026-09-28', legacy = 'cova-daily-journal-v1:all:'+owner, aux='cova-workspace-aux-v1:'+owner;
    const other = '22222222-2222-4222-8222-222222222222';
    const target = saved ? aux : legacy;
    const sibling = 'Tradovate:72';
    saveDailyJournal(owner,'all',day,note,a.id);
    saveDailyJournal(owner,'all',old,'Cross-day',kept.id);
    saveDailyJournal(owner,'all','2026-09-29','Writing only',null);
    saveDailyJournal(owner,sibling,day,'Scoped',kept.id);
    if(saved) localStorage.setItem(legacy,'migration original');
    else localStorage.setItem(legacy,JSON.stringify({...JSON.parse(localStorage.getItem(legacy)),'2026-09-25':'Legacy writing'}));
    const before = localStorage.getItem(target), unrelated = target.replace(owner,other);
    localStorage.setItem(unrelated,before);
    const corrected = {...kept,market:'MNQ'};
    const unchanged = await replace([corrected,a]);
    const untouched = before === localStorage.getItem(target);
    const removed = await replace([corrected]);
    const expected = JSON.parse(before);
    (saved ? expected.notes.all : expected)[day].tradeId=null;
    const exact = localStorage.getItem(target)===JSON.stringify(expected);
    const reimport = await replace([corrected,b]);
    const snapshot = await collectWorkspaceLocal(owner,rows(),[]);
    const dayNote = snapshot.records.find(r=>r.kind==='daily_note' && r.accountId==='all' && r.payload.date===day);
    const selected = show();
    const relink = saveDailyJournal(owner,'all',day,note,b.id);
    return [unchanged.ok,untouched,removed.ok,exact,reimport.ok,dayNote.payload,selected,read(old),read(day,sibling),
      localStorage.getItem(unrelated)===before,!saved || localStorage.getItem(legacy)==='migration original',relink,show()];
  },{a,b,kept,note,saved});
  assert.deepEqual(result,[true,true,true,true,true,{date:a.date,note,tradeId:null},null,{note:'Cross-day',tradeId:kept.id},
    {note:'Scoped',tradeId:kept.id},true,true,true,b.id]);
});

function controls(p, editor) {
  const journal = editor === 'journal', select = p.getByLabel('Trade for this entry');
  return {
    text: p.getByLabel(journal ? 'Your entry' : 'Journal note'),
    save: p.getByRole('button',{name:journal ? 'Save entry' : 'Save note',exact:true}),
    attached: async () => journal ? (await select.inputValue()) === a.id
      : (await p.locator('[data-journal-linked-trade]:enabled').count()) === 1,
    async pick() {
      if (journal) await select.selectOption(a.id);
      else {
        await p.locator('.journal-attach-button').click();
        await p.locator(`[data-journal-trade-option="${a.id}"]`).click();
      }
      assert.equal(await this.attached(),true,'explicit selection');
    },
  };
}
const empty = {note:'',tradeId:null};
const prior = {...a,date:'2026-09-29'}, today = trade('72','tradovate-today');
const otherDay = {...trade('71','tradovate-other'),date:'2026-09-28'};
async function openDeskDraft(p, pick) {
  await p.evaluate(rows=>{seed(rows);show('desk')},[pick,today,otherDay]);
  const desk = controls(p,'desk');
  await desk.text.fill(note);
  await desk.pick();
  assert.deepEqual(await p.evaluate(()=>[read(),draft().tradeAccount]),[empty,'Tradovate:71']);
  assert.equal(await p.evaluate(()=>show()),null);
  assert.equal(await controls(p,'journal').text.inputValue(),note);
  return p.getByLabel('Trade for this entry');
}
const optionIds = select => select.locator('option:enabled').evaluateAll(opts=>opts.map(o=>o.value).sort());
const sessionIds = p => p.locator('[data-journal-id]').evaluateAll(rows=>rows.map(r=>r.dataset.journalId));

test('journal: cross-day Risk Desk draft stays in the picker only until saved', async t=>{
  const p = await open(t), select = await openDeskDraft(p,prior);
  assert.equal(await select.inputValue(),prior.id,'restore the qualified unsaved attachment');
  assert.match(await select.locator('option:checked').innerText(),/Sep 29, 2026/);
  assert.deepEqual(await optionIds(select),['',prior.id,today.id]);
  assert.deepEqual(await sessionIds(p),[today.id]);
  await controls(p,'journal').save.click();
  assert.deepEqual(await p.evaluate(()=>[read(),draft(),show()]),[{note,tradeId:prior.id},null,prior.id]);
  assert.deepEqual(await sessionIds(p),[prior.id,today.id]);
  await p.getByRole('button',{name:'Edit entry'}).click();
  assert.deepEqual(await optionIds(select),['',prior.id,today.id]);
});

test('journal: cross-day draft cannot follow a replacement with the same ID', async t=>{
  const p = await open(t), select = await openDeskDraft(p,prior);
  assert.equal(await select.inputValue(),prior.id);
  const result = await p.evaluate(rows=>replace(rows),[{...b,date:prior.date},today,otherDay]);
  assert.equal(result.ok,true,result.status);
  assert.equal(await p.evaluate(()=>show()),null);
  assert.deepEqual(await optionIds(select),['',today.id]);
  await controls(p,'journal').save.click();
  assert.deepEqual(await p.evaluate(()=>[read(),draft().note,draft().tradeAccount]),[empty,note,'Tradovate:71']);
});

test('journal: cross-day legacy All draft cannot infer ownership from a unique ID', async t=>{
  const p = await open(t);
  await p.evaluate(({prior,today,note})=>{seed([prior,today]);legacy({note,tradeId:prior.id});show()},{prior,today,note});
  const ui = controls(p,'journal');
  assert.equal(await ui.text.inputValue(),note);
  assert.deepEqual(await optionIds(p.getByLabel('Trade for this entry')),['',today.id]);
  await ui.save.click();
  assert.deepEqual(await p.evaluate(()=>read()),empty);
});

for (const pick of [a,prior]) test(`journal: no duplicate or leftover draft choices for ${pick.date}`, async t=>{
  const p = await open(t), select = await openDeskDraft(p,pick);
  assert.deepEqual(await optionIds(select),['',pick.id,today.id]);
  const before = await sessionIds(p);
  await select.selectOption('');
  assert.deepEqual(await optionIds(select),pick === a ? ['',a.id,today.id] : ['',today.id]);
  assert.deepEqual(await sessionIds(p),before);
});

for (const editor of ['journal','desk']) {
  test(`${editor}: an unsaved All pick must not follow the same ID to another account`, async t=>{
    const p = await open(t), ui = controls(p,editor);
    await p.evaluate(({a,editor})=>{seed([a]);show(editor)},{a,editor});
    await ui.text.fill(note);
    await ui.pick();
    assert.deepEqual(await p.evaluate(()=>[read(),draft().tradeId]),[empty,a.id]);
    const r = await p.evaluate(b=>replace([b]),b);
    assert.equal(r.ok,true,r.status);
    await p.evaluate(editor=>show(editor),editor);
    const linked = await ui.attached();
    await ui.save.click();
    assert.deepEqual([linked,await p.evaluate(()=>read())],[false,empty],'must neither display nor save B');
    assert.equal(await ui.text.inputValue(),note);
    await ui.text.fill(note+' continued');
    await p.reload(); await p.addScriptTag({content:script});
    const other = editor === 'journal' ? 'desk' : 'journal', restored = controls(p,other);
    await p.evaluate(other=>show(other),other);
    assert.equal(await restored.text.inputValue(),note+' continued');
    assert.equal(await restored.attached(),false,'typing and switching editors cannot authorize B');
    await restored.pick();
    await restored.save.click();
    assert.deepEqual(await p.evaluate(()=>[read(),draft()]),[{note:note+' continued',tradeId:b.id},null]);
  });

  for (const sibling of [false,true]) test(`${editor}: Save before a rerender after replacement in ${sibling?'another':'this'} tab`, async t=>{
    const p = await open(t), ui = controls(p,editor);
    await p.evaluate(({a,editor})=>{seed([a],true);show(editor)},{a,editor});
    await ui.pick();
    await ui.text.fill(note);
    const writer = sibling ? await open(t,p) : p;
    if (sibling) await writer.evaluate(()=>show());
    const result = await writer.evaluate(b=>replace([b]),b);
    assert.equal(result.ok,true,result.status);
    assert.deepEqual(await p.evaluate(()=>rows()),[b]);
    await ui.save.click();
    assert.deepEqual(await p.evaluate(()=>[read(),draft()?.note]),[empty,note]);
  });

  test(`${editor}: legacy All picks without an account require an explicit choice`, async t=>{
    const p = await open(t), ui = controls(p,editor);
    await p.evaluate(({b,note,editor})=>{
      seed([b]);
      legacy(editor === 'desk' ? {note,tradeId:b.id} : {note,tradeId:b.id,base:'',baseLink:null});
      show(editor);
    },{b,note,editor});
    assert.equal(await ui.text.inputValue(),note);
    assert.equal(await ui.attached(),false);
    await ui.save.click();
    assert.deepEqual(await p.evaluate(()=>read()),empty);
    await ui.pick();
    await ui.save.click();
    assert.deepEqual(await p.evaluate(()=>read()),{note,tradeId:b.id});
  });

  test(`${editor}: a same-account draft survives correction and recovery in the other editor`, async t=>{
    const p = await open(t), ui = controls(p,editor);
    await p.evaluate(({a,editor})=>{seed([a],true);show(editor)},{a,editor});
    await ui.pick();
    await ui.text.fill(note);
    assert.equal((await p.evaluate(a=>replace([{...a,market:'MNQ'}]),a)).ok,true);
    const peer = await open(t,p), other = editor === 'journal' ? 'desk' : 'journal', restored = controls(peer,other);
    await peer.evaluate(other=>show(other),other);
    assert.equal(await restored.attached(),true);
    await restored.save.click();
    assert.deepEqual(await peer.evaluate(()=>[read(),draft()]),[{note,tradeId:a.id},null]);
  });
}

test('an orphan or duplicate on either side cannot acquire a unique All link',async t=>{
  const p = await open(t);
  for (const [before,next] of [[[a,b],[b]], [[a,a],[a]], [[a],[a,b]], [[a],[a,a]], [[],[b]]]) {
    const result = await p.evaluate(async({before,next,note,id})=>{
      seed(before); saveDailyJournal(owner,'all',day,note,id);
      const receipt = await replace(next);
      return [receipt.ok,read()];
    },{before,next,note,id:a.id});
    assert.deepEqual(result,[true,{note,tradeId:null}],JSON.stringify([before,next]));
  }
});

test('failed verification, write denial, lock contention or revoked authority never publish a partial replacement', async t=>{
  const p = await open(t);
  for (const fault of ['journal','dropped','ledger','undo','release','locked','revoked','unreadable','blocked-ledger','blocked-journal']) {
    const result = await p.evaluate(async ({a,b,note,fault})=>{
      seed([a]); saveDailyJournal(owner,'all',day,note,a.id);
      const journal='cova-daily-journal-v1:all:'+owner, undo='cova-account-removal-recovery-v1:'+owner;
      if(fault==='revoked') localStorage.removeItem('cova-active-storage-identity-v1');
      if(fault==='unreadable') localStorage.setItem(journal,'{');
      const snapshot = ()=>Object.entries(localStorage).sort();
      const before=snapshot(), {setItem,removeItem}=Storage.prototype;
      let hit=false;
      Storage.prototype.setItem=function(k,v){
        if(!hit && fault==='dropped' && k===journal){hit=true;return}
        if((fault==='blocked-ledger' && k===key) || (fault==='blocked-journal' && k===journal) ||
          (!hit && ((fault==='journal' && k===journal) || (fault==='undo' && k===undo))) ||
          (fault==='ledger' && k===key && JSON.parse(v).trades[0].source.accountId==='72')) {
          hit=true;throw Error('write denied');
        }
        return setItem.call(this,k,v);
      };
      Storage.prototype.removeItem=function(k){
        if(!hit && fault==='release' && k===undo){hit=true;throw Error('release denied')}
        return removeItem.call(this,k);
      };
      try {
        const r = fault==='locked' ? await navigator.locks.request('cova-workspace:'+owner,()=>replace([b])) : await replace([b]);
        return [r.ok,r.published===undefined,hit || ['locked','revoked','unreadable'].includes(fault),JSON.stringify(before)===JSON.stringify(snapshot())];
      } finally {Object.assign(Storage.prototype,{setItem,removeItem})}
    },{a,b,note,fault});
    assert.deepEqual(result,[false,true,true,true],fault);
  }
});

test('interrupted device removal rehydrates the original ledger before another edit',async t=>{
  const p=await open(t), sibling=trade('72','kept');
  const before=await p.evaluate(async({a,sibling,note})=>{
    seed([a,sibling]);saveDailyJournal(owner,'all',day,note,a.id);
    return [await interruptRemoval(),rows()];
  },{a,sibling,note});
  assert.deepEqual(before,[true,[sibling]]);
  await p.reload();await p.addScriptTag({content:script});
  const recovered=await p.evaluate(async()=>{
    const mounted=await recover(), stored=rows();
    const receipt=await replace(mounted.map(t=>({...t,notes:'edited'})));
    return [stored,mounted,receipt.ok,rows().map(t=>t.id),read()];
  });
  assert.deepEqual(recovered,[[a,sibling],[a,sibling],true,[a.id,sibling.id],{note,tradeId:a.id}]);
});

test('interrupted rollback must not restore the old link ahead of the old ledger', async t=>{
  const p = await open(t);
  const result = await p.evaluate(async({a,b,note})=>{
    seed([a]); saveDailyJournal(owner,'all',day,note,a.id);
    const undo='cova-account-removal-recovery-v1:'+owner, {removeItem,setItem}=Storage.prototype;
    let interrupted=false;
    Storage.prototype.removeItem=function(k){
      if(k===undo){interrupted=true;throw Error('commit interrupted')}
      return removeItem.call(this,k);
    };
    Storage.prototype.setItem=function(k,v){
      if(interrupted && k===key)throw Error('rollback interrupted');
      return setItem.call(this,k,v);
    };
    try {
      const r=await replace([b]);
      return [r.ok,!!localStorage.getItem(undo),rows(),read(),show()];
    } finally {Object.assign(Storage.prototype,{setItem,removeItem})}
  },{a,b,note});
  assert.deepEqual(result,[false,true,[b],{note,tradeId:null},null]);
  await p.reload(); await p.addScriptTag({content:script});
  assert.deepEqual(await p.evaluate(async()=>[await recover(),rows(),read(),show()]),[[a],[a],{note,tradeId:a.id},a.id]);
});
