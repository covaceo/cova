// Isolated exact-trade edit in real same-origin tabs. No account or broker transport.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {build} from 'vite';
import {chromium} from 'playwright';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';

const modulePath='src/lib/tradeSetupAssignment.ts';
assert.ok(existsSync(modulePath),'the canonical ledger provides a guarded setup assignment');
const bundle=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',build:{write:false,lib:{entry:modulePath,name:'assignment',formats:['iife']}}});
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
try {
  const ctx=await browser.newContext();
  const origin='https://assignment.test';
  await ctx.route('**/*',r=>r.request().url()===origin+'/' ? r.fulfill({contentType:'text/html',body:'<!doctype html><title>Fixture</title>'}) : r.abort());
  const tab=await ctx.newPage(),other=await ctx.newPage();
  for(const page of [tab,other]){await page.goto(origin);await page.addScriptTag({content:(Array.isArray(bundle)?bundle[0]:bundle).output[0].code})}
  const owner='member-a',key='cova-react-risk-os-v2:'+owner,account='Tradovate:27',id='fill-a';
  const row={id,setup:'Opening Drive',date:'2026-11-30',market:'ES',side:'Long',contracts:1,entry:10,exit:11,risk:0,pnl:50,notes:'keep',source:{provider:'Tradovate',accountId:'27'}};
  const initial={trades:[row,{...row,id:'fill-b'},{...row,id:'fill-c',source:{...row.source,accountId:'28'}}],rules:[{id:'unchanged'}],tradeAccount:'all',otherField:{keep:true}};
  const scope={owner,key,account,id};
  const seed=async(page,ledger=initial)=>page.evaluate(({scope,ledger})=>{
    window.live=true;window.published=0;window.mounted=structuredClone(ledger);
    localStorage.setItem(scope.key,JSON.stringify(ledger));
    window.run=(expected,name,overrides={})=>assignment.assignTradeSetup({...scope,current:()=>window.live,ledger:()=>mounted,publish:trades=>{mounted={...mounted,trades};published++},...overrides},expected,name);
  },{scope,ledger});
  const disk=()=>other.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  await seed(tab);
  await tab.evaluate(()=>run('Opening Drive','ORB Retest'));
  const updated=structuredClone(initial);updated.trades[0].setup='ORB Retest';
  assert.deepEqual(await disk(),updated,'only the selected canonical setup changes');
  assert.equal(await tab.evaluate(()=>published),1);
  console.log('PASS canonical setup only; sibling trades, financials, notes, rules and ledger fields preserved');
  for(const change of ['target setup','sibling note','new row','rules','selected account']) {
    await seed(tab);
    await other.evaluate(({key,change})=>{
      const value=JSON.parse(localStorage.getItem(key));
      if(change==='target setup') value.trades[0].setup='From another tab';
      if(change==='sibling note') value.trades[1].notes='Keep the newer note';
      if(change==='new row') value.trades.push({...value.trades[0],id:'later'});
      if(change==='rules') value.rules=[];
      if(change==='selected account') value.tradeAccount='local';
      localStorage.setItem(key,JSON.stringify(value));
    },{key,change});
    const before=await disk();
    await assert.rejects(tab.evaluate(()=>run('Opening Drive','ORB Retest')),/changed/,change);
    assert.deepEqual(await disk(),before,change);assert.equal(await tab.evaluate(()=>published),0);
  }
  console.log('PASS stale tab cannot overwrite a newer setup, sibling, inserted row, rules or account selection');
  await seed(tab);
  await assert.rejects(tab.evaluate(()=>{const save=run('Opening Drive','Late');window.live=false;return save}),/changed/,'recheck after lock handoff');
  assert.deepEqual(await disk(),initial);
  await seed(tab);
  await other.evaluate(owner=>new Promise(acquired=>{
    void navigator.locks.request('cova-workspace:'+owner,()=>new Promise(release=>{window.unlock=release;acquired()}));
  }),owner);
  await assert.rejects(tab.evaluate(()=>run('Opening Drive','Late')),/tab|busy/);
  await other.evaluate(()=>unlock());assert.deepEqual(await disk(),initial);
  await seed(other);
  const attempts=await Promise.allSettled([tab.evaluate(()=>run('Opening Drive','First')),other.evaluate(()=>run('Opening Drive','Second'))]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const winner=await disk();assert.ok(['First','Second'].includes(winner.trades[0].setup));assert.deepEqual(winner.trades.slice(1),initial.trades.slice(1));
  console.log('PASS late revocation, workspace lock contention and competing cross-tab assignments');
  await seed(tab);
  for(const [overrides,expected] of [[{id:'missing'},'Opening Drive'],[{account:'Tradovate:28'},'Opening Drive'],[{},'opening drive'],[{owner:'other-member'},'Opening Drive']]) {
    await assert.rejects(tab.evaluate(([overrides,expected])=>run(expected,'ORB Retest',overrides),[overrides,expected]),/changed/);
    assert.deepEqual(await disk(),initial);
  }
  for(const extra of [{...row,source:{...row.source,accountId:'28'}},{...row}]) {
    const dup={...initial,trades:[...initial.trades,extra]};await seed(tab,dup);
    await assert.rejects(tab.evaluate(()=>run('Opening Drive','ORB Retest')),/changed/);assert.deepEqual(await disk(),dup);
  }
  const demo={...initial,trades:[{...row,id:'demo-0'}]};await seed(tab,demo);
  await assert.rejects(tab.evaluate(()=>run('Opening Drive','ORB Retest',{id:'demo-0'})),/changed/);assert.deepEqual(await disk(),demo);
  await seed(tab);
  for(const input of ['', '  ', null, 'not\0a name',' padded ','x'.repeat(121)]){
    await assert.rejects(tab.evaluate(name=>run('Opening Drive',name),input),/name/);assert.deepEqual(await disk(),initial);
  }
  console.log('PASS exact owner, id, account and expected value; duplicate/demo trades and invalid setup names denied');
  await seed(tab);
  // Native quota, shared browser profile. A label edit must never reclaim any
  // financial evidence, even evidence for the current member or another account.
  const metadata=['cova-recap-ingestion-v2:fill-a:member-a','cova-manual-net-v1:fill-c:member-a',
    'cova-recap-ingestion-v2:other-fill:member-b','cova-manual-net-v1:other-fill:member-b'];
  const beforeMetadata=await tab.evaluate(keys=>{
    keys.forEach((k,i)=>localStorage.setItem(k,'fixture evidence '+i));
    const key='qa-quota-padding'; let lo=0,hi=16*1024*1024;
    while(lo<hi){const n=Math.ceil((lo+hi)/2);try{localStorage.setItem(key,'x'.repeat(n));lo=n}catch(e){if(e.name!=='QuotaExceededError')throw e;hi=n-1}}
    try{localStorage.setItem(key,'x'.repeat(lo+8));throw Error('Quota fixture was not full')}catch(e){if(e.name!=='QuotaExceededError')throw e}
    return keys.map(k=>localStorage.getItem(k));
  },metadata);
  try{
    const [attempt]=await Promise.allSettled([tab.evaluate(()=>run('Opening Drive','x'.repeat(120)))]);
    const metadataAfter=await tab.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),metadata);
    assert.deepEqual(metadataAfter,beforeMetadata,'setup assignment must not evict either member’s fees or provenance');
    assert.equal(attempt.status,'rejected');assert.match(String(attempt.reason),/device|storage/);
    assert.deepEqual(await disk(),initial);assert.equal(await tab.evaluate(()=>published),0);
  }finally{await other.evaluate(()=>localStorage.removeItem('qa-quota-padding'))}
  console.log('PASS full browser storage rejects setup assignment without erasing either member’s financial evidence');
  await seed(tab);await tab.evaluate(()=>{
    window.restoreSet=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key.startsWith('cova-react-risk-os-v2:'))throw new DOMException('Synthetic quota','QuotaExceededError');return restoreSet.call(this,key,value)};
  });
  try{await assert.rejects(tab.evaluate(()=>run('Opening Drive','New')),/device|storage/);assert.deepEqual(await disk(),initial);assert.equal(await tab.evaluate(()=>published),0)}
  finally{await tab.evaluate(()=>{Storage.prototype.setItem=restoreSet})}
  console.log('PASS rejected storage write leaves the persisted and mounted ledgers untouched');
  await seed(tab);
  await tab.evaluate(()=>{
    const write=Storage.prototype.setItem;window.writeAttempts=0;
    Storage.prototype.setItem=function(key,value){if(key.startsWith('cova-react-risk-os-v2:')&&++writeAttempts===1){mounted={...mounted,trades:mounted.trades.map((r,i)=>i===0?{...r,setup:'A newer edit'}:r)};throw new DOMException('Synthetic quota','QuotaExceededError')}return write.call(this,key,value)};
  });
  await assert.rejects(tab.evaluate(()=>run('Opening Drive','New')),/storage/);
  assert.deepEqual(await disk(),initial);assert.equal(await tab.evaluate(()=>mounted.trades[0].setup),'A newer edit');assert.equal(await tab.evaluate(()=>published),0);assert.equal(await tab.evaluate(()=>writeAttempts),1);
  console.log('PASS a failed label edit never retries over a newer edit');
} finally {await browser.close()}
