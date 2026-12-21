// Fresh browser contexts and a closed route allowlist; never loads the app or its environment.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';
import {build} from 'vite';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';
const entry='src/lib/tradeSetupLibrary.ts', origin='https://setups.test';
assert.ok(existsSync(entry),'the reusable library module must exist');
const result=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('sb_publishable_test')},
  build:{write:false,lib:{entry,name:'setups',formats:['iife']}}});
const bundle=(Array.isArray(result)?result[0]:result).output.find(x=>x.type==='chunk').code;
const launch={...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']};
const browser=await chromium.launch(launch);
const fixture={owner:'11111111-1111-4111-8111-111111111111',account:'Tradovate:17',trade:'execution:23',mode:'local'};
const unexpected=[];
async function device(){
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',r=>{
    if(r.request().url()===origin+'/') return r.fulfill({contentType:'text/html',body:'<meta charset=utf-8><script src="/module.js"></script>'});
    if(r.request().url()===origin+'/module.js') return r.fulfill({contentType:'application/javascript',body:bundle});
    unexpected.push(r.request().url());return r.abort();
  });
  await ctx.addInitScript(f=>{window.fixture=f;window.lib=(over={})=>setups.createTradeSetupLibrary({...fixture,current:()=>true,...over})},fixture);
  return ctx;
}
async function tab(ctx){const p=await ctx.newPage();await p.goto(origin);return p;}
const setup=(name,criteria='',invalidation='')=>({name,criteria,invalidation});
try {
  const ctx=await device(), page=await tab(ctx);
  const created=setup('Breakout','Volume confirms','Retest fails');
  assert.deepEqual(await page.evaluate(s=>lib().create(s),created),created);
  await page.reload();
  assert.deepEqual(await page.evaluate(()=>lib({trade:'another trade'}).list()),[created]);
  assert.deepEqual(await page.evaluate(()=>lib({account:'Tradovate:18'}).list()),[]);
  assert.deepEqual(await page.evaluate(()=>lib({owner:'other member'}).list()),[]);
  assert.deepEqual(await (await tab(await device())).evaluate(()=>lib().list()),[]);
  console.log('PASS native IndexedDB persistence after reload, account ownership independent of trade, device isolation');
  assert.deepEqual(await page.evaluate(()=>lib().create({name:'\t\u00a0Straße\u3000'})),setup('Straße'));
  await assert.rejects(page.evaluate(s=>lib().create(s),setup(' STRASSE ')),/already exists/i);
  const boundary=setup('🙂'.repeat(60),'🙂'.repeat(300),'x'.repeat(600));
  assert.deepEqual(await page.evaluate(s=>lib().create(s),boundary),boundary);
  for(const bad of [setup(' \t'),setup('x'.repeat(121)),setup('🙂'.repeat(61)),setup('bad','x'.repeat(601)),setup('bad','','🙂'.repeat(301)),setup('bad','nul\0'),setup('bad','\ud800'),{...setup('extra'),owner:'x'},null,{name:9},{name:'x',criteria:null}])
    await assert.rejects(page.evaluate(s=>lib().create(s),bad),/invalid|required|characters/i);
  const peer=await tab(ctx);
  const race=await Promise.allSettled([page,peer].map((p,i)=>p.evaluate(s=>lib().create(s),setup(i?'Élan':'e\u0301LAN'))));
  assert.deepEqual(race.map(x=>x.status).sort(),['fulfilled','rejected']);
  const winner=race.find(x=>x.status==='fulfilled').value;
  assert.deepEqual(await page.evaluate(()=>lib().list()),[created,setup('Straße'),winner,boundary]);
  console.log('PASS trimmed Unicode names, closed text limits, deterministic order and unique case-normalized names under competing tabs');
  const otherAccount=await page.evaluate(s=>lib({account:'secondary'}).create(s),created);
  await page.evaluate(s=>lib({owner:'other member'}).create(s),created);
  for(const scope of [{owner:''},{account:''},{account:'all'},{trade:''},{trade:'demo-public'},{mode:'syncing'},{mode:'cloud'},{mode:'local',cloud:{sessionId:'wrong'}}]) {
    await assert.rejects(page.evaluate(scope=>lib(scope).list(),scope));
    await assert.rejects(page.evaluate(scope=>lib(scope).create({name:'wrong scope'}),scope));
  }
  await assert.rejects(page.evaluate(()=>lib({current:()=>false}).list()));
  await assert.rejects(page.evaluate(()=>lib({current:async()=>false}).create({name:'invalid async grant'})));
  await assert.rejects(page.evaluate(()=>{let live=true;const pending=lib({current:()=>live}).create({name:'stale write'});live=false;return pending;}));
  for(const args of [[''],[fixture.owner,''],[fixture.owner,'all']]) await assert.rejects(page.evaluate(args=>setups.deleteLocalTradeSetups(...args),args));
  assert.equal((await page.evaluate(()=>lib().list())).length,4);
  await page.evaluate(()=>setups.deleteLocalTradeSetups(fixture.owner,fixture.account));
  assert.deepEqual(await page.evaluate(()=>lib().list()),[]);
  assert.deepEqual(await page.evaluate(()=>lib({account:'secondary'}).list()),[otherAccount]);
  await page.evaluate(()=>setups.deleteLocalTradeSetups(fixture.owner));
  assert.deepEqual(await page.evaluate(()=>lib({account:'secondary'}).list()),[]);
  assert.deepEqual(await page.evaluate(()=>lib({owner:'other member'}).list()),[created]);
  console.log('PASS invalid/mismatched scope, stale authority, exact scoped account and member cleanup');
  await page.evaluate(async()=>{for(let i=0;i<256;i++) await lib().create({name:`s${i}`});});
  await assert.rejects(page.evaluate(()=>lib().create({name:'too many'})),/limit|full/i);
  await assert.rejects(page.evaluate(()=>lib().create({name:'S0'})),/already exists/i);
  await page.evaluate(()=>lib({account:'separate'}).create({name:'still available'}));
  assert.equal((await page.evaluate(()=>lib().list())).length,256);
  await page.evaluate(()=>setups.deleteLocalTradeSetups(fixture.owner));
  console.log('PASS bounded account list; capacity rejection is atomic and does not affect another account');
  const makeToken=(extra={})=>'eyJhbGciOiJub25lIn0.'+Buffer.from(JSON.stringify({sub:fixture.owner,role:'authenticated',session_id:'test-session',...extra})).toString('base64url')+'.fixture';
  const token=makeToken();let requests=0, responder=async r=>r.fulfill({json:[]});
  await ctx.route(origin+'/rest/v1/rpc/cova_trade_setup_*',async r=>{
    requests++;const req=r.request(),body=req.postDataJSON(),writing=req.url().endsWith('_create');
    assert.equal(req.method(),'POST');assert.equal(req.headers().apikey,'sb_publishable_test');assert.equal(req.headers().authorization,'Bearer '+token);
    assert.equal(body.p_trade,fixture.trade);assert.equal(body.p_account,fixture.account);
    assert.deepEqual(Object.keys(body).sort(),writing?['p_account','p_setup','p_trade']:['p_account','p_trade']);
    return responder(r);
  });
  await page.evaluate(token=>{window.token=token;window.cloud=()=>lib({mode:'cloud',cloud:{sessionId:'test-session',verifiedToken:()=>window.token}});},token);
  await page.evaluate(()=>lib().create({name:'device only'}));
  assert.deepEqual(await page.evaluate(()=>cloud().list()),[]);
  responder=async r=>r.fulfill({json:r.request().postDataJSON().p_setup});
  assert.deepEqual(await page.evaluate(s=>cloud().create(s),created),created);
  const before=requests;
  for(const wrong of [null,'not-a-token',makeToken({sub:'alien'}),makeToken({session_id:'replacement'}),makeToken({role:'anon'}),makeToken({role:'service_role'})]){
    await page.evaluate(t=>{window.token=t},wrong);await assert.rejects(page.evaluate(()=>cloud().list()),/changed|unavailable/i);
    await assert.rejects(page.evaluate(()=>cloud().create({name:'denied'})),/changed|unavailable/i);
  }
  await page.evaluate(t=>{window.token=t},token);await assert.rejects(page.evaluate(()=>cloud().create(undefined)));assert.equal(requests,before);
  for(const status of [403,409,413,503]){responder=r=>r.fulfill({status,json:{}});await assert.rejects(page.evaluate(s=>cloud().create(s),created));}
  responder=r=>r.fulfill({json:[setup('a'),setup('A')]});await assert.rejects(page.evaluate(()=>cloud().list()));
  responder=r=>r.fulfill({json:[{name:'incomplete'}]});await assert.rejects(page.evaluate(()=>cloud().list()));
  responder=r=>r.fulfill({json:setup('different')});await assert.rejects(page.evaluate(s=>cloud().create(s),created));
  responder=r=>r.fulfill({contentType:'application/json',body:' '.repeat(2_200_000)+'[]'});await assert.rejects(page.evaluate(()=>cloud().list()));
  let observed, release;const seen=new Promise(ok=>observed=ok), gate=new Promise(ok=>release=ok);
  responder=async r=>{observed();await gate;return r.fulfill({json:[created]});};
  const pending=assert.rejects(page.evaluate(()=>cloud().list()),/changed/i);await seen;
  await page.evaluate(t=>{window.token=t},makeToken({iat:42}));release();await pending;
  assert.deepEqual(await page.evaluate(()=>lib().list()),[setup('device only')]);
  console.log('PASS authenticated RPC contract, wrong role/owner/session, rotated in-flight bearer, invalid or oversized replies, no cloud-to-device fallback');
  // Hold a peer write transaction active; observe this library's read request
  // queued behind it, revoke authority, then release the native lock.
  await peer.evaluate(()=>new Promise((ready,fail)=>{const req=indexedDB.open('cova-private-trade-setups-v1');req.onerror=()=>fail(req.error);req.onsuccess=()=>{
    const db=req.result,tx=db.transaction('setups','readwrite'),s=tx.objectStore('setups');let holding=true;
    tx.oncomplete=()=>db.close();tx.onabort=()=>{db.close();fail(tx.error)};
    const pump=()=>{const r=s.count();r.onsuccess=()=>{window.releaseSetupLock=()=>{holding=false};ready();if(holding)pump();};};pump();
  };}));
  try {
    await page.evaluate(()=>{const original=IDBObjectStore.prototype.getKey;window.live=true;
      IDBObjectStore.prototype.getKey=function(...args){window.queued=true;IDBObjectStore.prototype.getKey=original;return original.apply(this,args);};
      window.pendingSetup=lib({current:()=>window.live}).create({name:'queued stale'}).then(()=>false,()=>true);
    });
    await page.waitForFunction(()=>window.queued);await page.evaluate(()=>{window.live=false});
  } finally {await peer.evaluate(()=>window.releaseSetupLock());}
  assert.equal(await page.evaluate(()=>window.pendingSetup),true);assert.deepEqual(await page.evaluate(()=>lib().list()),[setup('device only')]);
  const tiny=await device(),tinyPage=await tab(tiny),cdp=await tiny.newCDPSession(tinyPage);
  await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:1});const quota=await cdp.send('Storage.getUsageAndQuota',{origin});assert.equal(quota.overrideActive,true);assert.equal(quota.quota,1);
  await assert.rejects(tinyPage.evaluate(s=>lib().create(s),boundary));await cdp.send('Storage.overrideQuotaForOrigin',{origin});
  assert.deepEqual(await tinyPage.evaluate(()=>lib().list()),[]);
  console.log('PASS authority revoked behind a held peer IDB writer and native Chromium quota rejection; neither mutation persisted');
  assert.deepEqual(unexpected,[]);
} finally {await browser.close();}
