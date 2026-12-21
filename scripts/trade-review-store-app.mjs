// Mounted App actions with the real session coordinator, policy and workspace hooks.
// Only transports and the observation hook below are fixtures; no external requests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
import load from './helpers/load-ts.cjs';
const {defaultRules}=load('src/lib/risk.ts');
const origin='https://journal.test', owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', sid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const account='Manual:cccccccc-cccc-4ccc-8ccc-cccccccccccc',stamp='2026-12-01T00:00:00Z';
const trades=[account,'local',account].map((accountKey,i)=>({id:'manual-offline-'+i,date:'2026-12-01',market:'ES',side:'Long',contracts:1,entry:100,exit:101,pnl:50,risk:0,riskStatus:'missing',setup:'',notes:'',manual:{accountKey,currency:'USD',pnlBasis:'reported_net'}}));
const record=(kind,recordId,accountId,payload)=>({kind,recordId,accountId,payload,schemaVersion:1,revision:1,createdAt:stamp,updatedAt:stamp,deletedAt:null});
const records=[...trades.map(t=>record('trade',t.id,t.manual.accountKey,t)),record('account',account,account,{name:'Synthetic account'}),record('rules','current','all',{rules:defaultRules})];
const observe={name:'observe-mounted-review-actions',enforce:'pre',load(id){
  if(id.replaceAll('\\','/').endsWith('/src/App.tsx')){
    const src=readFileSync(id,'utf8'),mark='  return (\n    <BillingProvider';assert(src.replaceAll('\r','').includes(mark));
    return src.replaceAll('\r','').replace(mark,`  window.qa={journalActions,selectTradeAccount,workspaceSync,deleteManualTrade,prepareRemoveAccount,removeTradingAccount,deleteAccount};\n`+mark);
  }
  if(id.replaceAll('\\','/').endsWith('/src/lib/profileRepository.ts'))return 'export const createProfileRepository=()=>({load:async user_id=>({user_id,username:"synthetic",avatar_data:null})});';
}};
const {output}=await build({configFile:false,envDir:false,envPrefix:'OFFLINE_ONLY_',logLevel:'error',publicDir:false,plugins:[observe,react()],
 define:Object.fromEntries(Object.entries({VITE_SUPABASE_URL:origin,VITE_SUPABASE_ANON_KEY:'sb_publishable_offline_test',VITE_WORKSPACE_SYNC_ENABLED:'true'}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)])),build:{write:false}});
