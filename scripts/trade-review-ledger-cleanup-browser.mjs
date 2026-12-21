// Offline App → import controls → durable ledger and native IndexedDB. Synthetic data only.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
import load from './helpers/load-ts.cjs';

const { parseCsv, defaultRules } = load('src/lib/risk.ts');
const origin = 'https://ledger.test', owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', other = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const sid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', email = 'fixture@example.invalid', stamp = '2026-12-01T00:00:00Z';
const ledgerKey = 'cova-react-risk-os-v2:' + owner;
const csv = (...rows) => ['date,market,side,contracts,entry,exit,pnl,setup,sourceProvider,sourceAccountKey,sourceAccountId,sourceCurrency,sourceTradeId',
  ...rows.map(([account,id,market='ES']) => `2026-12-01,${market},Long,1,100,101,50,Retest,Rithmic,fixture_account_key_123,${account},USD,rithmic-${id}`)].join('\n');
const prior = [['A','exit-1'], ['A','exit-2'], ['B','moved']], trades = parseCsv(csv(...prior));
const replacement = [['A','exit-2'], ['A','moved']]; // Same bare ID, different account.
const empty = {revision:0,review:{saw:'',did:'',change:'',images:[]}};
const enc = x => Buffer.from(JSON.stringify(x)).toString('base64url');
const exp = Math.floor(Date.now()/1000)+3600;
const token = [enc({alg:'none'}),enc({sub:owner,session_id:sid,role:'authenticated',exp}),'fixture'].join('.');
const bundles = new Map();
let browser;
before(async () => { browser = await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']}); });
after(async () => browser?.close());
async function bundle(enabled) {
  if (bundles.has(enabled)) return bundles.get(enabled);
  const observe = {name:'observe-ledger-fixture',enforce:'pre',load(id){
    const path = id.replaceAll('\\','/');
    if (path.endsWith('/src/App.tsx')) {
      const src = readFileSync(id,'utf8').replaceAll('\r',''), mark = '  return (\n    <BillingProvider'; assert.ok(src.includes(mark));
      return src.replace(mark,'  window.fixture = {phase: workspaceSync.phase, journalActions, importCsv, signOut, createTradeReviewAccess, trades, error: workspaceSync.error};\n'+mark);
    }
    if (path.endsWith('/src/lib/profileRepository.ts')) return 'export const createProfileRepository=()=>({load:async user_id=>({user_id,username:"synthetic",avatar_data:null})});';
  }};
  const {output} = await build({configFile:false,envDir:false,envPrefix:'OFFLINE_ONLY_',logLevel:'error',publicDir:false,plugins:[observe,react()],
    define:Object.fromEntries(Object.entries({VITE_SUPABASE_URL:origin,VITE_SUPABASE_ANON_KEY:'sb_publishable_fixture',VITE_WORKSPACE_SYNC_ENABLED:String(enabled)}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)])),build:{write:false}});
  const assets = new Map(output.map(x=>['/'+x.fileName,x.code??x.source])); bundles.set(enabled,assets); return assets;
}
async function desk(t, phase) {
  const assets = await bundle(phase!=='disabled'), ctx = await browser.newContext();
  const unexpected = [], errors = []; t.after(async()=>{ await ctx.close(); assert.deepEqual(unexpected,[]); assert.deepEqual(errors,[]); });
  await ctx.addInitScript(({owner,sid,email,stamp,exp,token,trades,defaultRules,ledgerKey,phase})=>{
    if (window.top!==window || localStorage.getItem('fixture-seeded')) return; localStorage.setItem('fixture-seeded','1');
    const put = (k,v)=>localStorage.setItem(k,JSON.stringify(v));
    put('cova-auth-session-v1-customer',{source:'supabase',plan:'free',userId:owner,providerSessionId:sid,email,signedInAt:stamp});
    put('cova-supabase-auth-v1-customer',{user:{id:owner,email},access_token:token,refresh_token:'fixture-refresh',token_type:'bearer',expires_at:exp,expires_in:3600,covaOwner:{generation:'installed',identity:owner+':'+sid,revision:0}});
    localStorage.setItem('cova-active-storage-identity-v1-customer',owner);
    put(ledgerKey,{trades,rules:defaultRules,tradeAccount:'all'});
    if (phase==='local') localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
  },{owner,sid,email,stamp,exp,token,trades,defaultRules,ledgerKey,phase});
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  await ctx.route('**/*',route=>{
    const u = new URL(route.request().url()), path = u.pathname==='/'?'/index.html':u.pathname;
    if (u.origin!==origin || path.startsWith('/rest/v1/rpc/')) {unexpected.push(u.origin+path);return route.abort();}
    if(path==='/api/workspace' && phase!=='saved'){unexpected.push('Device mode contacted workspace');return route.abort();}
    if (path==='/api/auth/consent') return route.fulfill({json:{accepted:true,termsVersion,privacyVersion}});
    if (path==='/api/workspace' && route.request().method()==='GET' && phase==='saved') {
      const rec=(kind,recordId,accountId,payload)=>({kind,recordId,accountId,payload,schemaVersion:1,revision:1,createdAt:stamp,updatedAt:stamp,deletedAt:null});
      const rows=[...trades.map(x=>rec('trade',x.id,'Rithmic:fixture_account_key_123:'+x.source.accountId,x)),rec('rules','current','all',{rules:defaultRules})];
      return route.fulfill({json:{owner,consent:true,pendingWrite:null,revision:1,chunk:Buffer.from(rows.map(x=>JSON.stringify(x)).join('\n')+'\n').toString('base64'),next:null}});
    }
    if (['/api/rithmic/status','/api/tradovate/status'].includes(path)) return route.fulfill({json:{available:false,connected:false}});
    if (['/api/connectors/disconnect','/auth/v1/logout'].includes(path)) return route.fulfill({json:{}});
    const body=assets.get(path); return body===undefined ? route.fulfill({status:404,body:''}) : route.fulfill({body:typeof body==='string'?body:Buffer.from(body),headers:{'content-security-policy':"worker-src 'none'"},contentType:({'.js':'application/javascript','.html':'text/html','.css':'text/css','.woff2':'font/woff2'})[extname(path)]||'application/octet-stream'});
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin+'/#dashboard'); await p.waitForFunction(({phase,id})=>window.fixture?.phase===phase && !!fixture.journalActions.reviewFor(id),{phase,id:trades[0].id}).catch(async e=>{throw Error(`${e.message}: ${await p.evaluate(()=>[window.fixture?.phase,window.fixture?.error])}`);});
  return p;
}
const scoped = (owner,account,trade)=>({owner,account:'Rithmic:fixture_account_key_123:'+account,trade:'rithmic-'+trade,mode:'local'});
const scopes = [...prior.map(([ac,id])=>scoped(owner,ac,id)),scoped(other,'A','exit-1'),scoped(owner,'C','exit-1')];
const setup = account=>({name:'Retest '+account,criteria:'Wait for a retest.',invalidation:'Break below.'});
async function seed(p, cloud=false) {
  // Seed same-ID controls outside the active ledger through the real store. In cloud
  // mode these are deliberately separate *device* copies, not mocked cloud reviews.
  return p.evaluate(async ({scopes,libraries,cloud})=>{
    const values=[];
    for (const [i,s] of scopes.entries()) {
      const bound=fixture.journalActions.reviewFor(s.trade);
      if (i<3 && (!bound || bound.mode!==(cloud?'cloud':'local') || JSON.stringify(JSON.parse(bound.key).slice(1,4))!==JSON.stringify([s.owner,s.account,s.trade]))) throw Error('Wrong mounted review identity or mode');
      const a=i<3&&!cloud?bound:fixture.createTradeReviewAccess({...s,current:()=>true});
      const cv=document.createElement('canvas');cv.width=32;cv.height=24;const g=cv.getContext('2d');g.fillStyle=`rgb(${20*i},50,120)`;g.fillRect(0,0,32,24);
      values.push(await a.save(0,{saw:'saw '+i,did:'did '+i,change:'change '+i,images:[{id:crypto.randomUUID(),data:cv.toDataURL('image/jpeg')}]}));
      if(i!==1) await a.setups.create(libraries[i]);
    }
    return values;
  },{scopes,libraries:scopes.map(s=>setup(s.account)),cloud});
}
async function snapshot(p) {return p.evaluate(async scopes=>{
  const data=[]; for(const s of scopes){const a=fixture.createTradeReviewAccess({...s,current:()=>true});data.push([await a.read(),await a.setups.list()]);} return data;
},scopes);}
const expectSnapshot = (baseline,removed) => baseline.map(([v,lib],i)=>[removed.includes(i)?empty:v,lib]);
async function openCsv(p) {
  await p.evaluate(()=>{location.hash='import';}); await p.getByRole('button',{name:'Import CSV',exact:true}).click();
}
async function upload(p,rows,mode) {
  await openCsv(p); await p.getByLabel('Choose CSV file').setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv(...rows))});
  await p.getByLabel('CSV import mode').selectOption(mode); await p.getByRole('button',{name:'Review trades',exact:true}).click();
}
async function reset(p) {await openCsv(p);await p.getByText('Sample data',{exact:true}).click();await p.getByRole('button',{name:'Reset demo',exact:true}).click();}
const readLedger = p=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),ledgerKey);

