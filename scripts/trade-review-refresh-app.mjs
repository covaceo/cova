// Mounted Journal against synthetic, in-process routes only. No env files or real sessions.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';
import {CURRENT_TERMS_VERSION as termsVersion,CURRENT_PRIVACY_VERSION as privacyVersion} from '../api/_lib/legal-policy.js';
import load from './helpers/load-ts.cjs';
const {defaultRules}=load('src/lib/risk.ts');
const origin='https://refresh.test', slot='cova-supabase-auth-v1-customer';
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const stamp='2026-12-01T00:00:00Z',day=stamp.slice(0,10), id='manual-refresh-0';
const trades=[id,'manual-refresh-1'].map((id,i)=>({id,date:day,market:i?'ES':'NQ',side:'Long',contracts:1,entry:10,exit:11,pnl:1,risk:0,riskStatus:'missing',setup:'',notes:'',manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}}));
const records=[...trades.map(t=>['trade',t.id,'local',t]),['rules','current','all',{rules:defaultRules}]].map(([kind,recordId,accountId,payload])=>({kind,recordId,accountId,payload,schemaVersion:1,revision:1,createdAt:stamp,updatedAt:stamp,deletedAt:null}));

const blank={saw:'',did:'',change:'',images:[]};
const observe={name:'observe-actual-review-auth',enforce:'pre',load(path){
  if(!path.replaceAll('\\','/').endsWith('/src/App.tsx'))return;
  const src=readFileSync(path,'utf8').replaceAll('\r',''),mark='  return (\n    <BillingProvider';assert(src.includes(mark));
  return src.replace(mark,`  window.probe={reviewFor, selectTradeAccount, workspaceSync, getSessionOwner, withSessionStore, unrelatedRender:()=>flushSync(()=>setStatus(s=>s+'.')), generation:authGenerationRef.current,
    accepted:()=>!!providerSessionRef.current && activeProviderUserIdRef.current===providerSessionRef.current.user.id && workspaceIdentityCurrent(),
    subscribe:fn=>getSupabaseClient().auth.onAuthStateChange(fn)};\n`+mark);
}};
const {output}=await build({configFile:false,envDir:false,envPrefix:'OFFLINE_ONLY_',publicDir:false,logLevel:'error',plugins:[observe,react()],
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),'import.meta.env.VITE_SUPABASE_ANON_KEY':'"sb_publishable_synthetic"','import.meta.env.VITE_WORKSPACE_SYNC_ENABLED':'"true"'},build:{write:false}});
const assets=new Map(output.map(f=>['/'+f.fileName,f.code??f.source]));
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
function session(n,userId=owner){
  const exp=Math.floor(Date.now()/1000)+3600, enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
  return {user:{id:userId,email:'fixture@example.invalid'},access_token:[enc({alg:'none'}),enc({sub:userId,role:'authenticated',session_id:sid,exp,n}),'eA'].join('.'),refresh_token:'synthetic-'+n,token_type:'bearer',expires_at:exp,expires_in:3600};
}
const deferred=()=>{let resolve;const promise=new Promise(ok=>resolve=ok);return {promise,resolve}};
async function fixture(local=false,seedTrades=trades){
  const ctx=await browser.newContext(),page=await ctx.newPage();page.setDefaultTimeout(7000);
  const errors=[],writes=[],rows=new Map(),gates=new Map(),setups=[],assignments=[],ledger=structuredClone(records);let exchanges=0,installed=session(0);
  const gate=kind=>{
    const seen=deferred(),release=deferred();gates.set(kind,{seen,release});
    const timeout=setTimeout(()=>seen.resolve(false),10000);
    return {seen:seen.promise.then(ok=>{clearTimeout(timeout);assert.notEqual(ok,false,`Missing fixture request: ${kind}`)}),release:release.resolve};
  };
  const pause=async kind=>{const g=gates.get(kind);if(g){gates.delete(kind);g.seen.resolve();await g.release.promise}};
  page.on('pageerror',e=>errors.push(String(e)));await ctx.routeWebSocket('**/*',ws=>ws.close());
  await ctx.addInitScript(({slot,installed,owner,sid,stamp,trades,defaultRules,local})=>{
    if(window!==top)return;
    localStorage.setItem(slot,JSON.stringify({...installed,covaOwner:{generation:'installed',identity:owner+':'+sid,revision:0}}));
    localStorage.setItem('cova-auth-session-v1-customer',JSON.stringify({source:'supabase',email:installed.user.email,userId:owner,providerSessionId:sid,plan:'free',signedInAt:stamp}));
    localStorage.setItem('cova-active-storage-identity-v1-customer',owner);
    localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({trades,rules:defaultRules,tradeAccount:'all'}));
    if(local)localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
  },{slot,installed,owner,sid,stamp,trades:seedTrades,defaultRules,local});
  await ctx.route('**/*',async route=>{try{
    const req=route.request(),u=new URL(req.url());assert.equal(u.origin,origin);const p=u.pathname;
    if(p==='/auth/v1/token'){
      assert.equal(u.searchParams.get('grant_type'),'refresh_token');assert.equal(req.postDataJSON().refresh_token,installed.refresh_token);
      installed=session(++exchanges);return route.fulfill({json:installed});
    }
    if(p==='/api/auth/consent'){await pause('consent');return route.fulfill({json:{accepted:true,termsVersion,privacyVersion}})}
    if(p==='/api/workspace' && req.method()==='GET')return route.fulfill({json:{owner,consent:true,pendingWrite:null,revision:ledger[0].revision,chunk:Buffer.from(ledger.map(r=>JSON.stringify(r)).join('\n')+'\n').toString('base64'),next:null}});
    if(p==='/api/workspace' && req.method()==='POST'){
      assert.equal(req.headers().authorization,'Bearer '+installed.access_token);
      const {operationId,records:changes}=req.postDataJSON();assignments.push(...changes);
      assert.equal(changes.length,1);assert.equal(changes[0].recordId,id);assert.equal(changes[0].expectedRevision,ledger[0].revision);
      ledger[0]={...ledger[0],payload:changes[0].payload,revision:ledger[0].revision+1};
      return route.fulfill({json:{owner,operationId,records:[ledger[0]]}});
    }
    if(p==='/rest/v1/rpc/cova_trade_setup_list')return route.fulfill({json:setups});
    if(p==='/rest/v1/rpc/cova_trade_setup_create'){
      assert.equal(req.headers().authorization,'Bearer '+installed.access_token);
      const {p_account,p_trade,p_setup}=req.postDataJSON();assert.equal(p_account,'local');assert.equal(p_trade,id);
      setups.push(p_setup);await pause('create');return route.fulfill({json:p_setup});
    }
    if(p==='/rest/v1/rpc/cova_trade_review_read'||p==='/rest/v1/rpc/cova_trade_review_save'){
      assert.equal(req.headers().authorization,'Bearer '+installed.access_token);
      const {p_account,p_trade,p_review,p_expected}=req.postDataJSON();assert.equal(p_account,'local');assert(trades.some(t=>t.id===p_trade));
      const value=rows.get(p_trade)??{revision:0,review:blank};
      if(p.endsWith('_read')){await pause('read');return route.fulfill({json:value})}
      writes.push({token:installed.access_token,review:p_review,expected:p_expected});
      await pause('save'); // Request reached the service before rotation; its reply may arrive later.
      if(p_expected!==value.revision)return route.fulfill({status:409,body:''});
      const next={revision:value.revision+1,review:p_review};rows.set(p_trade,next);return route.fulfill({json:next});
    }
    const path=p==='/'?'/index.html':p,body=assets.get(path);
    return body===undefined?route.fulfill({status:404,body:''}):route.fulfill({headers:{'content-security-policy':"worker-src 'none'"},body:typeof body==='string'?body:Buffer.from(body),contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2'})[extname(path)]??'application/octet-stream'});
  }catch(e){errors.push(String(e));await route.abort()}});
  const policy=gate('consent');await page.goto(origin+'/#journal');await policy.seen;
  assert.deepEqual(await page.evaluate(id=>[!!window.probe,probe.accepted(),!!probe.reviewFor(id)],id),[true,false,false],'mounted App must not issue a grant during initial policy validation');policy.release();
  await page.waitForFunction(({id,local})=>window.probe?.accepted() && probe.reviewFor(id)?.mode===(local?'local':'cloud'),{id,local});
  await page.evaluate(()=>{window.authEvents=[];probe.subscribe(event=>authEvents.push(event))});
  await page.waitForFunction(()=>authEvents.includes('INITIAL_SESSION'));
  await page.getByLabel('Session date',{exact:true}).fill(day);await page.locator(`[data-journal-id="${id}"]`).click();
  const launch=page.getByRole('button',{name:'Add chart',exact:true});await launch.waitFor();
  async function rotate(paused=false){
    const before=await page.evaluate(({id,slot,paused})=>{
      const row=JSON.parse(localStorage.getItem(slot));row.expires_at=Math.floor(Date.now()/1000)+45;localStorage.setItem(slot,JSON.stringify(row));
      if(!paused){window.retired=probe.reviewFor(id);if(!retired?.current())throw Error('expected current grant')}
      const generation=probe.generation,revision=row.covaOwner.revision;
      // At publication (before the queued auth subscriber or React can render), actually try the retired action.
      const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){set.call(this,k,v);
        if(this===localStorage && k===slot && JSON.parse(v).covaOwner.revision===revision+1){
          Storage.prototype.setItem=set;window.wasRetired=!retired.current();window.attempt=retired.save(0,{saw:'retired writer',did:'',change:'',images:[]}).then(()=>false,()=>true);
          window.oldClick?.();probe.unrelatedRender();
        }};
      return probe.getSessionOwner().read().then(r=>{if(r.error||!r.data.session)throw Error('synthetic refresh failed');return {generation,revision,login:row.covaOwner.generation}});
    },{id,slot,paused});
    await page.waitForFunction(({before,id,paused})=>probe.generation>before.generation && authEvents.includes('TOKEN_REFRESHED') && probe.accepted() && (paused ? probe.workspaceSync.phase==='error' : probe.reviewFor(id)?.current()),{before,id,paused});
    assert.deepEqual(await page.evaluate(async({slot})=>[wasRetired,await attempt,retired.current(),JSON.parse(localStorage.getItem(slot)).covaOwner],{slot}),[true,true,false,{generation:before.login,identity:owner+':'+sid,revision:before.revision+1}]);
    assert.equal(exchanges,before.revision+1);
  }
  return {ctx,page,writes,rows,gate,rotate,launch,setups,assignments,check:()=>assert.deepEqual(errors,[])};
}
const saw='Unsaved rotation fixture',did='Waited for confirmation',change='Use a smaller entry';
async function edit(f,holdImage=false){
  const p=f.page;await f.launch.click();if(p.viewportSize().width<=650)await p.getByRole('button',{name:'Edit review'}).click();
  await p.getByLabel('What I saw',{exact:true}).fill(saw);await p.getByLabel('What I did',{exact:true}).fill(did);await p.getByLabel('What I’d change',{exact:true}).fill(change);
  const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=37;c.height=19;const g=c.getContext('2d');g.fillStyle='#e97';g.fillRect(3,4,18,10);return c.toDataURL().split(',')[1]});
  if(holdImage)await p.evaluate(()=>{const decode=window.createImageBitmap;window.createImageBitmap=async(...args)=>{await new Promise(ok=>window.releaseImage=ok);return decode(...args)}});
  await p.getByLabel('Screenshot files').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  if(holdImage){await p.waitForFunction(()=>typeof releaseImage==='function');return}
  await p.locator('.tj-thumb img').waitFor();
  return p.locator('.tj-thumb img').getAttribute('src');
}
async function assertDraft(p,image){
  const state=await p.evaluate(()=>({values:[...document.querySelectorAll('.tj-prompts textarea')].map(t=>t.value),image:document.querySelector('.tj-thumb img')?.src??null}));
  assert.deepEqual(state.values,[saw,did,change],'same-login rotation must keep the mounted debrief');assert.equal(state.image,image,'same prepared JPEG');
}
const setup={name:'Renewal retest',criteria:'Hold the level\nWait for the close',invalidation:'Break below the low'};
async function enterSetup(p){
  const add=p.getByRole('button',{name:'Create new',exact:true});
  await add.evaluate(button=>{window.oldOpen=button[Object.keys(button).find(k=>k.startsWith('__reactProps$'))].onClick});
  await add.click();
  await p.getByLabel('Setup name').fill(setup.name);
  await p.getByLabel('Entry criteria').fill(setup.criteria);
  await p.getByLabel('Invalidation').fill(setup.invalidation);
  await p.locator('.tj-setup-dialog form').evaluate(form=>{
    window.originalForm=form;
    const submit=form[Object.keys(form).find(k=>k.startsWith('__reactProps$'))].onSubmit;
    window.oldClick=()=>submit({preventDefault(){}});
  });
}
async function assertSetup(p){
  assert.deepEqual(await p.locator('.tj-setup-dialog:modal :is(input,textarea)').evaluateAll(xs=>xs.map(x=>x.value)),
    [setup.name,setup.criteria,setup.invalidation],'same installed login must keep all Create setup fields');
  assert.equal(await p.evaluate(()=>originalForm===document.querySelector('.tj-setup-dialog form')),true);
}
async function assertRetiredSetup(p){
  await p.locator('.tj-setup-dialog').waitFor({state:'detached'});
  await p.evaluate(()=>{oldClick();oldOpen()});
  assert.equal(await p.evaluate(()=>originalForm.isConnected),false);
  await p.getByRole('button',{name:'Create new',exact:true}).click();
  assert.deepEqual(await p.locator('.tj-setup-dialog:modal :is(input,textarea)').evaluateAll(xs=>xs.map(x=>x.value)),['','','']);
}
try{
  for(const local of [false,true]){
    const f=await fixture(local),p=f.page;
    if(local)await p.setViewportSize({width:390,height:844});
    await f.launch.click();await enterSetup(p);await assertSetup(p);
    await f.rotate();await assertSetup(p);
    await p.evaluate(()=>oldClick());
    const library=()=>p.evaluate(id=>probe.reviewFor(id).setups.list(),id);
    assert.deepEqual(await library(),[],'retained submit cannot create with a renewed grant');
    await p.evaluate(()=>oldOpen());
    await assertSetup(p);
    await p.getByRole('button',{name:'Create & apply'}).click();
    await p.locator('.tj-setup-dialog').waitFor({state:'detached'});
    if(!local){
      await p.waitForFunction(({owner,id,name})=>probe.workspaceSync.phase==='saved' && JSON.parse(localStorage.getItem('cova-workspace-cache-v2:'+owner)).records.some(r=>r.recordId===id && r.payload.setup===name),{owner,id,name:setup.name});
    }
    assert.deepEqual(await library(),[setup]);assert.deepEqual(f.setups,local?[]:[setup]);
    assert.deepEqual(f.assignments.map(r=>[r.recordId,r.accountId,r.expectedRevision,r.payload.setup]),local?[]:[[id,'local',1,setup.name]]);
    assert.deepEqual(await p.evaluate(owner=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+owner)).trades.map(t=>t.setup),owner),[setup.name,'']);
    f.check();await f.ctx.close();console.log('PASS mounted Create setup survives renewal; only fresh submission creates and applies:',local?'device':'account');
  }
  {
    const f=await fixture(),p=f.page;await f.launch.click();await enterSetup(p);
    const creating=f.gate('create');await p.getByRole('button',{name:'Create & apply'}).click();await creating.seen;
    await f.rotate();creating.release();
    await p.locator('.tj-setup-dialog [role="alert"]').waitFor();await assertSetup(p);
    assert.deepEqual(f.setups,[setup],'no automatic replay');assert.deepEqual(f.assignments,[]);
    assert.deepEqual(await p.evaluate(owner=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+owner)).trades.map(t=>t.setup),owner),['','']);
    // Simulate a parent selection change while the native child modal is open.
    await p.locator('select[aria-label="Trade to review"]').selectOption(trades[1].id,{force:true});await assertRetiredSetup(p);
    assert.deepEqual(f.setups,[setup]);assert.deepEqual(f.assignments,[]);
    f.check();await f.ctx.close();console.log('PASS delayed Create reply cannot apply or retry; switching trades discards the form');
  }
  {
    const account='Manual:cccccccc-cccc-4ccc-8ccc-cccccccccccc',other={...trades[1],manual:{...trades[1].manual,accountKey:account}};
    const f=await fixture(true,[trades[0],other]),p=f.page;await f.launch.click();await enterSetup(p);await f.rotate();
    p.once('dialog',d=>d.dismiss());await p.evaluate(account=>probe.selectTradeAccount(account),account);await assertSetup(p);
    p.once('dialog',d=>d.accept());await p.evaluate(account=>probe.selectTradeAccount(account),account);
    await p.getByLabel('Session date',{exact:true}).fill(day);await p.locator(`[data-journal-id="${other.id}"]`).click();await f.launch.click();
    await assertRetiredSetup(p);assert.deepEqual(await p.evaluate(id=>probe.reviewFor(id).setups.list(),other.id),[]);
    f.check();await f.ctx.close();console.log('PASS changing trading accounts still requires discard and starts with a blank form');
  }
  {
    const f=await fixture(),p=f.page;await f.launch.click();await enterSetup(p);
    await p.evaluate(({id,owner})=>{window.retired=probe.reviewFor(id);window.dispatchEvent(new StorageEvent('storage',{key:'cova-account-name:'+owner,storageArea:localStorage}))},{id,owner});
    await p.waitForFunction(()=>probe.workspaceSync.phase==='error');await f.rotate(true);await assertSetup(p);
    await p.getByRole('button',{name:'Create & apply'}).click();await assertSetup(p);
    await p.evaluate(()=>probe.workspaceSync.browserOnly());await assertRetiredSetup(p);
    assert.deepEqual(f.setups,[]);assert.deepEqual(f.assignments,[]);
    f.check();await f.ctx.close();console.log('PASS paused cloud setup cannot write; storage mode change discards it');
  }
  for(const local of [false,true]){
    const f=await fixture(local),p=f.page;
    if(local)await p.setViewportSize({width:390,height:844});
    // Detect copying an unsaved debrief or prepared JPEG out of the editor.
    await p.evaluate(saw=>{
      window.spills=[];for(const [name,proto,method] of [
        ['web storage',Storage.prototype,'setItem'],['IndexedDB',IDBObjectStore.prototype,'put'],
        ['IndexedDB',IDBObjectStore.prototype,'add'],['broadcast',BroadcastChannel.prototype,'postMessage']
      ]){const fn=proto[method];proto[method]=function(...args){const s=JSON.stringify(args);if(s.includes(saw)||s.includes('data:image/jpeg;base64,'))spills.push(name);return fn.apply(this,args)}}
    },saw);
    const image=await edit(f);assert.match(image,/^data:image\/jpeg;base64,/);
    await p.evaluate(()=>{const b=document.querySelector('.tj-save');window.originalEditor=b.closest('.tj-editor');window.oldClick=b[Object.keys(b).find(k=>k.startsWith('__reactProps$'))].onClick});
    await f.rotate();await assertDraft(p,image);assert.equal(await p.evaluate(()=>originalEditor===document.querySelector('.tj-editor')),true);
    await p.evaluate(()=>oldClick());assert.equal(f.writes.length,0);
    assert.equal((await p.evaluate(id=>probe.reviewFor(id).read(),id)).revision,0,'retained UI callback must not borrow a new capability');
    assert.deepEqual(await p.evaluate(()=>spills),[],'no automatic backup to another channel');
    await p.getByRole('button',{name:'Save review',exact:true}).click();await p.locator('.tj-footer').getByText(local?'Saved on this device':'Saved to your account',{exact:true}).waitFor();
    if(local)await p.locator('.tj-read-notes').getByText(saw,{exact:true}).waitFor();
    const saved=await p.evaluate(id=>probe.reviewFor(id).read(),id);assert.equal(saved.revision,1);assert.deepEqual([saved.review.saw,saved.review.did,saved.review.change],[saw,did,change]);assert.equal(saved.review.images[0].data,image);assert.equal(f.writes.length,local?0:1);
    f.check();await f.ctx.close();console.log('PASS actual TOKEN_REFRESHED, same-task retired grant, retained button and fresh save:',local?'device':'account');
  }
  {
    const f=await fixture(),p=f.page,read=f.gate('read');await f.launch.click();await read.seen;
    await f.rotate();read.release();await p.getByLabel('What I saw',{exact:true}).waitFor();
    assert.equal(await p.getByLabel('What I saw',{exact:true}).inputValue(),'');assert.equal(f.writes.length,0);f.check();await f.ctx.close();console.log('PASS refresh during initial review read reacquires it');
  }
  {
    const f=await fixture(),p=f.page;await edit(f,true);await f.rotate();await p.evaluate(()=>releaseImage());
    await p.locator('.tj-thumb img').waitFor();assert.match(await p.locator('.tj-thumb img').getAttribute('src'),/^data:image\/jpeg/);assert.equal(f.writes.length,0);f.check();await f.ctx.close();console.log('PASS file selected before refresh finishes preparing in the same editor');
  }
  {
    const f=await fixture(),p=f.page,image=await edit(f),saving=f.gate('save');
    await p.getByRole('button',{name:'Save review',exact:true}).click();await saving.seen;await f.rotate();saving.release();
    await p.locator('.tj-dialog').getByRole('alert').filter({hasText:/could not confirm/i}).waitFor();await assertDraft(p,image);
    assert.equal(f.rows.get(id).revision,1,'the already-dispatched write did commit');assert.equal(f.writes.length,1,'no automatic retry');
    assert.equal(await p.locator('.tj-footer').getByText('Saved to your account').count(),0,'retired completion cannot acknowledge');
    await p.getByRole('button',{name:'Save review',exact:true}).click();await p.getByText(/A newer review exists/).waitFor();
    assert.deepEqual(f.writes.map(x=>x.expected),[0,0],'stale result never advanced the editor revision');
    p.once('dialog',dialog=>dialog.accept());await p.getByRole('button',{name:'Reload saved review'}).click();await p.locator('.tj-footer').getByText('Saved review',{exact:true}).waitFor();await assertDraft(p,image);
    f.check();await f.ctx.close();console.log('PASS delayed save reply: no false success/retry, CAS preserved, explicit reload confirms actual result');
  }
  for(const boundary of ['storage mode','trade','signed out','replacement login','different owner']){
    const local=!['storage mode','trade'].includes(boundary),f=await fixture(local),p=f.page;await edit(f);
    if(local)await enterSetup(p);
    await p.evaluate(id=>{window.retired=probe.reviewFor(id)},id);
    if(boundary==='trade'){
      p.once('dialog',d=>d.accept());await p.getByLabel('Trade to review').selectOption(trades[1].id);
    }else if(boundary==='storage mode')await p.evaluate(()=>probe.workspaceSync.browserOnly());
    else{
      const next=session(7,boundary==='different owner'?'dddddddd-dddd-4ddd-8ddd-dddddddddddd':owner);
      const denied=await p.evaluate(async({boundary,next,sid,trades,defaultRules,stamp})=>probe.withSessionStore(async()=>{
        const c=probe.getSessionOwner();if(boundary==='signed out')c.removeLocked(c.peek());
        else{
          const o=next.user.id;localStorage.setItem('cova-auth-session-v1-customer',JSON.stringify({source:'supabase',userId:o,providerSessionId:sid,email:next.user.email,signedInAt:stamp,plan:'free'}));
          localStorage.setItem('cova-react-risk-os-v2:'+o,JSON.stringify({trades,rules:defaultRules,tradeAccount:'all'}));localStorage.setItem('cova-workspace-mode-v2:'+o,'local');
          c.installLocked(next,true);
        }
        return !retired.current() && await retired.save(0,{saw:'retired',did:'',change:'',images:[]}).then(()=>false,()=>true);
      }),{boundary,next,sid,trades,defaultRules,stamp});assert.equal(denied,true);
      if(boundary==='signed out')await p.getByRole('heading',{name:'Journal',exact:true}).waitFor({state:'hidden'});
      else{
        await p.waitForFunction(({id,userId})=>authEvents.includes('SIGNED_IN') && probe.accepted() && probe.getSessionOwner().peek()?.user.id===userId && !!probe.reviewFor(id)?.current(),{id,userId:next.user.id});
        if(!await p.locator('.tj-dialog[open]').count()){
          await p.getByLabel('Session date',{exact:true}).fill(day);await p.locator(`[data-journal-id="${id}"]`).click();await f.launch.click();
        }
      }
    }
    assert.equal(await p.evaluate(()=>retired.current()),false);
    if(local){
      assert.equal(await p.locator('.tj-setup-dialog').count(),0);
      if(boundary!=='signed out')await assertRetiredSetup(p);
    }
    if(boundary==='signed out')assert.equal(await p.locator('.tj-editor').count(),0);
    else{
      await p.getByLabel('What I saw',{exact:true}).waitFor();assert.deepEqual(await p.locator('.tj-prompts textarea').evaluateAll(xs=>xs.map(x=>x.value)),['','','']);
      assert.equal(await p.locator('.tj-thumb img').count(),0);assert.equal(await p.locator('.tj-save').isDisabled(),true);
    }
    assert.equal(f.writes.length,0);f.check();await f.ctx.close();console.log('PASS retired editor discarded:',boundary);
  }
  {
    const f=await fixture(),p=f.page,image=await edit(f);
    await p.evaluate(({id,owner})=>{window.retired=probe.reviewFor(id);window.dispatchEvent(new StorageEvent('storage',{key:'cova-account-name:'+owner,storageArea:localStorage}))},{id,owner});
    await p.waitForFunction(()=>probe.workspaceSync.phase==='error');await assertDraft(p,image);
    await f.rotate(true);await assertDraft(p,image);assert.equal(await p.evaluate(id=>!!probe.reviewFor(id)?.current(),id),false);assert.equal(f.writes.length,0);
    f.check();await f.ctx.close();console.log('PASS rotation while cloud edits are paused preserves draft without restoring write authority');
  }
}finally{await browser.close()}
