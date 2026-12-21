// Two same-origin tabs, native ledger/drafts and Web Locks. Only the note editor,
// App save path and ledger effect are bundled; the login and local phase are synthetic.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';

const app = readFileSync('src/App.tsx', 'utf8').replaceAll('\r', '');
function extract(start, end) {
  const from = app.indexOf(start), to = app.indexOf(end, from);
  assert.ok(from >= 0 && to > from, start);
  return app.slice(from, to);
}
const entry = resolve('src/trade-note-fixture.tsx').replaceAll('\\', '/');
const workspace = extract('{workspaceSync.hasWorkspace && <div', '{section === "dashboard" && <Dashboard').split('&& ')[1].trim();
const fixture = `
import React, {useEffect, useRef, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {DashboardTradeDialog} from './components/DashboardTradeDialog';
import {setActiveStorageIdentity, getActiveStorageIdentity} from './lib/storageScope';
import {tradeNoteDraftScope, readJournalDraft} from './lib/journalDrafts';
${app.match(/^import .*from ["']\.\/lib\/(dashboardTradeNotes|recapVerification|importGuard|removalLifecycle)["'];/gm).join('\n')}
${extract('async function withCleanupLock', 'const STORAGE_KEY')}
${extract('const hasPending=', '  useEffect(')}
const owner='synthetic-note', key='cova-react-risk-os-v2:'+owner, account='Tradovate:1';
const principal={identity:owner,authGeneration:1,identityGeneration:1}, authSession={userId:owner};
const workspaceSync={owner,enabled:true,phase:'local',allowEdit:true,canEditNow:()=>true};
const cleanupOwner=owner, isSignedIn=true, section='dashboard', dashboardPrincipal=principal;
const workspaceIdentityCurrent=()=>getActiveStorageIdentity()===owner;
const ledgerKeyNow=()=>workspaceIdentityCurrent()?key:null;
const cleanupAccess=()=>({key,current:workspaceIdentityCurrent});
const dashboardSelectionCurrent=()=>true, deviceCleanupMode=()=>true;
const getCurrentImportPrincipal=()=>workspaceIdentityCurrent()?principal:null;
const announce=(text,tone)=>{window.notice={text,tone}};
const root=createRoot(document.querySelector('main'));
function Editor({initial}) {
  const [trades,setTrades]=useState(initial.trades), tradesRef=useRef(trades);
  const {rules,tradeAccount}=initial;
  ${extract('const currentLedgerFields =', '  useEffect(() => {\n    const refreshBrokerStatus')}
  ${extract('    announce("Manual entry removed.', '  function prepareImportCsv(').split('\n').slice(2).join('\n')}
  const [open,setOpen]=useState(true);
  const save=useRef(saveTradeNote);
  window.snapshot=()=>({trades:tradesRef.current, draft:readJournalDraft(tradeNoteDraftScope(owner,account,'same'))});
  return ${workspace}<button onClick={()=>setOpen(true)}>Reopen</button>
    <DashboardTradeDialog draftOwner={owner} trade={open?trades[0]:null} onSave={save.current} onClose={()=>setOpen(false)}/>
  </div>;
}
window.start=initial=>{
  setActiveStorageIdentity(owner);
  localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
  localStorage.setItem(key,JSON.stringify(initial));
  root.render(<Editor initial={initial}/>);
};`;
const built = await build({configFile:false, envDir:false, publicDir:false, logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'trade-note-fixture', enforce:'pre',
    resolveId(id){if(id.endsWith('trade-note-fixture.tsx')) return entry;},
    load(id){if(id===entry) return fixture;},
  }], build:{write:false, lib:{entry,name:'noteFixture',formats:['iife']}}});
const script = (Array.isArray(built)?built[0]:built).output.find(x=>x.type==='chunk' && x.isEntry).code;
const origin='https://note.invalid/', owner='synthetic-note', key='cova-react-risk-os-v2:'+owner;
const row={id:'same',date:'2026-12-01',market:'ES',side:'Long',contracts:1,entry:100,exit:101,pnl:50,risk:0,setup:'',notes:'original',source:{provider:'Tradovate',accountId:'1'}};
const other={...row,market:'NQ',source:{...row.source,accountId:'2'},notes:'sibling'};
const initial={trades:[row,other],rules:[{id:'size',limit:2}],tradeAccount:'all'};
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,
  '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
