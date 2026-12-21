// Real mounted App and workspace synchronizer; isolated synthetic HTTP receipts only.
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
const root='https://setup-assignment.test',owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',sid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const account='Manual:cccccccc-cccc-4ccc-8ccc-cccccccccccc',stamp='2026-11-30T00:00:00Z';
const trades=[account,account,'local'].map((accountKey,i)=>({id:'manual-setup-'+i,date:'2026-11-30',market:'ES',side:'Long',contracts:1,entry:100,exit:101,pnl:50,risk:0,riskStatus:'missing',setup:'Opening Drive',notes:'Original note',manual:{accountKey,currency:'USD',pnlBasis:'reported_net'}}));
const item=(kind,recordId,accountId,payload)=>({kind,recordId,accountId,payload,schemaVersion:1,revision:1,createdAt:stamp,updatedAt:stamp,deletedAt:null});
const observe={name:'observe-setup-assignment',enforce:'pre',load(path){
  if(path.replaceAll('\\','/').endsWith('/src/App.tsx')){
    const source=readFileSync(path,'utf8').replaceAll('\r',''),mark='  return (\n    <BillingProvider';assert.ok(source.includes(mark));
    return source.replace(mark,'  window.desk={journalActions,workspaceSync,selectTradeAccount,deleteManualTrade,prepareRemoveAccount,removeTradingAccount,deleteAccount};\n'+mark);
  }
  if(path.replaceAll('\\','/').endsWith('/src/lib/profileRepository.ts'))return 'export const createProfileRepository=()=>({load:async user_id=>({user_id,username:"fixture",avatar_data:null})});';
}};
const {output}=await build({configFile:false,envDir:false,envPrefix:'OFFLINE_ONLY_',logLevel:'error',publicDir:false,plugins:[observe,react()],define:Object.fromEntries(Object.entries({VITE_SUPABASE_URL:root,VITE_SUPABASE_ANON_KEY:'sb_publishable_offline_test',VITE_WORKSPACE_SYNC_ENABLED:'true'}).map(([k,v])=>['import.meta.env.'+k,JSON.stringify(v)])),build:{write:false}});
const assets=new Map(output.map(f=>['/'+f.fileName,f.code??f.source]));
const browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND','--no-proxy-server']});
async function exercise(local, failSync=false){
  const ctx=await browser.newContext(),posts=[],unexpected=[];
  const records=[...trades.map(t=>item('trade',t.id,t.manual.accountKey,t)),item('account',account,account,{name:'Test account'}),item('rules','current','all',{rules:defaultRules})];
  const gate=Promise.withResolvers();
  const exp=Math.floor(Date.now()/1000)+3600,enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
  const token=[enc({alg:'none'}),enc({sub:owner,session_id:sid,role:'authenticated',exp}),'fixture'].join('.');
  await ctx.addInitScript(({owner,sid,exp,token,local,trades,defaultRules,stamp})=>{
    if(top!==window || sessionStorage.getItem('seed'))return;sessionStorage.setItem('seed','1');
    const email='synthetic@example.invalid';localStorage.setItem('cova-auth-session-v1-customer',JSON.stringify({source:'supabase',plan:'free',userId:owner,providerSessionId:sid,email,signedInAt:stamp}));
    localStorage.setItem('cova-supabase-auth-v1-customer',JSON.stringify({user:{id:owner,email},access_token:token,refresh_token:'fixture',token_type:'bearer',expires_at:exp,expires_in:3600,covaOwner:{generation:'installed',identity:owner+':'+sid,revision:0}}));
    localStorage.setItem('cova-active-storage-identity-v1-customer',owner);localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({trades,rules:defaultRules,tradeAccount:'all'}));
    if(local)localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
  },{owner,sid,exp,token,local,trades,defaultRules,stamp});
  await ctx.routeWebSocket('**/*',ws=>ws.close());
  await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),p=u.pathname;
    if(u.origin!==root){unexpected.push(u.origin);return route.abort()}
    if(p==='/api/account/delete' && req.method()==='DELETE')return route.fulfill({json:{deleted:true}});
    if(p==='/api/auth/consent')return route.fulfill({json:{accepted:true,termsVersion,privacyVersion}});
    if(p==='/api/workspace'&&req.method()==='GET')return route.fulfill({json:{owner,consent:true,pendingWrite:null,revision:records[0].revision,chunk:Buffer.from(records.map(r=>JSON.stringify(r)).join('\n')+'\n').toString('base64'),next:null}});
    if(p==='/api/workspace'&&req.method()==='POST'){
      const body=req.postDataJSON();posts.push(body);await gate.promise;
      if(failSync)return route.fulfill({status:503,json:{error:'Offline fixture'}});
      const saved=body.records.map(w=>{const i=records.findIndex(r=>r.recordId===w.recordId&&r.kind===w.kind);return records[i]={...records[i],revision:records[i].revision+1,payload:w.payload}});
      return route.fulfill({json:{owner,operationId:body.operationId,records:saved}});
    }
    if(p==='/rest/v1/rpc/cova_trade_review_read')return route.fulfill({json:{revision:0,review:{saw:'',did:'',change:'',images:[]}}});
    if(p==='/rest/v1/rpc/cova_trade_setup_list')return route.fulfill({json:[{name:'Retest',criteria:'',invalidation:''}]});
    if(req.method()!=='GET')unexpected.push(p);
    const path=p==='/'?'/index.html':p,body=assets.get(path);return body===undefined?route.fulfill({status:404,body:''}):route.fulfill({body:typeof body==='string'?body:Buffer.from(body),headers:{'content-security-policy':"worker-src 'none'"},contentType:({'.js':'application/javascript','.css':'text/css','.woff2':'font/woff2','.html':'text/html'})[extname(path)]||'application/octet-stream'});
  });
  try{
    const page=await ctx.newPage();await page.goto(root+'/#dashboard');await page.waitForFunction(phase=>window.desk?.workspaceSync.phase===phase,local?'local':'saved');
    const id=trades[0].id;
    assert.equal(await page.evaluate(id=>typeof desk.journalActions.reviewFor(id)?.assignSetup,id),'function','selected trade exposes the mounted ledger edit');
    await assert.rejects(page.evaluate(async([id,other])=>{const old=desk.journalActions.reviewFor(id);desk.journalActions.reviewFor(other);desk.journalActions.reviewFor(id);await old.assignSetup('Opening Drive','Stale')},[id,trades[1].id]),/changed/);
    await assert.rejects(page.evaluate(async id=>{const old=desk.journalActions.reviewFor(id);desk.journalActions.reviewFor('missing-row');await old.assignSetup('Opening Drive','Stale')},id),/changed/);
    await assert.rejects(page.evaluate(async id=>{
      const old=desk.journalActions.reviewFor(id),k='cova-supabase-auth-v1-customer',raw=localStorage.getItem(k),replacement=JSON.parse(raw);
      replacement.covaOwner.generation='new-installation';localStorage.setItem(k,JSON.stringify(replacement));
      try{await old.assignSetup('Opening Drive','Stale')}finally{localStorage.setItem(k,raw)}
    },id),/changed/);
    await page.getByRole('button',{name:'Journal actions',exact:true}).click();await page.getByRole('button',{name:'Review a trade',exact:true}).click();await page.getByRole('combobox',{name:'Trade to review'}).selectOption(id);
    const field=page.getByLabel('What I saw',{exact:true});
    if(local || failSync)await field.fill('Unsaved debrief');
    if(local){
      await page.evaluate(()=>{const write=Storage.prototype.setItem;window.ledgerWrites=0;Storage.prototype.setItem=function(key,value){if(key.startsWith('cova-react-risk-os-v2:'))ledgerWrites++;return write.call(this,key,value)}});
      await page.getByRole('button',{name:'Create new'}).click();await page.getByLabel('Setup name').fill('Retest');
      await page.getByRole('button',{name:'Create & apply'}).click();
      await page.waitForFunction(owner=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+owner)).trades[0].setup==='Retest',owner);
    } else if(failSync){
      // Exercise even a retained mounted action independently of UI dirty-state gating.
      await page.evaluate(id=>desk.journalActions.reviewFor(id).assignSetup('Opening Drive','Retest'),id);
    } else {
      await page.getByRole('combobox',{name:'Saved setups'}).selectOption('Retest');
      await page.getByRole('button',{name:'Apply to trade'}).click();await field.fill('Unsaved debrief');
    }
    const expected=structuredClone(trades);expected[0].setup='Retest';
    assert.deepEqual(await page.evaluate(owner=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+owner)).trades,owner),expected);
    if(!local){
      await page.waitForFunction(()=>desk.workspaceSync.phase==='saving');
      assert.equal(await field.inputValue({timeout:2000}),'Unsaved debrief','saving must not unmount the open review');
      await assert.rejects(page.evaluate(id=>desk.journalActions.reviewFor(id).assignSetup('Retest','Late'),id));
      gate.resolve();await page.waitForFunction(phase=>desk.workspaceSync.phase===phase,failSync?'error':'saved');
      const ack=await page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem('cova-workspace-cache-v2:'+owner)).records.find(r=>r.recordId===id),{owner,id});
      assert.equal(ack.revision,failSync?1:2);assert.equal(ack.payload.setup,failSync?'Opening Drive':'Retest');
      assert.equal(posts.length,1);const [write]=posts[0].records;assert.equal(posts[0].records.length,1);assert.equal(write.recordId,id);assert.equal(write.accountId,account);assert.equal(write.expectedRevision,1);assert.deepEqual(write.payload,expected[0]);
    }else {assert.equal(posts.length,0);assert.equal(await page.evaluate(()=>ledgerWrites),1,'do not replay a verified browser commit from the render effect')}
    assert.equal(await field.inputValue(),'Unsaved debrief');assert.deepEqual(unexpected,[]);
    if(local){
      page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Close trade review'}).click();
      await page.evaluate(async([a,b])=>{
        const first=desk.journalActions.reviewFor(a);await first.setups.create({name:'Shared play',criteria:'',invalidation:''});
        const second=desk.journalActions.reviewFor(b);await second.setups.create({name:'Other account',criteria:'',invalidation:''});
      },[id,trades[2].id]);
      const deviceKeys=async()=>page.evaluate(async()=>{
        const req=indexedDB.open('cova-private-trade-setups-v1');const db=await new Promise((ok,no)=>{req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)});
        try{const q=db.transaction('setups').objectStore('setups').getAllKeys();const keys=await new Promise((ok,no)=>{q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});return keys.map(k=>JSON.stringify(k)).sort()}finally{db.close()}
      });
      // Check all keys, including the owner clock and each setup’s cleanup revision.
      const expectedKeys=rows=>[[owner],...rows.flatMap(([a,name])=>[[owner,a,name],[owner,0,a,name]])].map(k=>JSON.stringify(k)).sort();
      const allSetups=[[account,'RETEST'],[account,'SHARED PLAY'],['local','OTHER ACCOUNT']];
      assert.deepEqual(await deviceKeys(),expectedKeys(allSetups),'all three setups exist before deletion');
      assert.equal(await page.evaluate(id=>desk.deleteManualTrade(id),id),true);
      assert.deepEqual(await deviceKeys(),expectedKeys(allSetups),'single-trade removal must not delete shared setups');
      assert.equal(await page.evaluate(account=>desk.removeTradingAccount(desk.prepareRemoveAccount(account)),account),null);
      assert.deepEqual(await deviceKeys(),expectedKeys([['local','OTHER ACCOUNT']]),'confirmed removal clears only target setups and their revision markers');
      await page.evaluate(()=>{void desk.deleteAccount()});await page.getByRole('alertdialog').getByRole('button',{name:/delete/i}).click();
      await page.getByText('Your Cova account and connector records were deleted.').waitFor();assert.deepEqual(await deviceKeys(),[]);
      console.log('PASS mounted single-trade removal retains shared setups; account and confirmed owner removal clean the correct device libraries');
    }
    console.log('PASS mounted '+(local?'device assignment, zero workspace writes':failSync?'failed workspace sync, no false acknowledgement':'account assignment, one revision-guarded workspace write, no editor reset while saving')+'; unsaved debrief retained');
  }finally{gate.resolve();await ctx.close()}
}
try{if(!process.argv.includes('--cloud-only'))await exercise(true);if(!process.argv.includes('--local-only')){await exercise(false);await exercise(false,true)}}finally{await browser.close()}