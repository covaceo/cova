// Full application with a synthetic provider and a browser transport that never continues a request.
import assert from 'node:assert/strict';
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
const origin = 'http://127.0.0.1:8199'; // Intercepted; no server is started.
const fixture = {
  name:'isolated-delete-confirmation', enforce:'pre',
  load(id) {
    const rel = path.relative(root, id).replaceAll('\\','/');
    if (rel === 'src/lib/supabaseClient.ts') {
      const source = readFileSync(id,'utf8');
      const real = /export function getSupabaseClient\(\) \{[\s\S]*?\n\}/;
      assert.match(source,real);
      return source.replace(real, `export function getSupabaseClient() { return window.qaDemo ? null : {auth:{
        getSession:async()=>({data:{session:window.qaSession}}),
        onAuthStateChange:cb=>{window.qaAuthEvent=cb;return {data:{subscription:{unsubscribe(){}}}}},
        signOut:async()=>{window.qaSignouts++;return {error:null}}
      }}; }`);
    }
    if (rel === 'src/lib/profileRepository.ts') return `export const createProfileRepository=()=>({load:async user_id=>({user_id,username:'qa_delete',avatar_data:null}),save:async()=>{throw Error('not permitted')}});`;
  }
};
const { output } = await build({root,configFile:false,envDir:false,publicDir:false,logLevel:'error',plugins:[fixture,react()],define:{'import.meta.env.VITE_WORKSPACE_SYNC_ENABLED':'"true"'},build:{write:false,reportCompressedSize:false}});
const assets = new Map(output.map(entry=>['/'+entry.fileName, entry.code ?? entry.source]));
const browser = await chromium.launch({channel:process.env.CHROME_PATH ? undefined : 'chrome', executablePath:process.env.CHROME_PATH,headless:true});
async function setup(kind, viewport={width:1280,height:860}) {
  const ctx = await browser.newContext({viewport,reducedMotion:'reduce'});
  const requests = [], native = [], errors = [];
  let waitForReply;
  const holdDelete = () => { let release; waitForReply=new Promise(r=>{release=r}); return release; };
  await ctx.addInitScript(({kind,owner,other})=>{
    if (window !== top) return;
    window.qaDemo=kind==='demo'; window.qaSignouts=0;
    window.qaToken=(sid)=> 'fixture.' + btoa(JSON.stringify({session_id:sid})).replace(/=+$/,'') + '.not-a-signature';
    window.qaSession={user:{id:owner,email:'delete@example.invalid',app_metadata:{plan:'pro'}},access_token:window.qaToken('session-a')};
    localStorage.setItem('cova-auth-session-v1',JSON.stringify({source:window.qaDemo?'local-preview':'supabase',userId:owner,email:'delete@example.invalid',mode:'login',plan:'pro',signedInAt:'2020-01-01T00:00:00Z',providerSessionId:'session-a'}));
    localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
    for(const store of [localStorage,sessionStorage])for(const id of [owner,other])store.setItem('cova-fixture-sentinel:'+id,id);
  },{kind,owner,other});
  await ctx.route('**/*',async route=>{
    const req=route.request(), url=new URL(req.url()), p=url.pathname;
    if (url.origin!==origin) return route.abort();
    if (p.startsWith('/api/')) {
      requests.push({path:p,method:req.method(),auth:req.headers().authorization});
      if(p==='/api/auth/consent' && req.method()==='GET') return route.fulfill({json:{accepted:kind!=='pending'}});
      if(p==='/api/account/delete' && req.method()==='DELETE') {await waitForReply; return route.fulfill({json:{deleted:true}});}
      return route.fulfill({status:404,json:{error:'unavailable in fixture'}});
    }
    const body=assets.get(p==='/'?'/index.html':p);
    if(body!==undefined) return route.fulfill({body:typeof body==='string'?body:Buffer.from(body),contentType:({'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.html':'text/html'})[path.extname(p==='/'?'index.html':p)]||'application/octet-stream'});
    // Serve local product imagery for screenshots, never a network fallback.
    if (/^\/(?:[\w-]+\/)*[\w.-]+\.(svg|png|webp)$/.test(p)) {
      try { return route.fulfill({body:readFileSync(path.join(root,'public',p)),contentType:({'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'})[path.extname(p)]}); } catch { /* Optional image. */ }
    }
    return route.fulfill({status:404,body:''});
  });
  const page=await ctx.newPage(); page.setDefaultTimeout(6000);
  page.on('dialog',async d=>{native.push(d.type());await d.dismiss();});page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/#dashboard');
  let parent;
  if(kind==='footer') {
    await page.getByRole('button',{name:'Toggle menu',exact:true}).click();
    parent=page.locator('#operator-mobile-menu');
  } else if(kind==='pending') {
    parent=page.getByRole('dialog',{name:'Accept Cova terms'});
    await parent.waitFor();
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
  assert.ok(await parent.isVisible(),'parent still open');assert.deepEqual(deletes(f),[]);assert.equal(await page.evaluate(()=>window.qaSignouts),0);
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
  await opener.click();await sheet.waitFor();await retainedConfirm(f);
  const description=await sheet.getAttribute('aria-describedby');
  assert.ok(description);assert.match(await sheet.innerText(),/cannot be undone/i);
  assert.match(await sheet.innerText(),kind==='demo'?/demo account.+this device/is:/Cova account.+broker connections.+access tokens.+this device/is);
  assert.deepEqual(deletes(f),[]);
  const release=f.holdDelete();
  const sent=kind==='demo'?Promise.resolve():page.waitForRequest(r=>new URL(r.url()).pathname==='/api/account/delete');
  if(kind==='regular') await page.evaluate(()=>{window.qaConfirm();window.qaConfirm()});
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
  assert.deepEqual(f.errors,[]);await f.ctx.close();console.log(`PASS ${kind}: explicit single-use authorization and scoped device cleanup`);
}
async function verifyRevocation(kind, change) {
  const f=await setup(kind);await f.opener.click();await f.sheet.waitFor();await retainedConfirm(f);
  await f.page.evaluate(({change,other})=>{
    if(change==='browser-owner') {
      const key='cova-auth-session-v1'; const s=JSON.parse(localStorage.getItem(key));s.userId=other;s.providerSessionId='session-b';localStorage.setItem(key,JSON.stringify(s));
      localStorage.setItem('cova-active-storage-identity-v1',other);
    } else {
      // Same visible owner, new authenticated session; fire the old button in this very task.
      window.qaAuthEvent('SIGNED_IN',{...window.qaSession,access_token:window.qaToken('session-b')});
    }
    window.qaConfirm();
  },{change,other});
  await f.sheet.waitFor({state:'detached'});await f.page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.deepEqual(deletes(f),[],`${kind} ${change}: no deletion under stale authority`);
  assert.equal(await f.page.evaluate(owner=>localStorage.getItem('cova-fixture-sentinel:'+owner),owner),owner);
  assert.deepEqual(f.errors,[]);await f.ctx.close();console.log(`PASS ${kind}: revoke pending decision on ${change}`);
}
try {
  // A new verification timestamp does not mean the member started a new provider session.
  {
    const f=await setup('regular',{width:390,height:844});
    await f.page.evaluate(()=>{const k='cova-auth-session-v1',s=JSON.parse(localStorage.getItem(k));s.signedInAt='2021-01-02T12:00:00Z';localStorage.setItem(k,JSON.stringify(s));});
    await f.opener.click();await f.sheet.waitFor();await f.sheet.getByRole('button',{name:'Keep account'}).click();assert.deepEqual(deletes(f),[]);
    await f.page.route('**/api/account/delete',r=>r.fulfill({status:503,json:{error:'Account deletion could not be completed.'}}));
    await f.opener.click();await f.sheet.getByRole('button',{name:'Delete account',exact:true}).click();
    await f.parent.getByRole('alert').filter({hasText:'Account deletion could not be completed.'}).waitFor();
    assert.deepEqual(f.errors,[]);await f.ctx.close();console.log('PASS stable session across tabs and failure visible inside phone settings');
  }
  await verifyCancel('pending',{width:390,height:844});
  await verifyCancel('regular',{width:1280,height:860});
  await verifyCancel('footer',{width:390,height:844});
  for(const kind of ['regular','pending','demo']) await verifyPositive(kind);
  for(const kind of ['regular','pending','demo']) await verifyRevocation(kind,'browser-owner');
  for(const kind of ['regular','pending']) await verifyRevocation(kind,'same-owner-new-session');
} finally {await browser.close();}
