// Real React editors and native per-tab Storage, synthetic ledger, no network transport.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'vite';
import {chromium} from 'playwright';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';
const entry=resolve('journal-draft-fixture.jsx').replaceAll('\\','/');
const fixture=`import React from 'react';import {createRoot} from 'react-dom/client';import {flushSync} from 'react-dom';
import {JournalPage} from './src/components/JournalPage';import {MiniJournal} from './src/components/MiniJournal';import {DashboardTradeDialog} from './src/components/DashboardTradeDialog';
import {prepareAccountRemoval,commitAccountRemoval} from './src/lib/accountRemoval';import {readJournalDraft,tradeNoteDraftScope} from './src/lib/journalDrafts';
import {setActiveStorageIdentity} from './src/lib/storageScope';
const owner='synthetic-owner', account='local', day='2026-11-01';const row={id:'synthetic-trade',date:day,market:'ES',setup:'',side:'Long',contracts:1,entry:100,exit:101,risk:0,pnl:1,notes:''};const key='cova-react-risk-os-v2:'+owner;
window.seed=()=>{setActiveStorageIdentity(owner);localStorage.setItem(key,JSON.stringify({trades:[row],rules:[],tradeAccount:account}))};
window.replaceRow=()=>localStorage.setItem(key,JSON.stringify({trades:[{...row,id:'replacement'}],rules:[],tradeAccount:account}));
window.remove=()=>{const rows=JSON.parse(localStorage.getItem(key)).trades;const p=prepareAccountRemoval(owner,account,rows,[account]);return commitAccountRemoval(owner,p,rows,[],account).error};
const root=createRoot(document.querySelector('main'));window.saves=[];const save=(...values)=>{window.saves.push(values);return true};
window.mount=(view,acct=account)=>{const actions={draftKey:JSON.stringify([owner,acct]),read:()=>'',save};flushSync(()=>root.render(view==='daily'?<JournalPage key={acct} trades={[]} actions={actions} initialDay={day}/>:view==='widget'?<MiniJournal key={acct} actions={actions} initialDate={day}/>:view==='trade'?<DashboardTradeDialog draftOwner={owner} trade={row} onClose={()=>{}} onSave={save}/>:null))};
window.restored=(view)=>readJournalDraft(view==='trade'?tradeNoteDraftScope(owner,account,row.id):JSON.stringify(['daily',JSON.stringify([owner,account]),day]));`;
const bundle=await build({configFile:false,envDir:false,define:{'process.env.NODE_ENV':'"production"'},publicDir:false,logLevel:'error',plugins:[{name:'synthetic-journal-entry',enforce:'pre',resolveId(id){if(id.endsWith('journal-draft-fixture.jsx'))return entry},load(id){if(id.endsWith('journal-draft-fixture.jsx'))return fixture}}],build:{write:false,lib:{entry,name:'fixture',formats:['iife']},minify:false}});
const script=(Array.isArray(bundle)?bundle[0]:bundle).output.find(item=>item.type==='chunk').code;
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
const origin='https://drafts.invalid/',errors=[],requests=[];
try {for(const [view,label,saveName] of [['daily','Your entry','Save entry'],['widget','Journal note','Save note'],['trade','Trade journal note','Save note']]){
  const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>r.request().url()===origin?r.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'}):(requests.push(r.request().url()),r.abort()));
  // Withhold signals *before* either app loads. Read and mutation fences must work without them.
  await ctx.addInitScript(()=>window.addEventListener('storage',e=>{if(window.holdStorage)e.stopImmediatePropagation()},true));
  const primary=await ctx.newPage(), sibling=await ctx.newPage();
  for(const p of [primary,sibling]){p.on('pageerror',e=>errors.push(e.message));await p.goto(origin);await p.addScriptTag({content:script})}
  assert.deepEqual(errors,[],'fixture bundle mounted without runtime errors');await primary.evaluate(()=>seed());await sibling.evaluate(v=>{window.holdStorage=true;mount(v)},view);
  const field=sibling.getByRole('textbox',{name:label}), button=sibling.getByRole('button',{name:saveName,exact:true});
  await field.fill('stale private '+view);assert.ok(await sibling.evaluate(()=>Object.values(sessionStorage).some(v=>v.includes('stale private'))));
  if(view==='trade')await primary.evaluate(()=>replaceRow()); // The private editor's ID is no longer in the removed ledger.
  assert.equal(await primary.evaluate(()=>remove()),null);
  if(view==='trade')await primary.evaluate(()=>seed()); // Same account and old ID, before any storage notification.
  assert.equal(await field.inputValue(),'stale private '+view,'the negative really holds the notification');
  await button.click();assert.deepEqual(await sibling.evaluate(()=>saves),[],view+' cannot commit retained text before storage-event delivery');
  await field.fill('stale private rewritten');assert.ok(!await primary.evaluate(()=>Object.values(localStorage).some(v=>v.includes('stale private'))),view+' stale controls cannot rewrite recovery');
  await sibling.evaluate(v=>{mount(null);mount(v)},view);assert.equal(await field.inputValue(),'');assert.equal(await sibling.evaluate(v=>restored(v),view),null);
  await field.fill('fresh '+view);await sibling.evaluate(v=>{mount(null);mount(v)},view);assert.equal(await field.inputValue(),'fresh '+view);await button.click();assert.equal((await sibling.evaluate(()=>saves)).length,1);
  await field.fill('remove again');await sibling.evaluate(()=>{window.holdStorage=false});await primary.evaluate(()=>seed());assert.equal(await primary.evaluate(()=>remove()),null);
  await sibling.waitForFunction(()=>document.querySelector('textarea').value==='');assert.ok(!await sibling.evaluate(()=>Object.values(sessionStorage).some(v=>v.includes('remove again'))));
  await field.fill('working copy');await sibling.evaluate(()=>{const get=Storage.prototype.getItem;Storage.prototype.getItem=function(k){if(this===localStorage&&k.startsWith('cova-journal-draft-epochs-'))throw Error('storage unavailable');return get.call(this,k)};window.dispatchEvent(new Event('pageshow'))});
  assert.equal(await field.inputValue(),'working copy',view+' cannot discard a mounted draft just because storage reads failed');await field.fill('working copy offline');assert.equal(await field.inputValue(),'working copy offline');
  await ctx.close();console.log('PASS '+view+': blocked stale save/edit before notification; remount, reuse, live sibling erasure and unavailable-storage working copy');
}assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);}finally{await browser.close()}
