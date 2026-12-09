// Full application with a synthetic provider and a browser transport that never continues a request.
import assert from 'node:assert/strict';
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const evidence = process.env.DELETE_CONFIRM_EVIDENCE;
if (evidence) mkdirSync(evidence, {recursive:true});
const owner = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const appOrigin = 'https://delete.test'; // Intercepted; no server or provider is contacted.
const isPrivate = kind => ['email','email-same-owner','google'].includes(kind);
const fixture = {
  name:'isolated-delete-confirmation', enforce:'pre',
  load(id) {
    const rel = path.relative(root, id).replaceAll('\\','/');
    if (rel === 'src/lib/supabaseClient.ts') {
      const source = readFileSync(id,'utf8');
      const entry='export function getSupabaseClient() {';
      assert.ok(source.includes(entry));
      // Keep the production facade, coordinator, revisions and subscribers.
      return source.replace(entry, entry + `
        window.qaReplaceSession = session => getSessionOwner().installLocked(session, true);
        if (window.qaDemo) return null;`);
    }
    if (rel === 'src/lib/profileRepository.ts') return `export const createProfileRepository=()=>({load:async user_id=>({user_id,username:'qa_delete',avatar_data:null}),save:async()=>{throw Error('not permitted')}});`;
  }
};
const { output } = await build({root,configFile:false,envDir:false,publicDir:false,logLevel:'error',plugins:[fixture,react()],envPrefix:'DELETE_FIXTURE_UNUSED_',define:Object.fromEntries(Object.entries({VITE_SUPABASE_URL:appOrigin,VITE_SUPABASE_ANON_KEY:'synthetic-key',VITE_WORKSPACE_SYNC_ENABLED:'true',VITE_GOOGLE_AUTH_ENABLED:'true'}).map(([key,value])=>['import.meta.env.'+key,JSON.stringify(value)])),build:{write:false,reportCompressedSize:false}});
const assets = new Map(output.map(entry=>['/'+entry.fileName, entry.code ?? entry.source]));
const browser = await chromium.launch({args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server'],channel:process.env.CHROME_PATH ? undefined : 'chrome', executablePath:process.env.CHROME_PATH,headless:true});
async function setup(kind, viewport={width:1280,height:860}) {
  const origin = kind==='demo' ? 'http://127.0.0.1:8199' : appOrigin;
  const pending = kind==='pending' || kind==='pending-no-receipt' || isPrivate(kind);
  const ctx = await browser.newContext({viewport,reducedMotion:'reduce'});
  const requests = [], native = [], errors = [];
  let waitForReply;
  const holdDelete = () => { let release; waitForReply=new Promise(r=>{release=r}); return release; };
  await ctx.addInitScript(({kind,owner,other})=>{
    if (window !== top) return;
    window.qaDemo=kind==='demo';
    const encode=value=>btoa(JSON.stringify(value)).replace(/=+$/,'').replaceAll('+','-').replaceAll('/','_');
    window.qaToken=(sid,id=owner)=>[encode({alg:'none',typ:'JWT'}),encode({sub:id,session_id:sid,exp:Math.floor(Date.now()/1000)+3600}), 'fixture'].join('.');
    window.qaSession={user:{id:owner,email:'delete@example.invalid',app_metadata:{plan:'pro'}},access_token:window.qaToken('session-a'),refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer'};
    const saved={source:window.qaDemo?'local-preview':'supabase',userId:owner,email:'delete@example.invalid',mode:'login',plan:'pro',signedInAt:'2020-01-01T00:00:00Z',providerSessionId:'session-a'};
    const receipt='cova-auth-session-v1', slot='cova-supabase-auth-v1', pointer='cova-active-storage-identity-v1';
    // Retain an old-build login in its own slot; it must not authorize or be erased by this build.
    const legacyOwner=kind.endsWith('same-owner') ? owner : other;
    const old={...window.qaSession,user:{...window.qaSession.user,id:legacyOwner},access_token:window.qaToken('old-session',legacyOwner)};
    localStorage.setItem(slot,JSON.stringify(old));localStorage.setItem(receipt,JSON.stringify({...saved,source:'supabase',userId:legacyOwner,providerSessionId:'old-session'}));localStorage.setItem(pointer,legacyOwner);
    window.qaLegacy=[slot,receipt,pointer].map(key=>[key,localStorage.getItem(key)]);
    if (kind==='google' || kind.startsWith('email')) {
      // A different accepted login remains installed throughout this private ceremony.
      sessionStorage.setItem('cova-google-require-sign-in-v1','1');
      if(kind==='google') {
        const id=crypto.randomUUID(), identity=other+':old-session';
        const previous={identity,generation:'legacy:'+identity,revision:0};
        sessionStorage.setItem('cova-google-attempt-v1',JSON.stringify({id,mode:'login',section:'dashboard',startedAt:Date.now(),previous}));
        sessionStorage.setItem('cova-google-pkce-'+id+'-code-verifier',JSON.stringify('a'.repeat(48)));
        localStorage.setItem('cova-google-active-v1',id);
      }
    } else if(kind==='legacy') {
      localStorage.setItem(slot,JSON.stringify(window.qaSession));localStorage.setItem(receipt,JSON.stringify(saved));localStorage.setItem(pointer,owner);
    } else {
      localStorage.setItem(slot+'-customer',JSON.stringify(window.qaDemo?null:{...window.qaSession,covaOwner:{generation:'installed-a',identity:owner+':session-a',revision:0}}));
      localStorage.setItem(receipt+'-customer',JSON.stringify(saved));localStorage.setItem(pointer+'-customer',owner);
    }
    localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
    for(const store of [localStorage,sessionStorage])for(const id of [owner,other])store.setItem('cova-fixture-sentinel:'+id,id);
  },{kind,owner,other});
  await ctx.routeWebSocket('**/*',ws=>{errors.push('Unexpected websocket');ws.close();});
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url()), p=url.pathname;
    if (url.origin!==origin) { errors.push('Unexpected external origin: '+url.origin); return route.abort(); }
    if(isPrivate(kind) && p==='/auth/v1/token' && req.method()==='POST' && url.searchParams.get('grant_type')===(kind==='google'?'pkce':'password')) {
      return route.fulfill({json:await page.evaluate(()=>window.qaSession)});
    }
    if(kind==='google' && p==='/auth/v1/user' && req.method()==='GET') return route.fulfill({json:await page.evaluate(()=>window.qaSession.user)});
    if(p.startsWith('/auth/')) { errors.push('Unexpected provider action: '+p); return route.abort(); }
    if (p.startsWith('/api/')) {
      requests.push({path:p,method:req.method(),auth:req.headers().authorization});
      if(p==='/api/auth/consent' && req.method()==='GET') return route.fulfill({json:{accepted:!pending,termsVersion,privacyVersion}});
      if(p==='/api/account/delete' && req.method()==='DELETE') {await waitForReply; return route.fulfill({json:{deleted:true}});}
      return route.fulfill({status:404,json:{error:'unavailable in fixture'}});
    }
    const body=assets.get(p==='/'?'/index.html':p);
    if(body!==undefined) return route.fulfill({headers:{'content-security-policy':"worker-src 'none'"},body:typeof body==='string'?body:Buffer.from(body),contentType:({'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.html':'text/html'})[path.extname(p==='/'?'index.html':p)]||'application/octet-stream'});
    // Serve local product imagery for screenshots, never a network fallback.
    if (/^\/(?:[\w-]+\/)*[\w.-]+\.(svg|png|webp)$/.test(p)) {
      try { return route.fulfill({body:readFileSync(path.join(root,'public',p)),contentType:({'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'})[path.extname(p)]}); } catch { /* Optional image. */ }
    }
    return route.fulfill({status:404,body:''});
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(6000);
  page.on('dialog',async d=>{native.push(d.type());await d.dismiss();});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+(kind==='google'?'/?code=fixture-code':kind.startsWith('email')?'/#overview':'/#dashboard'));
  if(kind.startsWith('email')) {
    await page.getByRole('button',{name:'Sign in',exact:true}).filter({visible:true}).first().click();
    const form=page.getByRole('dialog',{name:'Sign in to Cova'});
    await form.locator('input[type=email]').fill('delete@example.invalid');
    await form.locator('input[type=password]').fill('not-a-real-password');
    await form.locator('button[type=submit]').click();
  }
  let parent;
  if(!pending) await page.locator('[data-workspace-section="dashboard"]').waitFor().catch(async error=>{
    throw Error(`${kind}: workspace did not open; pageErrors=${JSON.stringify(errors)}; requests=${requests.map(r=>r.path)}; status=${await page.locator('[role="status"]').allTextContents()}`,{cause:error});
  });
  if(kind==='footer') {
    await page.getByRole('button',{name:'Toggle menu',exact:true}).click();
    parent=page.locator('#operator-mobile-menu');
  } else if(pending) {
    parent=page.getByRole('dialog',{name:'Accept Cova terms'});
    await parent.waitFor();
    if(kind==='pending-no-receipt') await page.evaluate(()=>localStorage.removeItem('cova-auth-session-v1-customer'));
    const options=parent.locator('details > summary');
    if(await options.count()) await options.click();
  }
  else {
    const toggle=viewport.width<=850?'Toggle menu':'Open workspace menu';
    await page.getByRole('button',{name:toggle,exact:true}).click();
    await page.locator('.cova-profile-trigger:visible').click();await page.getByRole('menuitem',{name:'Settings'}).click();
    parent=page.locator('dialog.cova-settings-dialog[open]');
    await parent.getByRole('tab',{name:'Account',exact:true}).click();await parent.locator('details summary').click();
  }
  const opener=parent.getByRole('button',{name:'Delete account',exact:true});
  const sheet=page.getByRole('alertdialog');
  return {ctx,page,requests,native,errors,opener,parent,sheet,holdDelete};
}
const deletes=f=>f.requests.filter(r=>r.path==='/api/account/delete');
async function verifyCancel(kind,viewport) {
  const f=await setup(kind,viewport),{page,opener,parent,sheet}=f;
  await opener.click(); assert.deepEqual(f.native, [], `${kind}: must not use the browser's confirmation prompt`);
  await sheet.waitFor();assert.ok(await sheet.evaluate(el=>el.matches(':modal')&&!el.closest('[inert],[aria-hidden="true"]')));
  const keep=sheet.getByRole('button',{name:'Keep account',exact:true}), del=sheet.getByRole('button',{name:'Delete account',exact:true});
  const focused=el=>el===document.activeElement;
  assert.ok(await keep.evaluate(focused),'least destructive action focused');
  assert.equal(await keep.evaluate(el=>getComputedStyle(el).outlineStyle),'none','pointer activation does not paint a focus ring');
  const geometry=await sheet.evaluate(el=>{
    const [a,b]=el.querySelectorAll('button'), bounds=el.getBoundingClientRect();
    const hit=button=>{const r=button.getBoundingClientRect();return r.height>=44 && [2,r.width/2,r.width-2].every(dx=>document.elementFromPoint(r.left+dx,r.top+r.height/2)===button);};
    return {neutral:getComputedStyle(a).backgroundColor,red:getComputedStyle(b).backgroundColor,hit:hit(a)&&hit(b),
      fit:bounds.x>=0 && bounds.right<=innerWidth && bounds.y>=0 && bounds.bottom<=innerHeight,
      noExtendedTarget:[a,b].every(button=>['none','normal'].includes(getComputedStyle(button,'::after').content))};
  });
  assert.deepEqual(geometry,{neutral:'rgb(26, 35, 48)',red:'rgb(155, 55, 69)',hit:true,fit:true,noExtendedTarget:true},'canonical CSS keeps the destructive action red and both hit areas isolated');
  if(evidence) await page.screenshot({path:path.join(evidence,`${kind}-${viewport.width}.png`)});
  for(const [key,target] of [['Shift+Tab',del],['Tab',keep],['Tab',del]]) {await page.keyboard.press(key);assert.ok(await target.evaluate(focused),key);}
  assert.deepEqual(await del.evaluate(el=>{const s=getComputedStyle(el);return [s.outlineStyle,s.outlineWidth,s.outlineColor]}),['solid','2px','rgb(184, 188, 193)'],'Tab retains the neutral focus indicator');
  await page.keyboard.press('Escape');await sheet.waitFor({state:'detached'});
  await page.waitForFunction(el=>document.activeElement===el, await opener.elementHandle());
  assert.ok(await parent.isVisible(),'parent still open');assert.deepEqual(deletes(f),[]);assert.ok(await page.evaluate(()=>window.qaLegacy.every(([key,value])=>localStorage.getItem(key)===value)));
  await opener.click();await sheet.waitFor();await page.keyboard.press('Enter');await sheet.waitFor({state:'detached'});assert.deepEqual(deletes(f),[]);
  await opener.click();await sheet.waitFor();await page.mouse.click(1,1);
  assert.ok(await sheet.isVisible(),'backdrop cannot activate the underlying page');assert.deepEqual(deletes(f),[]);
  await sheet.evaluate(el=>el.requestClose());await sheet.waitFor({state:'detached'});
  await page.waitForFunction(el=>document.activeElement===el,await opener.elementHandle()).catch(async error=>{throw new Error(`Platform cancel focus: ${await page.evaluate(()=>document.activeElement?.outerHTML.slice(0,400))}`,{cause:error})});
  assert.ok(await parent.isVisible(),'platform close/back cancels only the confirmation');assert.deepEqual(deletes(f),[]);
  // Browser history navigation is also a cancellation, never an affirmative decision.
  await page.evaluate(()=>history.pushState(null,'',location.href));await opener.click();await sheet.waitFor();await page.goBack();await sheet.waitFor({state:'detached'});
  assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)),[]);
  assert.ok(await page.evaluate(({owner,other})=>[localStorage,sessionStorage].every(s=>[owner,other].every(id=>s.getItem('cova-fixture-sentinel:'+id)===id)),{owner,other}));
  assert.deepEqual(f.errors,[]);await f.ctx.close();console.log(`PASS ${kind} ${viewport.width}: local confirmation, cancel focus, keyboard containment and no mutation`);
}
async function retainedConfirm(f) {
  await f.sheet.getByRole('button',{name:'Delete account',exact:true}).evaluate(button=>{
    const key=Object.keys(button).find(k=>k.startsWith('__reactProps$'));
    window.qaConfirm=button[key].onClick;
  });
}
async function verifyPositive(kind) {
  const f=await setup(kind);const {page,opener,sheet}=f;
  const historyKey='cova-supabase-auth-v1-retired';
  if(kind==='regular') await page.evaluate(({historyKey,owner})=>{
    // An earlier login retired here before another member took the legacy slot.
    localStorage.setItem(historyKey,JSON.stringify({generation:'legacy:'+owner+':previous',natural:''}));
  },{historyKey,owner});
  await opener.click();await sheet.waitFor();await retainedConfirm(f);
  const description=await sheet.getAttribute('aria-describedby');
  assert.ok(description);assert.match(await sheet.innerText(),/cannot be undone/i);
  assert.match(await sheet.innerText(),kind==='demo'?/demo account.+this device/is:/Cova account.+broker connections.+access tokens.+this device/is);
  assert.deepEqual(deletes(f),[]);
  const release=f.holdDelete();
  const sent=kind==='demo'?Promise.resolve():page.waitForRequest(r=>new URL(r.url()).pathname==='/api/account/delete');
  if(kind==='regular') await page.evaluate(()=>{
    const key='cova-auth-session-v1-customer', saved=JSON.parse(localStorage.getItem(key));
    localStorage.setItem(key,JSON.stringify({...saved,signedInAt:'2022-03-04T12:00:00Z'}));
    window.qaConfirm();window.qaConfirm();
  });
  else await sheet.getByRole('button',{name:'Delete account',exact:true}).click();
  await sent;
  if(kind==='regular') {
    await opener.click();assert.equal(await sheet.count(),0,'no second authorization while first deletion is in flight');
  }
  release();
  await page.waitForFunction(owner=>localStorage.getItem('cova-fixture-sentinel:'+owner)===null,owner);
  const markers=await page.evaluate(({owner,other})=>[localStorage,sessionStorage].map(s=>[s.getItem('cova-fixture-sentinel:'+owner),s.getItem('cova-fixture-sentinel:'+other)]),{owner,other});
  assert.deepEqual(markers,[[null,other],[null,other]]);
  const token=await page.evaluate(()=>window.qaSession.access_token);
  assert.deepEqual(deletes(f),kind==='demo'?[]:[{path:'/api/account/delete',method:'DELETE',auth:'Bearer '+token}]);
  if(kind==='regular' || kind==='legacy' || kind.endsWith('same-owner')) {
    const end=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),historyKey);
    assert.match(end?.generation,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i,'confirmed deletion leaves an opaque legacy generation');
    assert.deepEqual(Object.keys(end),['generation']);
  }
  if(kind!=='legacy' && !kind.endsWith('same-owner')) assert.ok(await page.evaluate(()=>window.qaLegacy.every(([key,value])=>localStorage.getItem(key)===value)), 'other installed login is byte-for-byte unchanged');
  const remaining=await page.evaluate(()=>[localStorage.getItem('cova-supabase-auth-v1-customer'),localStorage.getItem('cova-auth-session-v1-customer'),localStorage.getItem('cova-active-storage-identity-v1-customer'),sessionStorage.getItem('cova-google-require-sign-in-v1')]);
  assert.deepEqual(remaining, [kind==='legacy'||isPrivate(kind)?null:'null',null,null,'1']);
  if(kind==='legacy' || kind.endsWith('same-owner')) assert.ok(await page.evaluate(()=>window.qaLegacy.every(([key])=>localStorage.getItem(key)===null)), 'all matching legacy records removed');
  assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)),deletes(f));
  assert.deepEqual(f.errors,[]);await f.ctx.close();console.log(`PASS ${kind}: explicit single-use authorization and scoped device cleanup`);
}
async function verifyRevocation(kind, change) {
  const f=await setup(kind);await f.opener.click();await f.sheet.waitFor();await retainedConfirm(f);
  await f.page.evaluate(({change,other})=>{
    if(change==='browser-owner') {
      const key='cova-auth-session-v1-customer'; const s=JSON.parse(localStorage.getItem(key));s.userId=other;s.providerSessionId='session-b';localStorage.setItem(key,JSON.stringify(s));
      localStorage.setItem('cova-active-storage-identity-v1-customer',other);
    } else if(change==='fresh-sign-in-required') {
      sessionStorage.setItem('cova-google-require-sign-in-v1','1');
    } else if(change==='policy-denied') {
      const key=Object.keys(localStorage).find(key=>key.startsWith('cova.policy.v1/'));
      if(!key) throw Error('fixture has no policy receipt');
      localStorage.setItem(key,'denied');
    } else {
      // Same visible owner, new authenticated session; fire the old button in this very task.
      window.qaReplaceSession({...window.qaSession,access_token:window.qaToken('session-b')});
    }
    window.qaConfirm();
  },{change,other});
  await f.sheet.waitFor({state:'detached'});await f.page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.deepEqual(deletes(f),[],`${kind} ${change}: no deletion under stale authority`);
  assert.equal(await f.page.evaluate(owner=>localStorage.getItem('cova-fixture-sentinel:'+owner),owner),owner);
  assert.deepEqual(f.errors,[]);await f.ctx.close();console.log(`PASS ${kind}: revoke pending decision on ${change}`);
}
async function verifyLateReply(kind) {
  const f=await setup(kind); const {page,opener,sheet}=f;
  await opener.click(); await sheet.waitFor(); const release=f.holdDelete();
  const sent=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/account/delete');
  await sheet.getByRole('button',{name:'Delete account',exact:true}).click(); await sent;
  const expected=await page.evaluate(kind=>{
    const legacy=kind==='google' || kind==='same-owner';
    const key='cova-supabase-auth-v1'+(legacy?'':'-customer');
    const row=JSON.parse(localStorage.getItem(key));
    row.covaOwner={generation:'new-installation',identity:row.user.id+':'+(legacy?'old-session':'session-a'),revision:0};
    localStorage.setItem(key,JSON.stringify(row));
    return [key,localStorage.getItem(key)];
  },kind);
  release(); await page.getByText('Account deleted. The browser identity changed, so its local data was left untouched.',{exact:true}).waitFor({state:'attached'});
  assert.ok(await page.evaluate(([key,value])=>localStorage.getItem(key)===value,expected));
  assert.ok(await page.evaluate(({owner,other})=>[localStorage,sessionStorage].every(store=>[owner,other].every(id=>store.getItem('cova-fixture-sentinel:'+id)===id)),{owner,other}));
  assert.equal(deletes(f).length,1);assert.deepEqual(f.errors,[]);await f.ctx.close();console.log(`PASS ${kind}: delayed confirmation leaves replacement login and data untouched`);
}
try {
  // A new verification timestamp does not mean the member started a new provider session.
  {
    const f=await setup('regular',{width:390,height:844});
    await f.page.evaluate(()=>{const k='cova-auth-session-v1-customer',s=JSON.parse(localStorage.getItem(k));s.signedInAt='2021-01-02T12:00:00Z';localStorage.setItem(k,JSON.stringify(s));});
    await f.opener.click();await f.sheet.waitFor();await f.sheet.getByRole('button',{name:'Keep account'}).click();assert.deepEqual(deletes(f),[]);
    await f.page.route('**/api/account/delete',r=>r.fulfill({status:503,json:{error:'Account deletion could not be completed.'}}));
    await f.opener.click();await f.sheet.getByRole('button',{name:'Delete account',exact:true}).click();
    await f.parent.getByRole('alert').filter({hasText:'Account deletion could not be completed.'}).waitFor();
    assert.deepEqual(f.errors,[]);await f.ctx.close();console.log('PASS stable session across tabs and failure visible inside phone settings');
  }
  await verifyCancel('pending',{width:390,height:844});
  await verifyCancel('regular',{width:1280,height:860});
  await verifyCancel('footer',{width:390,height:844});
  for(const kind of ['regular','pending','pending-no-receipt','demo','legacy','same-owner','google','email','email-same-owner']) await verifyPositive(kind);
  for(const kind of ['regular','pending','demo']) await verifyRevocation(kind,'browser-owner');
  for(const kind of ['regular','pending']) await verifyRevocation(kind,'same-owner-new-session');
  for(const kind of ['regular','pending']) await verifyRevocation(kind,'fresh-sign-in-required');
  await verifyRevocation('regular','policy-denied');
  for(const kind of ['regular','pending','google','same-owner']) await verifyLateReply(kind);
  // If publication storage fails after the server confirmed deletion, revoke
  // this document without attempting an unlocked cleanup of shared records.
  {
    const f=await setup('regular');const {page}=f;
    await f.opener.click();await f.sheet.waitFor();const release=f.holdDelete();
    const sent=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/account/delete');
    await f.sheet.getByRole('button',{name:'Delete account',exact:true}).click();await sent;
    await page.evaluate(()=>{
      const request=navigator.locks.request.bind(navigator.locks);
      navigator.locks.request=(name,...args)=>{
        if(name!=='cova-session-publication-v1') return request(name,...args);
        navigator.locks.request=request; return Promise.reject(Error('Fixture storage unavailable'));
      };
    });
    release();await page.getByText('Account deleted. Browser storage cleanup could not be fully confirmed.',{exact:true}).waitFor({state:'attached'});
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('cova-google-require-sign-in-v1')),'1');
    await page.locator('[data-workspace-section="dashboard"]').waitFor({state:'detached'});
    assert.ok(await page.evaluate(owner=>localStorage.getItem('cova-fixture-sentinel:'+owner)===owner,owner));
    assert.deepEqual(f.errors,[]);await f.ctx.close();console.log('PASS confirmed deletion locks this tab when shared cleanup is unavailable');
  }
} finally {await browser.close();}
