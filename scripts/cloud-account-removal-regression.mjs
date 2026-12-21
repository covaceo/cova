import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,mkdirSync,existsSync} from 'node:fs';
import {workspaceEvidence,workspaceBrowserOptions} from './workspace-browser-support.mjs';
const scenario=process.argv[2]||'', proof=workspaceEvidence('removal-lifecycle');
const cases=['lost','local-failure','verify-failure','rollback','denied','logout','changed-draft'];
if(scenario==='lifecycle'){
  for(const arg of cases){const r=spawnSync(process.execPath,[process.argv[1],arg],{stdio:'inherit'});if(r.status!==0)process.exit(r.status??1);}process.exit(0);
}
assert(!scenario || scenario==='pictures' || cases.includes(scenario),'Unknown fixture scenario');
if(scenario==='pictures')mkdirSync(proof,{recursive:true});
import {extname,join} from 'node:path';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from 'playwright';
import {CURRENT_TERMS_VERSION as termsVersion,CURRENT_PRIVACY_VERSION as privacyVersion} from '../api/_lib/legal-policy.js';
import load from './helpers/load-ts.cjs';
const {defaultRules}=load('src/lib/risk.ts');
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { install, member, list, create, draft, A as owner, B } from './trade-setup-library-db.mjs';
import { createWorkspaceHandler } from '../api/workspace.js';
const root='https://removal.test', sid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', stamp='2026-11-30T00:00:00Z';
const account='Tradovate:17', sibling='Tradovate:18', named='Tradovate:19';
const makeTrade=(id, accountKey)=>({id,date:'2026-11-30',market:'ES',side:'Long',contracts:1,entry:100,exit:101,pnl:50,risk:0,riskStatus:'missing',setup:'',notes:'Synthetic trade',...(accountKey==='local'?{}:{source:{provider:'Tradovate',accountId:accountKey.slice(10),pnlBasis:'gross_before_fees'}})});
const row=(kind,recordId,accountId,payload)=>({kind,recordId,accountId,payload,schemaVersion:1,expectedRevision:0,deleted:false});
const trades=[makeTrade('tradovate-17:first',account),makeTrade('tradovate-17:second',account),makeTrade('tradovate-18:keep',sibling),{...makeTrade('manual-first-csv','local'),manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}},makeTrade('tradovate-19:named',named)];
const tradeRow=t=>row('trade',t.id,t.source?'Tradovate:'+t.source.accountId:'local',t);
const observe={name:'observe-account-removal',enforce:'pre',load(path){
  if(path.replaceAll('\\','/').endsWith('/src/App.tsx')){
    const source=readFileSync(path,'utf8').replaceAll('\r',''),mark='  return (\n    <BillingProvider';assert.ok(source.includes(mark));
    return `import {saveJournalDraft,readJournalDraft} from './lib/journalDrafts';\n`+source.replace(mark,'  window.desk={workspaceSync,deleteManualTrade,prepareImportCsv,createTradeReviewAccess,saveJournalDraft,readJournalDraft,signOut};\n'+mark);
  }
  if(path.replaceAll('\\','/').endsWith('/src/lib/profileRepository.ts'))return 'export const createProfileRepository=()=>({load:async user_id=>({user_id,username:"fixture",avatar_data:null})});';
}};
const {output}=await build({configFile:false,envDir:false,envPrefix:'OFFLINE_ONLY_',logLevel:'error',publicDir:false,plugins:[observe,react()],define:Object.fromEntries(Object.entries({VITE_SUPABASE_URL:root,VITE_SUPABASE_ANON_KEY:'sb_publishable_offline_test',VITE_WORKSPACE_SYNC_ENABLED:'true'}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)])),build:{write:false}});
const assets=new Map(output.map(f=>['/'+f.fileName,f.code??f.source]));
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
const db=new PGlite({extensions:{pgcrypto}}),ctx=await browser.newContext();
const query=async(sql,args=[]) => (await db.query(sql,args)).rows;
const apply=async(rows,o=owner)=>{await db.exec('reset role; set role service_role');return (await query('select public.cova_apply_workspace_plan($1,$2,$3,$4,null,null) r',[o,crypto.randomUUID(),'0'.repeat(64),JSON.stringify(rows)]))[0].r};
const library=async(a,t,o=owner)=>{await member(db,o);return list(db,a,t)};
const count=async(a)=>{await db.exec('reset role');return (await query('select count(*)::int n from cova_review_private.trade_setups where owner_id=$1 and account_id=$2',[owner,a]))[0].n};
const posts=[],unexpected=[],errors=[];let drop=false,rollback=false,failVerify=false;const denied=scenario==='denied';
const command=async (o,a,rev,id=crypto.randomUUID())=>(await query('select public.cova_remove_trading_account($1,$2,$3,$4) r',[o,a,rev,id]))[0].r;
try {
 await install(db); await db.exec('reset role'); await db.query('delete from public.workspace_records where owner_id=$1',[owner]);
 await apply([...trades.map(tradeRow),row('account','local','local',{name:'My CSV'}),row('account',named,named,{name:'Named history'}),
   row('daily_note',JSON.stringify(['all','2026-11-30']),'all',{date:'2026-11-30',note:'Keep shared note',tradeId:'tradovate-17:second'}),row('rules','current','all',{rules:defaultRules})]);
 for(const [a,t,n] of [[account,'tradovate-17:second','Target'],[sibling,'tradovate-18:keep','Keep'],['local','manual-first-csv','CSV'],[named,'tradovate-19:named','Named setup']]){await member(db,owner);await create(db,draft(n),a,t)}
 await member(db,B);await create(db,draft('Other member'));
 const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
 const token=[enc({alg:'none'}),enc({sub:owner,session_id:sid,role:'authenticated',exp}),'fixture'].join('.');
 const identities=new Map([['Bearer '+token,owner]]);
 async function freshLogin(p,id){
   const email=id===owner?'synthetic@example.invalid':'second@example.invalid';
   await p.getByRole('button',{name:'Sign in',exact:true}).filter({visible:true}).first().click();
   const d=p.getByRole('dialog',{name:'Sign in to Cova'});await d.locator('input[type=email]').fill(email);await d.locator('input[type=password]').fill('synthetic-fixture');await d.locator('button[type=submit]').click();
   await p.waitForFunction(id=>JSON.parse(localStorage.getItem('cova-auth-session-v1-customer'))?.userId===id,id);
 }
  await ctx.addInitScript(({owner,sid,exp,token,trades,defaultRules,stamp})=>{
    if(top!==window || localStorage.getItem('fixture-seeded'))return;localStorage.setItem('fixture-seeded','1');
    const email='synthetic@example.invalid';localStorage.setItem('cova-auth-session-v1-customer',JSON.stringify({source:'supabase',plan:'free',userId:owner,providerSessionId:sid,email,signedInAt:stamp}));
    localStorage.setItem('cova-supabase-auth-v1-customer',JSON.stringify({user:{id:owner,email},access_token:token,refresh_token:'fixture',token_type:'bearer',expires_at:exp,expires_in:3600,covaOwner:{generation:'installed',identity:owner+':'+sid,revision:0}}));
    localStorage.setItem('cova-active-storage-identity-v1-customer',owner);localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({trades,rules:defaultRules,tradeAccount:'all'}));

  },{owner,sid,exp,token,trades,defaultRules,stamp});
 const serverOptions={enabled:()=>true,environment:()=>({WORKSPACE_SYNC_PROJECT_REF:'a'.repeat(20),SUPABASE_URL:'https://'+'a'.repeat(20)+'.supabase.co'}),auth:async req=>{const id=identities.get(req.headers.authorization);assert.ok(id);return {id,plan:'pro'}}};
 const handler=createWorkspaceHandler({...serverOptions,rest:async(path,o)=>{
   await db.exec('reset role; set role service_role');
   if(path==='workspace_settings')return query('select disclosure_version,revision::int,pending_manifest from workspace_settings where owner_id=$1',[o.query.owner_id.slice(3)]);
   if(path==='workspace_records')return JSON.parse(JSON.stringify(await query('select * from workspace_records where owner_id=$1 order by kind,record_id limit $2 offset $3',[o.query.owner_id.slice(3),+o.query.limit,+o.query.offset])));
   if(path==='workspace_operations' && o.body){assert.equal(o.prefer,'resolution=ignore-duplicates,return=representation');
     return query('insert into workspace_operations(owner_id,operation_id,content_hash,receipt) values ($1,$2,$3,$4) on conflict(owner_id,operation_id) do nothing returning receipt',[o.body.owner_id,o.body.operation_id,o.body.content_hash,JSON.stringify(o.body.receipt)]);}
   if(path==='workspace_operations')return query('select receipt from workspace_operations where owner_id=$1 and operation_id=$2',[o.query.owner_id.slice(3),o.query.operation_id.slice(3)]);
   const b=o.body;
   if(path==='rpc/cova_apply_workspace_plan')return (await query('select cova_apply_workspace_plan($1,$2,$3,$4,$5,$6) r',[b.p_owner,b.p_operation,b.p_hash,JSON.stringify(b.p_records),b.p_max_trades,b.p_migration]))[0].r;
   if(path==='rpc/cova_remove_trading_account'){
     const args=[b.p_owner,b.p_account,b.p_revision,b.p_operation];
     if(rollback){await db.exec('begin');await command(...args);await db.exec('rollback');throw Error('transaction rolled back without a response');}
     return command(...args);
   }
   throw Error('Unexpected REST path '+path);
 }});
 await ctx.routeWebSocket('**/*',ws=>ws.close());
 await ctx.route('**/*',async route=>{const req=route.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin===root && p==='/peer.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Storage observer</title>'});
   if(u.origin!==root){unexpected.push(u.origin);return route.abort()}
   if(scenario==='logout' && ['/api/connectors/disconnect','/auth/v1/logout'].includes(p))return route.fulfill({json:{}});
   if(scenario==='logout' && p==='/auth/v1/token' && u.searchParams.get('grant_type')==='password'){
     const email=req.postDataJSON().email,id=email==='synthetic@example.invalid'?owner:B;
     const access=[enc({alg:'none'}),enc({sub:id,session_id:crypto.randomUUID(),role:'authenticated',exp}),'fixture'].join('.');
     identities.set('Bearer '+access,id);return route.fulfill({json:{access_token:access,token_type:'bearer',refresh_token:'fixture',expires_at:exp,expires_in:3600,user:{id,email,role:'authenticated',app_metadata:{},user_metadata:{}}}});
   }
   if(p==='/api/auth/consent')return route.fulfill({json:{accepted:true,termsVersion,privacyVersion}});
   if(p==='/api/workspace'){
     const body=req.method()==='POST'?req.postDataJSON():undefined;if(body)posts.push(body);
     const res={headers:{},setHeader(k,v){this.headers[k]=v},status(s){this.code=s;return this},json(j){this.data=j}};
     if(denied && body?.action==='remove_trading_account'){
       // Use the native server REST error mapping with a real SQL policy denial, no outbound fetch.
       const original=globalThis.fetch;process.env.SUPABASE_URL=root;process.env.SUPABASE_SERVICE_ROLE_KEY='offline-fixture';
       globalThis.fetch=async (url,init)=>{assert.equal(String(url),root+'/rest/v1/rpc/cova_remove_trading_account');const b=JSON.parse(init.body);
         await db.exec('reset role');await db.query('delete from policy_acceptances where user_id=$1',[owner]);await db.exec('set role service_role');
         try{await command(b.p_owner,b.p_account,b.p_revision,b.p_operation);}catch(e){assert.equal(e.code,'42501');return Response.json({code:e.code,message:e.message},{status:403});}throw Error('expected SQL denial');};
       try{await createWorkspaceHandler(serverOptions)({method:'POST',url:u.href,headers:req.headers(),body},res);}finally{globalThis.fetch=original;}
       assert.equal(res.code,403);assert.equal(res.data.rejectedOperationId,body.operationId);
     }else await handler({method:req.method(),url:u.href,headers:req.headers(),body},res);
     if(failVerify && !body){failVerify=false;return route.abort('failed');}
     if(drop && body?.action==='remove_trading_account'){drop=false;assert.equal(res.code,200);return route.abort('failed');}
     return route.fulfill({status:res.code,json:res.data,headers:res.headers});
   }
   if(req.method()!=='GET')unexpected.push(p);
   if(/^\/(?:[\w-]+\/)*[\w.-]+\.(?:svg|png|webp|woff2)$/.test(p) && existsSync(join('public',p)))return route.fulfill({body:readFileSync(join('public',p)),contentType:({'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'})[extname(p)]});
   const path=p==='/'?'/index.html':p,body=assets.get(path);return body===undefined?route.fulfill({status:404,body:''}):route.fulfill({body:typeof body==='string'?body:Buffer.from(body),headers:{'content-security-policy':"worker-src 'none'"},contentType:({'.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.html':'text/html'})[extname(path)]||'application/octet-stream'});
 });
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));await page.goto(root+'/#import');
 const saved=()=>page.waitForFunction(()=>window.desk?.workspaceSync.phase==='saved' && window.desk.workspaceSync.canEditNow(),null,{timeout:10000}).catch(async err=>{console.error(await page.locator('body').innerText(),errors);throw err});await saved();
 const button=name=>page.getByRole('button',{name,exact:true});
 const remove=async(name,cancel=false)=>{await button('Remove '+name).click();const dialog=page.getByRole('dialog',{name:'Remove account',exact:true});await dialog.getByRole('button',{name:cancel?'Cancel':'Remove account',exact:true}).click();await dialog.waitFor({state:'detached'});};
 // Feed synthetic CSV into the mounted importer's normal commit path, not a database insert.
 const reimport=async(a,marker)=>{
   await saved();
   const csv='date,market,side,contracts,entry,exit,pnl,risk,notes,sourceProvider,sourceAccountId,sourceTradeId\n'+
     `2026-11-30,ES,Long,1,100,101,50,0,${marker},`+(a==='local'?',,':`Tradovate,${a.slice(10)},tradovate-${a.slice(10)}:${marker}`);
   const id=await page.evaluate(({owner,csv,marker})=>{const receipt=desk.prepareImportCsv()?.commit(csv);
     if(receipt?.added!==1) throw Error('Import not committed');return JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+owner)).trades.find(t=>t.notes===marker).id;},{owner,csv,marker});
   await page.waitForFunction(({owner,id,a})=>JSON.parse(localStorage.getItem('cova-workspace-cache-v2:'+owner)).records.some(r=>r.kind==='trade'&&r.recordId===id&&r.accountId===a&&!r.deletedAt),{owner,id,a});
   await page.goto(root+'/#import');await saved();return id;
 };
 if(scenario){
   const dialog=page.getByRole('dialog',{name:'Remove account',exact:true});
   if(scenario==='pictures'){
     for(const mode of ['saved','device']){
       if(mode==='device'){await page.evaluate(o=>localStorage.setItem('cova-workspace-mode-v2:'+o,'local'),owner);await page.reload();await page.waitForFunction(()=>window.desk?.workspaceSync.phase==='local' && desk.workspaceSync.canEditNow());}
       for(const [tag,width,height] of [['desktop',1440,900],['phone',390,844]]){
         await page.setViewportSize({width,height});const cdp=await ctx.newCDPSession(page);
         await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:tag==='phone'});
         await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:tag==='phone'});
         const opener=button('Remove Account 17');if(tag==='phone'){
           await opener.scrollIntoViewIfNeeded();const b=await opener.boundingBox();const touchPoints=[{x:b.x+b.width/2,y:b.y+b.height/2}];
           await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
         }else await opener.click();
         await dialog.waitFor();await page.evaluate(()=>document.fonts.ready);
         assert.equal(await dialog.evaluate(d=>d.matches(':modal') && d.contains(document.activeElement)),true);
         assert.equal(await page.evaluate(()=>innerWidth),width);
         for(const b of await dialog.getByRole('button').all()){const r=await b.boundingBox();assert.ok(r && r.x>=0 && r.y>=0 && r.x+r.width<=width+1 && r.y+r.height<=height+1);}
         await page.getByText('Signed in',{exact:true}).waitFor({state:'hidden',timeout:10000});
         await page.screenshot({path:`${proof}/${mode}-${tag}.png`});console.log(mode,tag,(await dialog.innerText()).replaceAll('\n',' '));await dialog.getByRole('button',{name:'Cancel'}).click();
       }
     }
   }else{
     const target=JSON.stringify(['daily',JSON.stringify([owner,account]),'2026-11-30']),keep=JSON.stringify(['daily',JSON.stringify([owner,sibling]),'2026-11-30']);
     await page.evaluate(async({owner,account,target,keep})=>{desk.saveJournalDraft(target,{note:'private target'});desk.saveJournalDraft(keep,{note:'private kept draft'});
       const a=desk.createTradeReviewAccess({owner,account,trade:'tradovate-17:second',mode:'local',current:()=>true});await a.save(0,{saw:'old',did:'',change:'',images:[]});await a.setups.create({name:'Old setup'});
     },{owner,account,target,keep});
     const peer=await ctx.newPage();await peer.goto(root+'/peer.html'); // independent tab, same native stores; no second app seed
     await button('Remove Account 17').click();drop=['lost','logout','changed-draft'].includes(scenario);rollback=scenario==='rollback';
     if(scenario==='local-failure')await page.evaluate(owner=>{const put=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='cova-account-removal-recovery-v1:'+owner)throw Error('injected quota');return put.call(this,k,v)}},owner);
     failVerify=scenario==='verify-failure';await dialog.getByRole('button',{name:'Remove account',exact:true}).click();await page.waitForFunction(()=>desk.workspaceSync.phase==='error');
     if(denied){assert.match(await page.locator('body').innerText(),/Removal was declined/);assert.equal(await page.evaluate(o=>localStorage.getItem('cova-journal-cleanup-v1:'+o),owner),null);}
     assert.equal(await count(account),rollback||denied?1:0,'physical SQL outcome before recovery');
     const initial=posts.filter(p=>p.action==='remove_trading_account');assert.equal(initial.length,1);
     if(scenario==='lost')await page.evaluate(keep=>desk.saveJournalDraft(keep,{note:'newer sibling draft'}),keep);
     if(scenario==='changed-draft')await page.evaluate(target=>desk.saveJournalDraft(target,{note:'written after removal'}),target);
     if(scenario==='logout'){
       await page.evaluate(()=>desk.signOut());assert.equal(await peer.evaluate(()=>localStorage.getItem('cova-auth-session-v1-customer')),null);
       await page.close();await peer.evaluate(id=>localStorage.setItem('cova-workspace-mode-v2:'+id,'local'),B);await peer.goto(root+'/#overview');
       await freshLogin(peer,B);await peer.waitForFunction(()=>window.desk?.workspaceSync.phase==='local' && desk.workspaceSync.canEditNow());
       await peer.evaluate(()=>desk.signOut());await freshLogin(peer,owner);await peer.reload();
       await peer.getByText(/belongs to an earlier sign-in/).waitFor({timeout:8000});assert.equal(posts.filter(p=>p.action==='resolve_trading_account_removal').length,0);
       assert.equal(await peer.evaluate(target=>desk.readJournalDraft(target)?.note,target),'private target');
       peer.once('dialog',d=>d.accept());await peer.getByRole('button',{name:'Review unfinished cleanup'}).click({timeout:4000});
     }else {await page.close();await peer.goto(root+'/#import');}if(rollback){await peer.getByText(/Removal did not complete/).waitFor();await peer.reload();}
     if(scenario==='changed-draft'){
       await peer.getByText(/browser data changed after removal/i).waitFor({timeout:5000});
       assert.equal(await peer.evaluate(target=>desk.readJournalDraft(target)?.note,target),'written after removal');
       peer.once('dialog',d=>d.accept());await peer.getByRole('button',{name:'Keep changed browser data'}).click();
     }
     await peer.waitForFunction(()=>window.desk?.workspaceSync.phase==='saved',null,{timeout:12000});
     const recovered=await peer.evaluate(async({owner,account,target,keep})=>{const a=desk.createTradeReviewAccess({owner,account,trade:'tradovate-17:second',mode:'local',current:()=>true});return {target:desk.readJournalDraft(target),keep:desk.readJournalDraft(keep),review:await a.read(),setups:await a.setups.list(),note:JSON.parse(localStorage.getItem('cova-workspace-aux-v1:'+owner)).notes.all['2026-11-30']};},{owner,account,target,keep});
     if(rollback || denied){
       assert.equal(recovered.keep.note,'private kept draft');assert.equal(recovered.target.note,'private target');assert.equal(recovered.review.review.saw,'old');assert.equal(recovered.setups[0].name,'Old setup');
       assert.equal(recovered.note.tradeId,'tradovate-17:second');assert.equal(await count(account),1);await db.exec('reset role;set role service_role');
       await assert.rejects(()=>command(owner,account,initial[0].revision,initial[0].operationId),'a delayed copy of the uncommitted request must not erase data');
     } else if(scenario==='changed-draft'){assert.equal(recovered.target.note,'written after removal');assert.equal(recovered.keep.note,'private kept draft');assert.equal(recovered.note.note,'Keep shared note');assert.equal(recovered.review.revision,0);assert.deepEqual(recovered.setups,[]);assert.equal(await count(account),0);}
     else assert.deepEqual(recovered,{target:null,keep:{note:scenario==='lost'?'newer sibling draft':'private kept draft'},review:{revision:0,review:{saw:'',did:'',change:'',images:[]}},setups:[],note:{note:'Keep shared note',tradeId:null}});
     assert.equal(posts.filter(p=>p.action==='remove_trading_account').length,1,'recovery must verify rather than reissue deletion');console.log('PASS',scenario,rollback||denied?'SQL and device data kept':'SQL removal and scoped device cleanup verified','; shared note and sibling draft preserved');
   }
 }else{
 // The ordinary workspace writer tombstones even the last trade without an account event.
 assert.equal(await page.evaluate(id=>desk.deleteManualTrade(id),trades[3].id),true);
 await page.waitForFunction(({owner,id})=>JSON.parse(localStorage.getItem('cova-workspace-cache-v2:'+owner)).records.some(r=>r.recordId===id&&r.deletedAt),{owner,id:trades[3].id});
 assert.equal(await count('local'),1,'last trade deletion preserves the durable account library');
 let csvId=await reimport('local','single-return');assert.deepEqual(await library('local',csvId),[draft('CSV')]);
 await page.reload();await saved();
 await remove('Account 17',true);assert.deepEqual(await library(account,'tradovate-17:second'),[draft('Target')]);
 for(const [a,name,marker] of [[account,'Account 17','unnamed-return'],['local','My CSV','csv-return'],['local','Manual account','default-return']]){
   const original=a==='local'?csvId:'tradovate-17:second';
   await remove(name);await page.waitForFunction(({owner,id})=>JSON.parse(localStorage.getItem('cova-workspace-cache-v2:'+owner)).records.some(r=>r.recordId===id&&r.deletedAt),{owner,id:original});
   const imported=await reimport(a,marker);if(a==='local')csvId=imported;
   assert.deepEqual(await library(a,imported),[],name+': reimport must not revive the erased setup library');
   assert.equal(await count(a),0);assert.deepEqual(await library(sibling,'tradovate-18:keep'),[draft('Keep')]);assert.deepEqual(await library(account,'execution:23',B),[draft('Other member')]);
   await db.exec('reset role');const metadata=await query("select payload,deleted_at from workspace_records where owner_id=$1 and kind='account' and record_id=$2",[owner,a]);
   assert.deepEqual(metadata,a==='local'?[{payload:{name:'Manual account'},deleted_at:null}]:[]);
   assert.deepEqual((await query("select payload from workspace_records where owner_id=$1 and kind='daily_note' and account_id='all' and deleted_at is null",[owner]))[0].payload,{date:'2026-11-30',note:'Keep shared note',tradeId:null});
   const prior=posts.findLast(b=>b.action==='remove_trading_account'&&b.account===a);assert.ok(prior,'explicit workspace removal command');
   await member(db);await create(db,draft('Created after reimport'),a,imported);
   await db.exec('reset role; set role service_role');await command(owner,a,prior.revision,prior.operationId);
   await assert.rejects(()=>command(owner,a,prior.revision),{code:'PT409'});
   assert.deepEqual(await library(a,imported),[draft('Created after reimport')],'old receipt cannot erase a new generation');
   await page.reload();await saved();
 }
 const blank={saw:'',did:'',change:'',images:[]};
 const readNamed=async t=>(await query('select public.cova_trade_review_read($1,$2) r',[named,t]))[0].r;
 const saveNamed=async(t,saw)=>(await query('select public.cova_trade_review_save($1,$2,0,$3) r',[named,t,JSON.stringify({...blank,saw})]))[0].r;
 const oldNamed='tradovate-19:named';await member(db);const removedReview=await saveNamed(oldNamed,'Old');
 await remove('Named history');
 await page.waitForFunction(({owner,named})=>JSON.parse(localStorage.getItem('cova-workspace-cache-v2:'+owner)).records.some(r=>r.kind==='account'&&r.recordId===named&&r.deletedAt),{owner,named});
 assert.equal(await count(named),0,'confirmed removal physically erased the named library');
 assert.equal((await query('select count(*)::int n from cova_review_private.reviews where owner_id=$1 and account_id=$2',[owner,named]))[0].n,0);
 const namedReturn=await reimport(named,'named-return');assert.equal(await count(named),0);
 await member(db);await assert.rejects(()=>readNamed(oldNamed),{code:'42501'});await assert.rejects(()=>list(db,named,oldNamed),{code:'42501'});
 assert.deepEqual(await readNamed(namedReturn),{revision:0,review:blank});assert.deepEqual(await list(db,named,namedReturn),[]);
 const freshReview=await saveNamed(namedReturn,'Fresh');assert.ok(freshReview.revision>removedReview.revision);
 const freshSetup=draft('New named setup');await create(db,freshSetup,named,namedReturn);
 await member(db);assert.deepEqual(await readNamed(namedReturn),freshReview);assert.deepEqual(await list(db,named,namedReturn),[freshSetup]);
 // A same-owner session replaced after the modal opened cannot send the old confirmation.
 const before=posts.length;await button('Remove Account 18').click();
 const original=await page.evaluate(()=>{const k='cova-supabase-auth-v1-customer',raw=localStorage.getItem(k),s=JSON.parse(raw);s.covaOwner.generation='replacement';localStorage.setItem(k,JSON.stringify(s));return raw});
 const dialog=page.getByRole('dialog',{name:'Remove account'});await dialog.getByRole('button',{name:'Remove account',exact:true}).click();await dialog.getByRole('alert').waitFor();
 await page.evaluate(raw=>localStorage.setItem('cova-supabase-auth-v1-customer',raw),original);await dialog.getByRole('button',{name:'Cancel'}).click();assert.equal(posts.length,before);
 assert.deepEqual(await library(sibling,'tradovate-18:keep'),[draft('Keep')]);
 await page.evaluate(owner=>new Promise(acquired=>{navigator.locks.request('cova-workspace:'+owner,()=>new Promise(release=>{window.releaseRemovalLock=release;acquired()}))}),owner);
 await button('Remove Account 18').click();await dialog.getByRole('button',{name:'Remove account',exact:true}).click();
 await page.waitForFunction(()=>desk.workspaceSync.phase==='error');await page.evaluate(()=>releaseRemovalLock());assert.equal(posts.length,before,'another tab holding the workspace lock prevents dispatch');
 await db.exec('reset role');
 const revision=async()=>(await query('select revision from workspace_settings where owner_id=$1',[owner]))[0].revision;
 const rev=await revision(),nops=async()=>(await query('select count(*)::int as n from workspace_operations where owner_id=$1',[owner]))[0].n;
 const operations=await nops(),sig='public.cova_remove_trading_account(uuid,text,bigint,uuid)';
 for(const role of ['anon','authenticated','service_role']){
   assert.equal((await query("select has_function_privilege($1,$2,'execute') permitted",[role,sig]))[0].permitted,role==='service_role');
   assert.equal((await query("select has_function_privilege($1,'cova_review_private.finish_account_removal()','execute') permitted",[role]))[0].permitted,false);
 }
 await db.exec('set role service_role; begin');await command(owner,sibling,rev);
 const held=await query(`select count(*)::int n from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted and mode='ExclusiveLock' and objsubid=1 and
   classid=((hashtextextended($1::text,901)>>32)&4294967295)::oid and objid=(hashtextextended($1::text,901)&4294967295)::oid`,[owner]);
 assert.equal(held[0].n,1);await db.exec('rollback; reset role');assert.equal(await count(sibling),1);
 // Reject an authorization loss after the ordinary plan; even its revisions/receipts roll back.
 await db.query('delete from public.policy_acceptances where user_id=$1',[owner]);await db.exec('set role service_role');
 await assert.rejects(()=>command(owner,sibling,rev),{code:'42501'});assert.equal(await revision(),rev);assert.equal(await nops(),operations);assert.equal(await count(sibling),1);
 assert.equal((await query("select deleted_at from workspace_records where owner_id=$1 and kind='trade' and record_id='tradovate-18:keep'",[owner]))[0].deleted_at,null);
 console.log('PASS mounted confirmation/cancel and CSV reimport; last-trade survival; named, unnamed and default CSV erasure; fresh named review and setup round trips; sibling/member isolation; session pin, locks, rollback and replay');
}
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
} finally {await ctx.close();await browser.close();await db.close()}