const errors=[];
try {
  const ctx=await browser.newContext({serviceWorkers:'block'});
  ctx.setDefaultTimeout(4000);
  await ctx.route('**/*',r=>r.request().url()===origin ? r.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'}) : (errors.push(r.request().url()),r.abort()));
  const page=await ctx.newPage(), peer=await ctx.newPage();
  for(const p of [page,peer]) p.on('pageerror',e=>errors.push(e.message));
  await peer.goto(origin);
  const field=page.getByLabel('Trade journal note',{exact:true});
  const save=page.getByRole('button',{name:'Save note',exact:true});
  const disk=p=>p.evaluate(k=>localStorage.getItem(k),key);
  const draft='Keep this unfinished note';
  for(const [name,replacement] of [
    ['edited while waiting',initial],
    ['same ID only in another account',{...initial,trades:[other]}],
    ['same account, different history',{...initial,trades:[{...row,pnl:75},other]}],
    ['new sibling note',{...initial,trades:[row,{...other,notes:'new'}]}],
    ['changed rules',{...initial,rules:[]}], ['changed selection',{...initial,tradeAccount:'Tradovate:2'}],
    ['missing ledger',null], ['busy lock',initial], ['current',{...initial,otherField:'preserve'}],
  ]) {
    await page.goto(origin);
    await page.evaluate(()=>{localStorage.clear();sessionStorage.clear()});
    await page.addScriptTag({content:script});
    assert.deepEqual(errors,[]);
    await page.evaluate(initial=>start(initial),initial);
    await page.waitForFunction(()=>document.querySelector('#astra-trade-note')?.value==='original');
    await field.fill(draft);
    const expected=replacement && JSON.stringify(replacement);
    await peer.evaluate(({key,owner,expected,hold})=>new Promise(resolve=>{
      void navigator.locks.request('cova-workspace:'+owner,()=>{
        if(expected===null) localStorage.removeItem(key); else localStorage.setItem(key,expected);
        if(hold) return new Promise(release=>{window.unlock=release;resolve()});
      }).then(resolve);
    }),{key,owner,expected,hold:name==='busy lock'});
    await page.waitForFunction(([k,v])=>localStorage.getItem(k)===v,[key,expected]);
    if(name==='edited while waiting') {
      // A later edit can have identical text. The first click no longer owns it.
      await page.evaluate(()=>{
        const request=navigator.locks.request.bind(navigator.locks);
        navigator.locks.request=(name,options,task)=>request(name,options,async lock=>{
          if(!lock) throw Error('expected an available workspace lock');
          await new Promise(resume=>{window.resumeSave=resume});
          return task(lock);
        }).finally(()=>{window.settled=true});
      });
      await save.click();
      await page.waitForFunction(()=>!!window.resumeSave);
      await field.fill('Next edit'); await field.fill(draft);
      await page.evaluate(()=>resumeSave()); await page.waitForFunction(()=>window.settled);
      assert.equal(await disk(page),expected,'superseded Save consumed a later draft');
      assert.equal(await field.inputValue(),draft);
      assert.deepEqual(await page.evaluate(()=>snapshot()),{trades:initial.trades,draft});
      assert.deepEqual(errors,[]);
      console.log('PASS pending Save cannot consume a later edit with identical text');
      continue;
    }
    await save.click();
    await page.waitForFunction(()=>!!document.querySelector('[role=alert]') || !document.querySelector('dialog[open]'));
    assert.deepEqual(errors,[]);
    if(name==='busy lock') await peer.evaluate(()=>unlock());
    if(name==='current') {
      const trades=[{...row,notes:draft},other];
      assert.deepEqual(JSON.parse(await disk(page)),{...replacement,trades});
      assert.deepEqual(await page.evaluate(()=>snapshot()),{trades,draft:null});
      assert.equal(await field.isVisible(),false);
    } else {
      assert.equal(await disk(page),expected,name+': stale Save overwrote the ledger');
      assert.deepEqual(await page.evaluate(()=>snapshot()),{trades:initial.trades,draft});
      assert.equal(await field.inputValue(),draft);
      assert.match(await page.getByRole('alert').innerText(),/Not saved/);
      await page.getByLabel('Close trade note').click();
    }
    await page.getByText('Reopen').click();
    await page.waitForFunction(text=>document.querySelector('dialog[open] #astra-trade-note')?.value===text,draft);
    assert.equal(await field.inputValue(),draft);
    assert.equal(await disk(peer),await disk(page),name);
    console.log('PASS',name,name==='current' ? ': only the selected note changed; cleared draft and reopened' : ': no overwrite; draft retained in editor and on reopen');
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close()}