const noteField = p => p.getByRole('dialog').getByLabel('Trade journal note');
async function openNote(p, id) {
  await p.locator(`[data-recent-trade="${id}"] .astra-trade-link`).click();
  await noteField(p).waitFor();
}
async function removeA(p) {
  await p.evaluate(()=>{location.hash='import';});
  await p.getByRole('button',{name:'Remove A',exact:true}).click();
  const dialog = p.getByRole('dialog',{name:'Remove account'});
  await dialog.getByRole('button',{name:'Remove account',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.ok(!(await readLedger(p)).trades.some(t=>t.source.accountId==='A'));
}

test('trade draft absent from replaced ledger stays erased after confirmed account removal and reimport',async t=>{
  const p=await desk(t,'local'), id=trades[0].id, text='Unfinished before replace';
  await openNote(p,id); await noteField(p).fill(text); await p.getByLabel('Close trade note').click();
  await openNote(p,id); assert.equal(await noteField(p).inputValue(),text); await p.getByLabel('Close trade note').click();
  await upload(p,[prior[1],prior[2]],'replace'); await p.waitForURL('**/#dashboard');
  assert.ok(!(await readLedger(p)).trades.some(t=>t.id===id));
  await removeA(p); await upload(p,[prior[0]],'append'); await p.waitForURL('**/#dashboard'); await p.reload();
  await openNote(p,id); assert.equal(await noteField(p).inputValue(),'','old unfinished note revived in the actual editor');
  assert.ok(await p.evaluate(text=>[localStorage,sessionStorage].every(s=>!Object.values(s).includes(JSON.stringify(text))),text));
});

async function selectAccount(p, key) {
  await p.getByRole('button',{name:'Trade account',exact:true}).click();
  await p.locator(`[data-account-key="${key}"]`).click();
  await p.locator(`[data-account-value="${key}"]`).waitFor();
}
test('same-provider sibling and All open the clicked record, isolate drafts, and save only its account',async t=>{
  const p=await desk(t,'local'), id=trades[0].id, a=scopes[0].account, b=scopes[2].account;
  await upload(p,[['B','exit-1','NQ']],'append'); await p.waitForURL('**/#dashboard');
  assert.equal((await readLedger(p)).trades.filter(t=>t.id===id).length,2,'import produced colliding raw IDs');
  const oldKey='cova-journal-draft-v1:'+encodeURIComponent(JSON.stringify(['trade',owner,id]))+':'+owner;
  await p.evaluate(k=>{for(const s of [localStorage,sessionStorage])s.setItem(k,JSON.stringify('Unattributed old writing'));},oldKey);
  await openNote(p,id); assert.equal(await noteField(p).inputValue(),'','B must not adopt a legacy owner/id draft');
  await noteField(p).fill('Unfinished B'); await p.getByLabel('Close trade note').click();
  await selectAccount(p,a); await openNote(p,id); assert.equal(await noteField(p).inputValue(),'');
  await noteField(p).fill('Unfinished A'); await p.getByLabel('Close trade note').click();
  await selectAccount(p,'all'); await p.getByRole('button',{name:'Review NQ trade from 2026-12-01'}).click();
  assert.equal(await noteField(p).inputValue(),'Unfinished B','All must open B, not the first matching ID');
  await p.getByRole('dialog').getByRole('button',{name:'Save note'}).click(); await noteField(p).waitFor({state:'hidden'});
  assert.deepEqual((await readLedger(p)).trades.filter(t=>t.id===id).map(t=>[t.source.accountId,t.notes]),[['A',''],['B','Unfinished B']]);
  await selectAccount(p,b); await openNote(p,id); assert.equal(await noteField(p).inputValue(),'Unfinished B');
  await noteField(p).fill('Keep B draft'); await p.getByLabel('Close trade note').click(); await removeA(p);
  await p.evaluate(()=>{location.hash='dashboard';}); await openNote(p,id); assert.equal(await noteField(p).inputValue(),'Keep B draft');
  await p.getByRole('dialog').getByRole('button',{name:'Save note'}).click(); await p.reload();
  await openNote(p,id); assert.equal(await noteField(p).inputValue(),'Keep B draft','B still cannot claim a legacy draft when it becomes the sole remaining match');
  await p.getByLabel('Close trade note').click(); await upload(p,[prior[0]],'append'); await p.waitForURL('**/#dashboard');
  await openNote(p,id); assert.equal(await noteField(p).inputValue(),'','recreated A cannot restore B or the ambiguous legacy key');
  assert.equal(await p.evaluate(k=>localStorage.getItem(k),oldKey),JSON.stringify('Unattributed old writing'),'do not destructively assign a legacy draft to A');
});

test('daily writing and a B link survive A removal; All writing survives without rebinding its ambiguous link',async t=>{
  const p=await desk(t,'local'), id=trades[2].id, day=trades[2].date, b=scopes[2].account, offDay='2026-12-02';
  const journal=async()=>{await p.evaluate(()=>{location.hash='journal';});await p.getByLabel('Session date').waitFor();};
  const edit=async(date,text,link)=>{
    await p.getByLabel('Session date').fill(date); await p.getByLabel('Your entry').fill(text);
    if(link)await p.getByLabel('Trade for this entry').selectOption(link);
    await p.getByRole('button',{name:'Save entry',exact:true}).click(); await p.getByRole('region',{name:'Daily reflection'}).getByText(text,{exact:true}).waitFor();
  };
  const entry=()=>p.evaluate(day=>fixture.journalActions.readEntry(day),day);
  await journal(); await edit(day,'All writing',id);
  await selectAccount(p,b); await edit(day,'B writing',id); await edit(offDay,'Quiet day',null);
  await upload(p,[['A','moved','NQ']],'append'); await p.waitForURL('**/#dashboard');
  assert.equal((await readLedger(p)).trades.filter(t=>t.id===id).length,2);
  await removeA(p); await journal(); await selectAccount(p,b); await p.reload();
  await p.getByLabel('Session date').fill(day); assert.deepEqual(await entry(),{note:'B writing',tradeId:id});
  await p.getByText('Linked to entry',{exact:true}).waitFor();
  await p.getByLabel('Session date').fill(offDay); await p.getByRole('region',{name:'Daily reflection'}).getByText('Quiet day',{exact:true}).waitFor();
  assert.equal(await p.getByText('Linked to entry',{exact:true}).count(),0);
  await selectAccount(p,'all'); await p.getByLabel('Session date').fill(day); await p.getByRole('region',{name:'Daily reflection'}).getByText('All writing',{exact:true}).waitFor();
  assert.deepEqual(await entry(),{note:'All writing',tradeId:null});assert.equal(await p.getByText('Linked to entry',{exact:true}).count(),0);
});

async function assertReimport(p,rows,scope,expected,mode='append') {
  await upload(p,rows,mode); await p.waitForURL('**/#dashboard'); await p.reload();
  await p.waitForFunction(id=>!!window.fixture?.journalActions.reviewFor(id),scope.trade);
  const actual=await p.evaluate(async id=>{const a=fixture.journalActions.reviewFor(id);return [JSON.parse(a.key).slice(0,4),await a.read(),await a.setups.list()];},scope.trade);
  assert.deepEqual(actual,[[scope.mode,scope.owner,scope.account,scope.trade],expected,[setup(scope.account)]]);
}

test('Replace all trades removes only the missing device identities, including an old account for a moved ID',async t=>{
  const p=await desk(t,'local');const saved=await seed(p),baseline=await snapshot(p);
  assert.deepEqual(baseline,saved.map((v,i)=>[v,[setup(scopes[i].account)]]));
  await upload(p,replacement,'replace'); await p.waitForURL('**/#dashboard');
  assert.deepEqual((await readLedger(p)).trades,parseCsv(csv(...replacement)));
  assert.deepEqual(await snapshot(p),expectSnapshot(baseline,[0,2]),'obsolete device reviews must be erased, retained partial and libraries unchanged');
  await assertReimport(p,[prior[0]],scopes[0],empty);
  const kept = await p.evaluate(async id=>fixture.journalActions.reviewFor(id).read(),scopes[1].trade);
  assert.deepEqual(kept,saved[1],'retained partial keeps its screenshot and all fields after reload');
  const fresh = await p.evaluate(async ({id,review})=>fixture.journalActions.reviewFor(id).save(0,review),{id:scopes[0].trade,review:saved[0].review});
  assert.ok(fresh.revision>saved[2].revision,'cleanup must not reset the owner revision clock');
});

test('Reset demo removes device reviews only after the sample ledger is saved',async t=>{
  const p=await desk(t,'disabled');await seed(p);const baseline=await snapshot(p);
  await reset(p);await p.getByText('Demo trades restored.',{exact:true}).first().waitFor();
  const rows=(await readLedger(p)).trades;assert.ok(rows.length && rows.every(t=>t.id.startsWith('demo-')));
  assert.deepEqual(await snapshot(p),expectSnapshot(baseline,[0,1,2]),'old device reviews must be erased on reset');
  await p.getByRole('button',{name:'Close CSV import'}).click();await assertReimport(p,[prior[2]],scopes[2],empty,'replace'); // Free demo already fills the ledger cap.
});

function rejectCleanup(p) {return p.evaluate(()=>{
  const native=IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction=function(stores,mode,...args){const tx=native.call(this,stores,mode,...args);
    if(this.name==='cova-private-trade-reviews-v1' && mode==='readwrite') queueMicrotask(()=>tx.abort());return tx;};
});}
async function fillLedgerQuota(p) { // Native QuotaExceededError, not a mock returning false.
  await p.evaluate(()=>{let used=0;for(let size=2**23;size;size=Math.floor(size/2)){
    try{localStorage.setItem('fixture-padding','x'.repeat(used+size));used+=size;}catch(e){if(e.name!=='QuotaExceededError')throw e;}
  }});
}
for(const action of ['replace','reset']) {
  test(action+' respects an unsuccessful ledger write',async t=>{
    const p=await desk(t,'disabled');await seed(p);const baseline=await snapshot(p), ledger=await readLedger(p);
    await fillLedgerQuota(p);
    if(action==='reset')await reset(p);else await upload(p,Array.from({length:20},(_,i)=>['C','extra-'+i]),'replace');
    await p.getByText(/(not saved|could not be saved|could not be restored)/i).first().waitFor();
    assert.deepEqual(await readLedger(p),ledger);assert.deepEqual(await p.evaluate(()=>fixture.trades),ledger.trades,'failed ledger write must not replace the visible history');assert.deepEqual(await snapshot(p),baseline);
  });
  test(action+' reports a failed review cleanup without claiming the ledger was rolled back',async t=>{
    const p=await desk(t,'disabled');await seed(p);const baseline=await snapshot(p);await rejectCleanup(p);
    if(action==='reset') await reset(p);else await upload(p,replacement,'replace');
    await p.getByText(/device review cleanup failed|could not remove .*device reviews/i).first().waitFor();
    const rows=(await readLedger(p)).trades; if(action==='replace')assert.deepEqual(rows,parseCsv(csv(...replacement)));else assert.ok(rows.length && rows.every(x=>x.id.startsWith('demo-')));
    assert.deepEqual(await snapshot(p),baseline,'aborted transaction leaves all native reviews and libraries unchanged');
  });
}
for(const action of ['replace','reset']) test(action+' resumes unfinished device cleanup in a second tab',async t=>{
  const p=await desk(t,action==='reset'?'disabled':'local');await seed(p);const before=await snapshot(p);
  const peer=await p.context().newPage();await peer.goto('about:blank');await rejectCleanup(p);
  if(action==='reset') await reset(p);else await upload(p,replacement,'replace');
  await p.getByText(/device review cleanup failed/i).first().waitFor();await p.close();await peer.goto(origin+'/#dashboard');
  const removed=action==='reset'?[0,1,2]:[0,2];await peer.waitForFunction(()=>!!window.fixture?.createTradeReviewAccess);
  // Poll the native store, not a toast. This page shares IDB but not sessionStorage.
  const end=Date.now()+3500;let actual;do{actual=await snapshot(peer);if(removed.every(i=>actual[i][0].revision===0))break;await new Promise(r=>setTimeout(r,50));}while(Date.now()<end);
  assert.deepEqual(actual,expectSnapshot(before,removed));
});
test('closing the removing tab before its first cleanup write preserves the scope for its peer; an old receipt cannot purge reimports',async t=>{
  const p=await desk(t,'local');await seed(p);const baseline=await snapshot(p);
  const peer=await p.context().newPage();await peer.goto(origin+'/#import');await peer.waitForFunction(()=>window.fixture?.phase==='local');
  const key='cova-journal-cleanup-v1:'+owner;
  await p.evaluate(key=>{const open=indexedDB.open.bind(indexedDB);indexedDB.open=(name,...args)=>{
    const raw=localStorage.getItem(key);
    if(name==='cova-private-trade-reviews-v1' && raw && JSON.parse(raw).phase==='committed'){
      window.parkedPlan=raw;return new EventTarget(); // pause BEFORE opening the cleanup transaction
    }
    return open(name,...args);
  };},key);
  await p.evaluate(()=>location.hash='import');const row=p.locator('.manual-account-row').filter({has:p.getByRole('heading',{name:'A',exact:true})});
  const remove=row.getByRole('button',{name:/Remove/});await remove.click();const d=p.getByRole('dialog',{name:'Remove account'});
  assert.match(await d.innerText(),/this device only/);await d.getByRole('button',{name:'Remove account',exact:true}).click();
  await p.waitForFunction(()=>!!window.parkedPlan);const raw=await p.evaluate(()=>parkedPlan);
  assert.ok(!raw.includes('saw 0') && !raw.includes('fixture-refresh') && !raw.includes('Wait for a retest'));
  assert.deepEqual(await snapshot(peer),baseline,'no IDB cleanup took place before the real tab close');await p.close();await peer.reload();
  await peer.waitForFunction(k=>!localStorage.getItem(k),key);
  const recovered=await snapshot(peer);assert.deepEqual(recovered,baseline.map(([v,l],i)=>[i<2?empty:v,i<2?[]:l]));
  await upload(peer,[prior[0]],'append');await peer.waitForURL('**/#dashboard');
  await peer.evaluate(async ({id,review})=>{const a=fixture.journalActions.reviewFor(id);await a.save(0,review);await a.setups.create({name:'Reimported setup'});},{id:scopes[0].trade,review:baseline[0][0].review});
  // An older open tab creates unversioned rows in this same DB schema after the cut.
  await peer.evaluate(async ({owner,account})=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('cova-private-trade-setups-v1',1);r.onsuccess=()=>ok(r.result);r.onerror=no;});
    try{await new Promise((ok,no)=>{const tx=db.transaction('setups','readwrite');tx.oncomplete=ok;tx.onabort=no;tx.objectStore('setups').add({name:'Legacy reimport',criteria:'',invalidation:''},[owner,account,'LEGACY REIMPORT']);});}finally{db.close();}
  },scopes[0]);
  const newer=await snapshot(peer);await peer.evaluate(({key,raw})=>localStorage.setItem(key,raw),{key,raw});await peer.reload();await peer.waitForFunction(k=>!localStorage.getItem(k),key);
  assert.deepEqual(await snapshot(peer),newer,'replayed receipt must never erase the same newly written review or setup');
});
test('normal merge, add and logout leave device copies alone',async t=>{
  const p=await desk(t,'local');await seed(p);const baseline=await snapshot(p);
  const receipt=await p.evaluate(text=>fixture.importCsv(text,'merge'),csv(prior[1]).replace(',50,',',75,'));assert.equal(receipt.corrected,1);
  await upload(p,[['B','new']],'append');await p.waitForURL('**/#dashboard');assert.deepEqual(await snapshot(p),baseline);
  await p.evaluate(()=>fixture.signOut());assert.equal(await p.evaluate(()=>localStorage.getItem('cova-auth-session-v1-customer')),null);
  assert.deepEqual(await snapshot(p),baseline);
});
test('saved workspace replace and blocked demo reset never delete the separate device copies',async t=>{
  const p=await desk(t,'saved');await seed(p,true);const baseline=await snapshot(p), ledger=await readLedger(p);
  await reset(p);assert.deepEqual(await readLedger(p),ledger);await p.getByRole('button',{name:'Close CSV import'}).click();
  await upload(p,replacement,'replace');await p.waitForURL('**/#dashboard');assert.deepEqual((await readLedger(p)).trades,parseCsv(csv(...replacement)));
  assert.deepEqual(await snapshot(p),baseline);
});

test('replacement compares the durable old ledger to accepted rows, not the entire uploaded file',async t=>{
  const p=await desk(t,'local');await seed(p);const baseline=await snapshot(p);
  // Simulate a committed device ledger newer than this tab's render. Its review
  // is already seeded under C. Unrelated keys outside the durable ledger stay out.
  const newer=parseCsv(csv(['C','exit-1']))[0];
  await p.evaluate(({key,newer})=>{const old=JSON.parse(localStorage.getItem(key));
    old.trades=old.trades.filter(t=>t.id!==newer.id).concat(newer);localStorage.setItem(key,JSON.stringify(old));
  },{key:ledgerKey,newer});
  const input=[prior[1],...Array.from({length:24},(_,i)=>['A','extra-'+i]),prior[2]];
  await upload(p,input,'replace');await p.waitForURL('**/#dashboard');
  assert.deepEqual((await readLedger(p)).trades,parseCsv(csv(...input.slice(0,25))));
  assert.deepEqual(await snapshot(p),expectSnapshot(baseline,[2,4]),'truncated row and removed durable identity erased; non-ledger key untouched');
});