const assets=new Map(output.map(f=>['/'+f.fileName,f.code??f.source]));
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
const review={saw:'private-app-test',did:'',change:'',images:[]}, empty={revision:0,review:{saw:'',did:'',change:'',images:[]}};
async function pageFor(local,realDb=null){
  const ctx=await browser.newContext();const rpc=[],blocked=[];let stored=empty,hold=null,observed=null;
  const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');const exp=Math.floor(Date.now()/1000)+3600;
  const token=[enc({alg:'none'}),enc({sub:owner,session_id:sid,role:'authenticated',exp}),'fixture'].join('.');
  await ctx.addInitScript(({owner,sid,token,exp,defaultRules,trades,local,stamp})=>{
    if(top!==window || sessionStorage.getItem('seed')) return;sessionStorage.setItem('seed','1');
    const email='fixture@example.invalid';localStorage.setItem('cova-auth-session-v1-customer',JSON.stringify({source:'supabase',plan:'free',userId:owner,providerSessionId:sid,email,signedInAt:stamp}));
    localStorage.setItem('cova-supabase-auth-v1-customer',JSON.stringify({user:{id:owner,email},access_token:token,refresh_token:'fixture-refresh',token_type:'bearer',expires_at:exp,expires_in:3600,covaOwner:{generation:'installed',identity:owner+':'+sid,revision:0}}));
    localStorage.setItem('cova-active-storage-identity-v1-customer',owner);
    localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({tradeAccount:'all',trades,rules:defaultRules}));
    if(local)localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
  },{owner,sid,token,exp,defaultRules,trades,local,stamp});
  await ctx.routeWebSocket('**/*',ws=>ws.close());await ctx.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),p=u.pathname;
    if(u.origin!==origin){blocked.push(u.origin);return r.abort()}
    if(p==='/api/auth/consent')return r.fulfill({json:{accepted:true,termsVersion,privacyVersion}});
    if(p==='/api/account/delete'&&req.method()==='DELETE'){assert.equal(req.headers().authorization,'Bearer '+token);return r.fulfill({json:{deleted:true}})}
    if(p==='/api/workspace'&&req.method()==='GET'){
      observed?.();if(hold)await hold;
      return r.fulfill({json:{owner,consent:true,pendingWrite:null,revision:1,chunk:Buffer.from(records.map(x=>JSON.stringify(x)).join('\n')+'\n').toString('base64'),next:null}});
    }
    if(p.startsWith('/rest/v1/rpc/cova_trade_review_')){
      const data=req.postDataJSON();assert.equal(req.headers().authorization,'Bearer '+token);
      if(realDb){const fn=p.endsWith('_read')?'read':'save';const args=[data.p_account,data.p_trade];if(fn==='save')args.push(data.p_expected,JSON.stringify(data.p_review));const params=fn==='save'?'$1,$2,$3,$4::jsonb':'$1,$2';const rows=(await realDb.query(`select public.cova_trade_review_${fn}(${params}) as v`,args)).rows;rpc.push(fn);return r.fulfill({json:rows[0].v});}
      assert.equal(data.p_account,account);assert.equal(data.p_trade,trades[0].id);rpc.push(p);
      if(p.endsWith('_save')){assert.equal(data.p_expected,stored.revision);stored={revision:stored.revision+1,review:data.p_review}}return r.fulfill({json:stored});
    }
    const body=assets.get(p==='/'?'/index.html':p);
    return body!==undefined ? r.fulfill({body:typeof body==='string'?body:Buffer.from(body),headers:{'content-security-policy':"worker-src 'none'"},contentType:({'.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.html':'text/html'})[extname(p==='/'?'index.html':p)]||'application/octet-stream'}) : r.fulfill({status:404,body:''});
  });
  const page=await ctx.newPage();await page.goto(origin+'/#dashboard');await page.waitForFunction(phase=>window.qa?.workspaceSync.phase===phase,local?'local':'saved');
  const rawKeys=()=>page.evaluate(async()=>{
    const db=await new Promise(ok=>{const r=indexedDB.open('cova-private-trade-reviews-v1');r.onsuccess=()=>ok(r.result)});
    try{return await new Promise(ok=>{const r=db.transaction('reviews').objectStore('reviews').getAllKeys();r.onsuccess=()=>ok(r.result)})}finally{db.close()}
  });
  return {ctx,page,rpc,blocked,rawKeys,pause(){let release;const seen=new Promise(ok=>observed=ok);hold=new Promise(ok=>release=ok);return {seen,release:()=>{hold=null;release()}}}};
}
try{
 if(!process.env.JOURNAL_FLOW_ONLY){
 // Mount a second real local-mode desk, not the visual preview, to verify canonical trade edits.
 const setupDesk=await pageFor(true), sp=setupDesk.page;
 const openSetupTrade=async id=>{await sp.getByRole('button',{name:'Journal actions',exact:true}).click();await sp.getByRole('button',{name:'Review a trade',exact:true}).click();await sp.getByRole('combobox',{name:/Trade to review/}).selectOption(id);};
 await openSetupTrade(trades[0].id);await sp.getByRole('button',{name:'Create new',exact:true}).click();const creator=sp.getByRole('dialog',{name:'Create setup',exact:true});await creator.getByRole('textbox',{name:'Setup name',exact:true}).fill('Test retest');await creator.getByRole('button',{name:'Create & apply',exact:true}).click();await creator.waitFor({state:'hidden'});
 await sp.locator('.tj-meta').getByText('Test retest',{exact:true}).waitFor();const persisted=()=>sp.evaluate(owner=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+owner)).trades,owner);
 assert.deepEqual((await persisted()).map(t=>[t.id,t.setup]),trades.map((t,i)=>[t.id,i===0?'Test retest':'']));
 await sp.reload();await sp.waitForFunction(()=>window.qa?.workspaceSync.phase==='local');await openSetupTrade(trades[2].id);await sp.getByRole('combobox',{name:'Saved setups',exact:true}).selectOption({label:'Test retest'});await sp.getByRole('dialog',{name:'Test retest',exact:true}).getByRole('button',{name:'Apply to trade'}).click();await sp.locator('.tj-meta').getByText('Test retest',{exact:true}).waitFor();
 await sp.getByRole('combobox',{name:/Trade to review/}).selectOption(trades[1].id);await sp.getByRole('button',{name:'Create new',exact:true}).waitFor();assert.equal(await sp.getByRole('combobox',{name:'Saved setups',exact:true}).count(),0);assert.deepEqual((await persisted()).map(t=>[t.id,t.setup]),trades.map((t,i)=>[t.id,i===1?'':'Test retest']));assert.deepEqual(setupDesk.rpc,[]);assert.deepEqual(setupDesk.blocked,[]);await setupDesk.ctx.close();console.log('PASS full Risk Desk setup creation, name-only save, canonical assignment and same-account reuse after reload; other trading account untouched');
 const a=await pageFor(true),p=a.page;
 assert.equal(await p.evaluate(()=>typeof qa.journalActions.reviewFor),'function','mounted dashboard supplies trade review factory');
 assert.equal(await p.evaluate(id=>qa.journalActions.reviewFor(id)?.mode,trades[0].id),'local');
 assert.equal(await p.evaluate(()=>qa.journalActions.reviewFor('demo-0')),null);
 assert.equal(await p.evaluate(([a,b])=>{const old=qa.journalActions.reviewFor(a);qa.journalActions.reviewFor(b);qa.journalActions.reviewFor(a);return old.current()},trades.map(t=>t.id)),false,'switching the editor trade revokes a retained A action even after returning to A');
 await p.evaluate(async({trades,review})=>{for(const t of trades)await qa.journalActions.reviewFor(t.id).save(0,review)},{trades,review});
 await p.evaluate(({id,account})=>{window.retained=qa.journalActions.reviewFor(id);qa.selectTradeAccount('local');qa.selectTradeAccount('all')},{id:trades[0].id,account});
 assert.equal(await p.evaluate(()=>retained.current()),false);await assert.rejects(p.evaluate(()=>retained.read()));
 await p.evaluate(()=>qa.selectTradeAccount('local'));await p.waitForFunction(id=>qa.journalActions.reviewFor(id)===null,trades[0].id);await p.evaluate(()=>qa.selectTradeAccount('all'));
 await p.waitForFunction(id=>!!qa.journalActions.reviewFor(id),trades[0].id);
 assert.equal(await p.evaluate(id=>qa.deleteManualTrade(id),trades[0].id),true);
 await p.waitForFunction(async id=>{const r=indexedDB.open('cova-private-trade-reviews-v1');const db=await new Promise(ok=>r.onsuccess=()=>ok(r.result));const q=db.transaction('reviews').objectStore('reviews').getAllKeys();const keys=await new Promise(ok=>q.onsuccess=()=>ok(q.result));db.close();return !keys.some(k=>k[2]===id)},trades[0].id);
 assert.deepEqual((await a.rawKeys()).map(k=>k[2]).sort(),[trades[1].id,trades[2].id].sort());
 assert.equal(await p.evaluate(account=>qa.removeTradingAccount(qa.prepareRemoveAccount(account)),account),null);
 await p.waitForFunction(async()=>{const r=indexedDB.open('cova-private-trade-reviews-v1');const db=await new Promise(ok=>r.onsuccess=()=>ok(r.result));const q=db.transaction('reviews').objectStore('reviews').count();const count=await new Promise(ok=>q.onsuccess=()=>ok(q.result));db.close();return count===1});
 assert.deepEqual(await a.rawKeys(),[[owner,'local',trades[1].id]]);
 await p.evaluate(()=>{void qa.deleteAccount()});await p.getByRole('alertdialog').getByRole('button',{name:/delete/i}).click();await p.getByText('Your Cova account and connector records were deleted.').waitFor();assert.deepEqual(await a.rawKeys(),[]);assert.deepEqual(a.rpc,[]);assert.deepEqual(a.blocked,[]);
 const damaged=await pageFor(true),d=damaged.page;
 await d.evaluate(({id,review})=>qa.journalActions.reviewFor(id).save(0,review),{id:trades[0].id,review});
 await d.evaluate(()=>{Object.defineProperty(window,'IDBKeyRange',{configurable:true,value:undefined});void qa.deleteAccount()});
 await d.getByRole('alertdialog').getByRole('button',{name:/delete/i}).click();
 await d.getByText('Account deleted. Browser storage cleanup could not be fully confirmed.').waitFor();
 assert.equal(await d.evaluate(()=>localStorage.getItem('cova-auth-session-v1-customer')),null);
 assert.equal((await damaged.rawKeys()).length,1);assert.deepEqual(damaged.rpc,[]);
 console.log('PASS mounted local actions, A→B→A selection, individual/manual account/confirmed owner cleanup; IDB failure warns and does not block logout');
 const b=await pageFor(false),q=b.page;
 const version=await q.evaluate(async({id,review})=>{window.old=qa.journalActions.reviewFor(id);if(old.mode!=='cloud')throw Error('wrong mode');const v=await old.read();return old.save(v.revision,review)},{id:trades[0].id,review});assert.deepEqual(version,{revision:1,review});assert.equal(b.rpc.length,2);
 const paused=b.pause();await q.evaluate(()=>{void qa.workspaceSync.reload()});await paused.seen;
 assert.equal(await q.evaluate(id=>qa.journalActions.reviewFor(id),trades[0].id),null);assert.equal(await q.evaluate(()=>old.current()),false);paused.release();await q.waitForFunction(()=>qa.workspaceSync.phase==='saved');
 assert.equal(await q.evaluate(()=>old.current()),false);
 await q.evaluate(id=>{window.bound=qa.journalActions.reviewFor(id);const k='cova-supabase-auth-v1-customer',s=JSON.parse(localStorage.getItem(k));s.covaOwner.generation='replacement';localStorage.setItem(k,JSON.stringify(s))},trades[0].id);
 assert.equal(await q.evaluate(()=>bound.current()),false);await assert.rejects(q.evaluate(r=>bound.save(1,r),review));assert.equal(b.rpc.length,2);assert.deepEqual(b.blocked,[]);
 console.log('PASS mounted saved workspace uses actual trade key from All; loading blocks actions; replacement session denied');
 }
 const {PGlite}=await import('@electric-sql/pglite');const {pgcrypto}=await import('@electric-sql/pglite/contrib/pgcrypto');const db=new PGlite({extensions:{pgcrypto}});
 try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated;`);
  for(const file of ['supabase/migrations/20260807010000_auth_policy_acceptances.sql','docs/workspace-production-proposal.sql','docs/workspace-conflict-errors.sql','supabase/migrations/20261210010000_trade_journal_reviews.sql'])await db.exec(readFileSync(new URL('../'+file,import.meta.url),'utf8'));
  await db.query('insert into auth.users values($1)',[owner]);await db.query("insert into public.workspace_settings(owner_id,disclosure_version) values ($1,'workspace-cloud-v1')",[owner]);await db.query("insert into public.policy_acceptances(user_id,terms_version,privacy_version,source) values($1,$2,$3,'web-signup')",[owner,termsVersion,privacyVersion]);
  for(const r of records)await db.query('insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload) values ($1,$2,$3,$4,1,1,$5::jsonb)',[owner,r.kind,r.recordId,r.accountId,JSON.stringify(r.payload)]);
  await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
  const desk=await pageFor(false,db), phone=await pageFor(false,db);await phone.page.setViewportSize({width:390,height:844});
  const open=async(page,id)=>{await page.getByRole('button',{name:'Journal actions',exact:true}).click();await page.getByRole('button',{name:'Review a trade',exact:true}).click();await page.getByRole('combobox',{name:/Trade to review/}).selectOption(id);if(page.viewportSize().width<=650)await page.getByRole('button',{name:'Edit review'}).waitFor();else await page.getByLabel('What I saw',{exact:true}).waitFor();};
  const selected=trades[1].id; // actual stored trade with no account nickname
  await open(desk.page,selected);const saw='Opening range retest, not the earlier trade.';await desk.page.getByLabel('What I saw',{exact:true}).fill(saw);
  const png=await desk.page.evaluate(()=>{const cv=document.createElement('canvas');cv.width=240;cv.height=100;const g=cv.getContext('2d');g.fillStyle='#16191d';g.fillRect(0,0,240,100);g.fillStyle='white';g.fillText('Review test',16,32);return cv.toDataURL('image/png').split(',')[1]});
  await desk.page.getByLabel('Screenshot files').setInputFiles({name:'review.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await desk.page.getByRole('button',{name:'View screenshot 1'}).waitFor();await desk.page.getByRole('button',{name:'Save review'}).click();await desk.page.getByRole('dialog',{name:'Trade review',exact:true}).getByText('Saved to your account',{exact:true}).waitFor();
  await open(phone.page,selected);await phone.page.getByText(saw,{exact:true}).waitFor();await phone.page.getByRole('button',{name:'View screenshot 1'}).click();assert.ok(await phone.page.locator('.tj-zoom img').evaluate(im=>im.decode().then(()=>im.naturalWidth===240)));await phone.page.getByRole('button',{name:'Close screenshot'}).click();
  await phone.page.getByRole('combobox',{name:/Trade to review/}).selectOption(trades[0].id);await phone.page.getByText('No debrief yet.',{exact:true}).waitFor();assert.equal(await phone.page.getByRole('button',{name:'View screenshot 1'}).count(),0);assert.deepEqual(desk.blocked,[]);assert.deepEqual(phone.blocked,[]);
  console.log('PASS full Risk Desk: picked unnamed synced trade, saved screenshot/debrief via real SQL, opened in independent mobile viewport/context, adjacent trade remained blank');
  const journalBtn=(page,name)=>page.getByRole('button',{name,exact:true});
  await journalBtn(desk.page,'Close trade review').click();await journalBtn(desk.page,'Open journal').click({timeout:3500});await desk.page.getByRole('heading',{level:1,name:'Journal',exact:true}).waitFor({timeout:5000});assert.equal(new URL(desk.page.url()).hash,'#journal');
  const editTrade=async(page,id)=>{await page.getByLabel('Session date',{exact:true}).fill(trades.find(t=>t.id===id).date);await page.locator(`[data-journal-id="${id}"]`).click();await page.getByRole('button',{name:'Open trade review',exact:true}).click();await page.locator('.tj-thumb img').waitFor()};
  await editTrade(desk.page,selected);assert.equal(await desk.page.getByLabel('Trade to review').inputValue(),selected);assert.equal(await desk.page.getByLabel('What I saw',{exact:true}).inputValue(),saw);
  const image=await desk.page.locator('.tj-thumb img').getAttribute('src');assert.ok(image?.startsWith('data:image/jpeg;base64,'));
  const journalEdit='Confirmed the same screenshot from Journal.';await desk.page.getByLabel('What I did',{exact:true}).fill(journalEdit);await journalBtn(desk.page,'Save review').click();await desk.page.locator('.tj-dialog').getByText('Saved to your account',{exact:true}).waitFor();await journalBtn(desk.page,'Close trade review').click();await desk.page.reload();await desk.page.getByRole('heading',{level:1,name:'Journal'}).waitFor();await editTrade(desk.page,selected);assert.equal(await desk.page.getByLabel('What I did',{exact:true}).inputValue(),journalEdit);assert.equal(await desk.page.locator('.tj-thumb img').getAttribute('src'),image);await journalBtn(desk.page,'Close trade review').click();
  await journalBtn(phone.page,'Close trade review').click();await open(phone.page,selected);await phone.page.getByText(journalEdit,{exact:true}).waitFor();assert.equal(await phone.page.locator('.tj-thumb img').getAttribute('src'),image);await journalBtn(phone.page,'Close trade review').click();await journalBtn(phone.page,'Open journal').click();await phone.page.getByRole('heading',{level:1,name:'Journal'}).waitFor();await editTrade(phone.page,selected);await phone.page.getByText(journalEdit,{exact:true}).waitFor();assert.equal(await phone.page.locator('.tj-thumb img').getAttribute('src'),image);assert.equal(await phone.page.evaluate(()=>document.documentElement.scrollWidth),390);
  const localDay=await pageFor(true), lp=localDay.page;await lp.getByRole('button',{name:'Open workspace menu'}).click();await lp.getByRole('dialog',{name:'Workspace menu',exact:true}).getByRole('button',{name:'Journal',exact:true}).click();await lp.getByLabel('Session date',{exact:true}).fill(trades[0].date);const reflection='I was frustrated after the loss. Writing it down before the next session.';await lp.getByRole('textbox',{name:'Your entry'}).fill(reflection);const options=await lp.getByRole('combobox',{name:'Trade for this entry'}).locator('option').evaluateAll(xs=>xs.map(x=>x.value).filter(Boolean));assert.ok(options.length>=2);await lp.getByRole('combobox',{name:'Trade for this entry'}).selectOption(options[1]);await lp.getByRole('button',{name:'Save entry'}).click();await lp.locator('.jw-entry-text').getByText(reflection,{exact:true}).waitFor();await lp.reload();await lp.locator('.jw-entry-text').getByText(reflection,{exact:true}).waitFor();assert.equal(await lp.locator('.jw-trades button[aria-pressed=true]').getAttribute('data-journal-id'),options[1]);assert.equal(await lp.evaluate(day=>window.qa.journalActions.read(day),trades[0].date),reflection);await lp.getByRole('button',{name:'Open workspace menu'}).click();await lp.getByRole('dialog',{name:'Workspace menu',exact:true}).getByRole('button',{name:'Risk Desk',exact:true}).click();await lp.locator('.mini-journal').waitFor();assert.equal(await lp.evaluate(day=>window.qa.journalActions.read(day),trades[0].date),reflection);assert.equal(await lp.evaluate(day=>window.qa.journalActions.readEntry(day).tradeId,trades[0].date),options[1]);await localDay.ctx.close();console.log('PASS signed-in menu → Journal → write session entry → save → reload → Risk Desk shares the same daily note');
  const signedOut=await browser.newContext({serviceWorkers:'block'});await signedOut.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.abort();const key=u.pathname==='/'?'/index.html':u.pathname,body=assets.get(key);return body===undefined?r.fulfill({status:404,body:''}):r.fulfill({contentType:({'.html':'text/html','.js':'application/javascript','.css':'text/css','.woff2':'font/woff2'})[extname(key)]||'application/octet-stream',body:typeof body==='string'?body:Buffer.from(body)})});const guest=await signedOut.newPage();await guest.goto(origin+'/#journal');await guest.getByRole('button',{name:'Sign in',exact:true}).first().waitFor();assert.equal(await guest.locator('.journal-workspace').count(),0);await signedOut.close();
  await (await import('./helpers/journal-search-focus.mjs')).checkJournalSearch(desk.page);await desk.page.getByRole('button',{name:'Open workspace menu'}).click();await desk.page.getByRole('dialog',{name:'Workspace menu',exact:true}).getByRole('button',{name:'Risk Desk',exact:true}).click();await desk.page.locator('.mini-journal').waitFor();await desk.page.goBack();await desk.page.locator('.journal-workspace').waitFor();console.log('PASS signed-out direct Journal route shows no records; search, workspace menu and Back work');
  if(process.env.JOURNAL_FLOW_PROOF){const {mkdir}=await import('node:fs/promises');const folder=process.env.JOURNAL_FLOW_PROOF;await mkdir(folder,{recursive:true});await phone.page.screenshot({path:folder+'/phone-record.png'});await journalBtn(phone.page,'Close trade review').click();for(const page of [phone.page,desk.page]){await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await page.getByText('Signed in',{exact:true}).first().waitFor({state:'hidden',timeout:10000});await page.evaluate(()=>document.fonts.ready)}await phone.page.screenshot({path:folder+'/phone-journal.png'});await desk.page.screenshot({path:folder+'/desktop-journal.png'});}
  assert.deepEqual(desk.blocked,[]);assert.deepEqual(phone.blocked,[]);console.log('PASS widget → protected Journal → same exact trade and screenshot → save → reload → independent phone widget and Journal.');
 } finally {await db.close()}
}finally{await browser.close()}