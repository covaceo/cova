// Offline only: independent browser contexts, real IndexedDB, no hosted services.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import { build } from 'vite';
import { exactSizeJpeg } from './trade-review-db-jpeg-fixture.mjs';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';

const entry = 'src/lib/tradeReviewStore.ts', origin = 'https://review.test';
assert.ok(existsSync(entry), 'trade review store is implemented');
const out=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',
  define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('sb_publishable_offline_test')},
  build:{write:false,lib:{entry,name:'reviews',formats:['iife']},minify:false}});
const bundle=(Array.isArray(out)?out[0]:out).output.find(x=>x.type==='chunk').code;
const browser = await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
const owner='11111111-1111-4111-8111-111111111111', account='Tradovate:17', trade='execution:23';
const text = saw => ({saw,did:'',change:'',images:[]});
const unexpected=[], rpcCalls=[], database=new Map(); let failRpc=false, gate=null, observeRequest=null, corrupt=false;
const enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const jwt=(sub,sid,role='authenticated')=>[enc({alg:'none'}),enc({sub,session_id:sid,role}),'fixture'].join('.');
async function respond(r){
  const req=r.request(),name=new URL(req.url()).pathname.split('/').pop();
  const body=req.postDataJSON(), bearer=req.headers().authorization?.slice(7)||'';
  const claims=JSON.parse(Buffer.from(bearer.split('.')[1],'base64url').toString());
  assert.equal(req.method(),'POST');assert.equal(req.headers().apikey,'sb_publishable_offline_test');
  assert.equal(claims.role,'authenticated');assert.equal(body.p_account,account);assert.equal(body.p_trade,trade);
  const save=name==='cova_trade_review_save';assert.deepEqual(Object.keys(body).sort(),save?['p_account','p_expected','p_review','p_trade']:['p_account','p_trade']);
  rpcCalls.push({name,owner:claims.sub,sid:claims.session_id});observeRequest?.(); if(gate)await gate;
  if(failRpc)return r.fulfill({status:503,json:{error:'offline'}});
  if(corrupt)return r.fulfill({json:{revision:1,review:{saw:'x'}}});
  const key=JSON.stringify([claims.sub,body.p_account,body.p_trade]);let result=database.get(key)||{revision:0,review:text('')};
  if(save){if(result.revision!==body.p_expected)return r.fulfill({status:409,json:{code:'PT409'}});result={revision:result.revision+7,review:body.p_review};database.set(key,result)}
  return r.fulfill({json:result});
}
async function pageFor(ctx) {
  const page=await ctx.newPage(); await page.goto(origin); await page.waitForFunction(()=>!!window.reviews);
  return page;
}
async function device() {
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*', async r=>{
    const url=r.request().url();
    if(url===origin+'/') return r.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><script src="/store.js"></script>'});
    if(url===origin+'/store.js') return r.fulfill({contentType:'application/javascript',body:bundle});
    if ([origin+'/rest/v1/rpc/cova_trade_review_read', origin+'/rest/v1/rpc/cova_trade_review_save'].includes(url)) return respond(r);
    unexpected.push(url); return r.abort();
  });
  await ctx.addInitScript(({owner,account,trade})=>{
    window.scope={owner,account,trade,mode:'local'};
    window.access=(over={})=>reviews.createTradeReviewAccess({...scope,current:()=>true,...over});
  },{owner,account,trade});
  return {ctx,page:await pageFor(ctx)};
}
try {
  const {ctx,page}=await device();
  assert.deepEqual(await page.evaluate(()=>access().read()),{revision:0,review:text('')});
  assert.deepEqual(await page.evaluate(review=>access().save(0,review),text('pullback')),{revision:1,review:text('pullback')});
  await page.reload(); assert.deepEqual(await page.evaluate(()=>access().read()),{revision:1,review:text('pullback')});
  console.log('PASS native IndexedDB commit and reload');
  for(const other of [{owner:'owner:two'},{account:'Tradovate:18'},{trade:'execution:24'}])
    assert.equal((await page.evaluate(s=>access(s).read(),other)).revision,0);
  const peer=await pageFor(ctx);
  const race=await Promise.allSettled([page,peer].map((doc,i)=>doc.evaluate(review=>access().save(1,review),text(`tab${i}`))));
  assert.deepEqual(race.map(x=>x.status).sort(),['fulfilled','rejected']);
  assert.equal((await page.evaluate(()=>access().read())).revision,2);
  assert.equal(await page.evaluate(()=>localStorage.length),0);
  console.log('PASS owner/account/trade isolation and simultaneous same-revision writers across tabs');
  // Capacity is global to this browser, not reset by opening a new owner or tab.
  await page.evaluate(async()=>{
    const db=await new Promise(ok=>{const r=indexedDB.open('cova-private-trade-reviews-v1');r.onsuccess=()=>ok(r.result)});
    const tx=db.transaction('reviews','readwrite');
    for(let i=0;i<255;i++) tx.objectStore('reviews').put({revision:1,review:{saw:'',did:'',change:'',images:[]},bytes:128},['capacity','local',String(i)]);
    await new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=no}); db.close();
  });
  await assert.rejects(page.evaluate(review=>access({trade:'one-too-many'}).save(0,review),text('full')), /limit|space/i);
  await page.evaluate(review=>access().save(2,review),text('can edit existing'));
  await page.evaluate(()=>reviews.deleteLocalTradeReviews('capacity'));
  const stale=await page.evaluate(async(review)=>{let live=true;const store=access({current:()=>live});const pending=store.save(3,review);live=false;try{await pending;return false}catch{return true}},text('stale'));
  assert.equal(stale,true);assert.equal((await page.evaluate(()=>access().read())).review.saw,'can edit existing');
  for (const trade of ['trade-a','trade-b']) await page.evaluate(({trade,r})=>access({trade}).save(0,r),{trade,r:text('kept')});
  await page.evaluate(async()=>{await reviews.deleteLocalTradeReviews(scope.owner,scope.account,'trade-a')});
  assert.equal((await page.evaluate(()=>access({trade:'trade-a'}).read())).revision,0);
  assert((await page.evaluate(()=>access({trade:'trade-b'}).read())).revision>0);
  await page.evaluate(review=>access({account:'local'}).save(0,review),text('other account'));
  await page.evaluate(()=>reviews.deleteLocalTradeReviews(scope.owner,scope.account));
  assert.equal((await page.evaluate(()=>access().read())).revision,0);
  assert((await page.evaluate(()=>access({account:'local'}).read())).revision>0);
  console.log('PASS browser-wide capacity, update at limit, revoked in-flight write and exact cleanup');
  for (const kind of ['image/png','image/jpeg','image/webp']) {
    const rendered=await page.evaluate(async kind=>{
      const c=document.createElement('canvas'); c.width=2800;c.height=1100;
      const g=c.getContext('2d');g.fillStyle='#222';g.fillRect(0,0,c.width,c.height);g.fillStyle='white';g.font='42px sans-serif';g.fillText('SYNTHETIC CHART 104.25',100,500);
      const blob=await new Promise(ok=>c.toBlob(ok,kind));const image=await reviews.prepareTradeImage(new File([blob],'private-name', {type:kind})).catch(async e=>{throw Error(kind+' fixture ('+blob.size+' bytes, header '+Array.from(new Uint8Array(await blob.slice(0,40).arrayBuffer())).join(',')+'): '+e.message)});
      const file=await (await fetch(image.data)).blob(); const decoded=await createImageBitmap(file);
      const result={id:image.id,w:decoded.width,h:decoded.height,size:file.size,type:file.type};decoded.close();window.prepared=image;return result;
    },kind);
    assert.match(rendered.id,/^[\da-f-]{36}$/i);assert.equal(rendered.type,'image/jpeg');assert(rendered.w>=1400&&rendered.w<=1920);assert(Math.abs(rendered.w/rendered.h-28/11)<0.01); assert(rendered.size<=350*1024);
  }
  for(const [kind,payload] of [['image/svg+xml','<svg/>'],['image/png','<svg/>'],['image/jpeg','fake'],['image/gif','GIF89a']])
    await assert.rejects(page.evaluate(([type,b])=>reviews.prepareTradeImage(new File([b],'x',{type})),[kind,payload]));
  const cases=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
    const png=new Uint8Array(await(await new Promise(ok=>canvas.toBlob(ok))).arrayBuffer());
    new DataView(png.buffer).setUint32(16,200000);let decodes=0;
    const original=createImageBitmap;window.createImageBitmap=(...args)=>{decodes++;return original(...args)};
    try {for (const b of [png, new Uint8Array(12*1024*1024+1)]) {try {await reviews.prepareTradeImage(new File([b],'input',{type:'image/png'})); return false} catch {}}
      return decodes===0;
    } finally {window.createImageBitmap=original}
  }); assert.equal(cases,true);
  console.log('PASS PNG/JPEG/WebP chart decoding, proportionate JPEG resize, size/type rejection before bitmap allocation');
  const checked=await page.evaluate(async()=>{
    const b={saw:'',did:'',change:'',images:[]}, a=access(),im=window.prepared;
    const ok=await a.save(0,{...b,saw:'s'.repeat(1200),images:[im]});
    const invalid=[{...b,saw:'a'.repeat(1201)}, {...b,did:'a'.repeat(1201)}, {...b,change:'a'.repeat(1201)}, {...b,saw:4}, {...b,url:'leak'},
      {...b,images:[im,im]}, {...b,images:[im,{...im,id:im.id.toUpperCase()}]}, {...b,images:[im,im,im,im].map(i=>({...i,id:crypto.randomUUID()}))},
      {...b,images:[{...im,id:'not-uuid'}]}, {...b,images:[{...im,data:'https://elsewhere.test/foo'}]}, {...b,images:[{...im,data:'data:image/jpeg;base64,'+btoa('not JPEG')}]},
      {...b,images:[{...im,data:'data:image/jpeg;base64,'+'A'.repeat(4*Math.ceil((350*1024+1)/3))}]}, {...b,images:[{...im,filename:'private'}]}];
    let failures=0; for(const bad of invalid){try{await a.save((await a.read()).revision,bad)}catch{failures++}}
    return {failures,total:invalid.length,unchanged:(await a.read()).revision===ok.revision};
  });assert.equal(checked.failures,checked.total);assert.equal(checked.unchanged,true);
  console.log('PASS bounded prompts, unique UUIDs and closed JPEG-only review schema');
  const second=await device();
  async function login(doc,sid,who=owner) {
    await doc.evaluate(({who,sid,token})=>{
      window.session={who,sid,token};window.cloud=()=>{
        const snap=window.session;
        return access({owner:snap.who,mode:'cloud',current:()=>window.session===snap,cloud:{sessionId:snap.sid,verifiedToken:()=>window.session.token}});
      };
    },{who,sid,token:jwt(who,sid)});
  }
  await login(page,'first'); await login(second.page,'second');
  const noCloud=await page.evaluate(()=>cloud().read()); assert.deepEqual(noCloud,{revision:0,review:text('')});
  assert((await page.evaluate(()=>cloud().readLocal())).revision>0);assert.equal((await second.page.evaluate(()=>cloud().readLocal())).revision,0);
  assert(!rpcCalls.some(c=>c.name.endsWith('save')));
  const copy=await page.evaluate(async()=>{const a=cloud();return a.save(0,(await a.readLocal()).review)});
  assert.equal(copy.revision,7);assert.deepEqual(await second.page.evaluate(()=>cloud().read()),copy);
  const nextServer=await second.page.evaluate(async()=>{const a=cloud(),v=await a.read();return a.save(v.revision,v.review)});assert.equal(nextServer.revision,14);
  await assert.rejects(second.page.evaluate(r=>cloud().save(0,r),text('stale')),/newer|conflict/i);
  failRpc=true;await assert.rejects(page.evaluate(r=>cloud().save(14,r),text('offline')));failRpc=false;
  assert.deepEqual((await page.evaluate(()=>cloud().readLocal())).review,copy.review);
  corrupt=true;await assert.rejects(second.page.evaluate(()=>cloud().read()));corrupt=false;
  const wait=new Promise(r=>observeRequest=r);let release;gate=new Promise(r=>release=r);
  const pending=page.evaluate(()=>{window.retained=cloud();return retained.read()});const rejected=assert.rejects(pending,/changed/i);await wait;
  await login(page,'new-same-owner');release();await rejected;gate=null;observeRequest=null;
  const calls=rpcCalls.length;await assert.rejects(page.evaluate(r=>retained.save(1,r),text('wrong session')));
  for (const token of [jwt(owner,'different'),jwt('other','new-same-owner'),jwt(owner,'new-same-owner','service_role')]) {
    await page.evaluate(t=>{session.token=t},token);await assert.rejects(page.evaluate(()=>cloud().read()));
  }
  assert.equal(rpcCalls.length,calls);await login(page,'other-login','22222222-2222-4222-8222-222222222222');
  assert.deepEqual(await page.evaluate(()=>cloud().read()),{revision:0,review:text('')});
  console.log('PASS two independent device stores, private RPC reads, explicit carry-forward, conflicts and no fallback');
  console.log('PASS same-owner replacement login, cross-owner denial, token/session/role checks and invalid responses');
  const sized=n=>'data:image/jpeg;base64,'+exactSizeJpeg(n).toString('base64');
  const atLimit={...text(''),images:[{id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',data:sized(350*1024)}]};
  const tooBig={...atLimit,images:atLimit.images.map(im=>({...im,data:sized(350*1024+1)}))};
  await second.page.evaluate(r=>access().save(0,r),atLimit);await assert.rejects(second.page.evaluate(r=>access().save(1,r),tooBig));
  // Browser quota is independent of the product budget. A failed commit never advances the revision.
  const tiny=await device(),disk=await tiny.ctx.newCDPSession(tiny.page);await disk.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:1});
  const quota=await disk.send('Storage.getUsageAndQuota',{origin});assert.equal(quota.overrideActive,true);assert.equal(quota.quota,1);
  await assert.rejects(tiny.page.evaluate(review=>access({trade:'quota'}).save(0,review),atLimit),/quota|space|storage/i);
  await disk.send('Storage.overrideQuotaForOrigin',{origin});assert.equal((await tiny.page.evaluate(()=>access({trade:'quota'}).read())).revision,0);
  console.log('PASS actual 350 KiB JPEG, next byte denied, native browser quota rollback');
  await login(page,'final');const callCount=rpcCalls.length;
  await assert.rejects(page.evaluate(r=>cloud().save(undefined,r),text('bad revision')));assert.equal(rpcCalls.length,callCount);
  const malicious=await second.page.evaluate(async()=>{
    const original=(await access().read()).review.images[0].data, p='data:image/jpeg;base64,', b=atob(original.slice(p.length));
    const start=b.indexOf('\xff\xda'), header=b.slice(0,start+2+256*b.charCodeAt(start+2)+b.charCodeAt(start+3));
    const blob=binary=>p+btoa(binary);
    const ims=[blob(header+'\xff\xd9'),blob(b.slice(0,-44)+'\xff\xfe\x00\x06note\xff\xd9')];
    for(const data of ims) {try {await access({trade:'invalid-jpeg'}).save(0,{saw:'',did:'',change:'',images:[{id:crypto.randomUUID(),data}]});return false}catch{}}
    return true;
  });assert.equal(malicious,true);
  const unicode={...text('🙂'.repeat(1200))};await second.page.evaluate(r=>access({trade:'unicode'}).save(0,r),unicode);
  await assert.rejects(second.page.evaluate(async r=>{const a=access({trade:'unicode'});return a.save((await a.read()).revision,r)},text('🙂'.repeat(1201))),/invalid text/i);
  console.log('PASS nonempty raster scan, no embedded comments, Unicode text boundaries and invalid revision cannot silently read');
  // Canonical UUIDs also include newer version layouts; neither client nor SQL should reject a v7 image from a different device.
  const v7={...atLimit,images:[{...atLimit.images[0],id:'0192bbb7-e802-7a77-9aa5-7a31beb07af3'}]};
  await second.page.evaluate(r=>access({trade:'v7'}).save(0,r),v7);
  const privacy=await second.page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=180;c.height=100;const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg'));
    const b=new Uint8Array(await blob.arrayBuffer()), comment=new TextEncoder().encode('PRIVATE SOURCE JPEG COMMENT');
    const f=new File([b.slice(0,2),new Uint8Array([255,254,0,comment.length+2]),comment,b.slice(2)],'private-location.jpg',{type:'image/jpeg'});
    const im=await reviews.prepareTradeImage(f);return {keys:Object.keys(im).sort(),found:atob(im.data.split(',')[1]).includes('PRIVATE SOURCE JPEG COMMENT')};
  });assert.deepEqual(privacy,{keys:['data','id'],found:false});
  const bounded=await device();const budget=await bounded.page.evaluate(async im=>{
    const review={saw:'',did:'',change:'',images:[1,2,3].map(()=>({...im,id:crypto.randomUUID()}))};
    let count=0;for(;count<64;count++){const a=access({trade:'budget-'+count});try{await a.save(0,review)}catch(error){if(!/storage limit/i.test(error.message))throw error; if((await a.read()).revision!==0)throw Error('failed write persisted');break}}
    await reviews.deleteLocalTradeReviews(scope.owner,scope.account,'budget-0');await access({trade:'replacement'}).save(0,review);return count;
  },atLimit.images[0]);assert(budget>0 && budget<64);assert((budget+1)*JSON.stringify({...atLimit,images:[atLimit.images[0],atLimit.images[0],atLimit.images[0]]}).length>64*1024*1024);
  console.log(`PASS source metadata removed, UUID v7 and 64 MiB aggregate quota (${budget} full-size three-image reviews, cleanup permits replacement)`);
  const reborn=await device();
  const fences=await reborn.page.evaluate(async r=>{
    const a=access(),old=await a.save(0,r);
    await reviews.deleteLocalTradeReviews(scope.owner,scope.account,scope.trade);
    const replacement=await access().save(0,{...r,saw:'new incarnation'});
    let rejected=false;try{await a.save(old.revision,{...r,saw:'must not overwrite'})}catch{rejected=true}
    return {rejected,newer:replacement.revision>old.revision,actual:(await a.read()).review.saw};
  },text('before removal'));assert.deepEqual(fences,{rejected:true,newer:true,actual:'new incarnation'});
  console.log('PASS deletion and reimport cannot alias a previous device revision');
  for (const scope of [{owner:''},{account:'all'},{trade:'demo-public'},{trade:''},{mode:'saving'}]) {
    await assert.rejects(page.evaluate(over=>access(over).read(),scope),/scope|unavailable/i);
  }
  console.log('PASS invalid owner, synthetic trade, aggregate and transitional factory scopes fail closed');
  assert.deepEqual(unexpected,[]);
} finally { await browser.close(); }
