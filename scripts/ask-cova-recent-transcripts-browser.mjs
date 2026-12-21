// Real AskCova + real origin storage. Only authority and the deliberate answer transport are synthetic.
import { deleteActiveConversation } from './helpers/ask-cova-delete.mjs';
import { recentTitleCases } from './helpers/ask-cova-recent-titles.mjs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url)).replaceAll('\\','/');
const entry = root + '__ask_recent_fixture__.tsx';
const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222';
const fixture = `import React from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';
import {AskCova} from '${root}src/components/AskCova';
import {useWorkspaceSync} from '${root}src/components/WorkspaceSync';
import {removeCurrentIdentityStorage} from '${root}src/lib/storageScope';
const root=createRoot(document.querySelector('#app'));const owner='${A}';
const empty=[];function WorkspaceObserver(){const w=useWorkspaceSync(owner,empty,empty,()=>{});return <output>{w.phase}</output>;}
window.watchWorkspace=()=>flushSync(()=>root.render(<WorkspaceObserver/>));window.purge=removeCurrentIdentityStorage;
window.scope={ownerId:owner,account:'local',range:'all',ready:true,trades:[]};window.liveOwner=owner;window.calls=[];window.saved=true;window.enabled=true;window.generation=0;window.captures=0;
const ownerCurrent=o=>window.enabled && o===window.liveOwner;
const captureAuthority=async()=>{const g=window.generation;window.captures++;if(window.holdCapture)await new Promise(r=>window.releaseCapture=r);return window.saved?()=>g===window.generation && window.saved:null;};
const request=async(input,signal)=>{window.calls.push(input);window.signal=signal;const n=window.calls.length;
 if(window.hold)await new Promise(r=>window.release=r);
 return {status:'ok',historyText:'MODEL-ONLY-'+n,reply:{paragraphs:['Answer: '+input.conversation.message],detail:['Expanded checked answer.'],scopeNotices:['Material qualification.'],tradeIds:[],supports:[{kind:'account',recordId:'NEVER-STORE-RECORD',accountId:'local'}],snapshotDigest:'NEVER-STORE-SNAPSHOT-DIGEST',contextDigest:'NEVER-STORE-CONTEXT-DIGEST',snapshot:{workspaceRecords:[{kind:'account',recordId:'NEVER-STORE-RECORD',accountId:'local',payload:{name:'NEVER-STORE-ROW'},deletedAt:null}],owner,secret:'NEVER-STORE-CREDENTIAL'}}};};
window.show=(changes={})=>{window.scope={...window.scope,...changes};flushSync(()=>root.render(<AskCova {...window.scope} request={request} ownerCurrent={ownerCurrent} captureAuthority={captureAuthority} interactionCurrent={()=>window.interacting!==false}/>));};
window.leave=()=>flushSync(()=>root.render(null));window.show();`;
const bundle=await build({root,configFile:false,envDir:false,logLevel:'error',plugins:[{name:'ask-recent-fixture',resolveId(id){if(id.endsWith('__ask_recent_fixture__.tsx'))return entry;},load(id){if(id===entry)return fixture;}},react()],define:{'process.env.NODE_ENV':'"production"'},build:{write:false,copyPublicDir:false,lib:{entry,formats:['es'],fileName:'fixture',cssFileName:'fixture'}}});
const files=new Map((Array.isArray(bundle)?bundle[0]:bundle).output.map(f=>['/'+f.fileName,f.type==='chunk'?f.code:f.source]));
const site='https://ask-recent.test', html='<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="app"></div><script type="module" src="/fixture.js"></script>';
const browser=await chromium.launch({channel:'chrome',headless:true});
const errors=[],unexpected=[];
async function captureHistory(p,name) {
 const dir=process.env.ASK_COVA_EVIDENCE_ROOT;
 if(dir){await mkdir(dir,{recursive:true});await p.locator('#cova-history').screenshot({path:join(dir,name+'.png')});}
}
const history=p=>p.getByRole('navigation',{name:'Recent conversations'});
async function reveal(p){if(!await history(p).isVisible())await p.getByRole('button',{name:'Conversation history',exact:true}).click();await history(p).waitFor()}
const titles=p=>p.locator('#cova-history .ask-recent-open').allTextContents();
const open=async(p,title)=>{await reveal(p);await history(p).getByRole('button',{name:'Open conversation: '+title,exact:true}).click();};
const waitReply=p=>p.locator('[data-cova-answer]').last().waitFor();
async function send(p,text){await p.getByRole('textbox',{name:'Message Covee',exact:true}).fill(text);await p.getByRole('button',{name:'Send message'}).click();}
async function isolate(c) {
 await c.route('**/*',r=>{const u=new URL(r.request().url()),body=u.origin===site?(u.pathname==='/'?html:files.get(u.pathname)):undefined;if(body===undefined){unexpected.push(u.href);return r.abort();}return r.fulfill({body,contentType:u.pathname.endsWith('.js')?'text/javascript':u.pathname.endsWith('.css')?'text/css':'text/html'});});
 c.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
}
async function deletionCases() {
 const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
 try {
  await isolate(c);
  await c.addInitScript(()=>addEventListener('storage',e=>{if(window.delayStorageEvents)e.stopImmediatePropagation();},true));
  const page=async()=>{const p=await c.newPage();p.setDefaultTimeout(4000);await p.goto(site);await p.waitForFunction(()=>!!window.show);return p;};
  const allStorage=p=>p.evaluate(async()=>{for(const k of Object.keys(localStorage).filter(k=>k.includes('ask-transcripts')))await navigator.locks.request(k,()=>{});return {...localStorage};});
  const pending=async(p,title)=>{await p.evaluate(()=>{window.hold=true;window.release=undefined;});await send(p,title);await p.waitForFunction(()=>!!window.release);};
  const finish=p=>p.evaluate(async()=>{window.hold=false;window.release();await new Promise(r=>setTimeout(r,0));});
  const nav=async p=>{if(!await history(p).isVisible())await p.getByRole('button',{name:'Conversation history',exact:true}).tap();};
  const arm=async(p,title)=>{await nav(p);const del=history(p).getByRole('button',{name:'Delete conversation: '+title,exact:true});
   const b=await del.boundingBox();assert(b.width>=44&&b.height>=44,'mobile trash target');await del.tap();
   const group=history(p).getByRole('group',{name:'Delete conversation: '+title,exact:true});await group.getByText('Delete this conversation?',{exact:true}).waitFor();return group.getByRole('button',{name:'Confirm delete',exact:true});};
  const p=await page();const newChat=()=>p.getByRole('button',{name:'New conversation',exact:true}).tap();
  for(const [owner,account,range] of [[B,'local','all'],[A,'elsewhere','all'],[A,'local','today']]) {
   await p.evaluate(([ownerId,account,range])=>{window.liveOwner=ownerId;window.show({ownerId,account,range});},[owner,account,range]);await send(p,`Other scope ${range} ${account}`);await waitReply(p);
  }
  const foreign=await allStorage(p);assert.equal(Object.keys(foreign).length,3);
  await p.evaluate(()=>window.show({range:'all'}));await send(p,'Keep this one');await waitReply(p);await newChat();
  await send(p,'Remove only this one');await waitReply(p);await newChat();await send(p,'Working conversation');await waitReply(p);
  await p.getByRole('textbox',{name:'Message Covee'}).fill('My unsent draft');
  const before=await allStorage(p),key=Object.keys(before).find(k=>!Object.hasOwn(foreign,k));const original=JSON.parse(before[key]).threads;
  const confirm=await arm(p,'Remove only this one');const retained=await confirm.evaluateHandle(b=>b[Object.keys(b).find(k=>k.startsWith('__reactProps$'))].onClick);
  await captureHistory(p,'phone-confirm-inactive');
  await history(p).getByRole('button',{name:'Cancel',exact:true}).tap();await retained.evaluate(fn=>fn());
  assert.deepEqual(await allStorage(p),before,'cancel revokes even a retained confirm');
  const action=await arm(p,'Remove only this one');
  await p.evaluate(()=>{window.put=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw new DOMException('Test quota','QuotaExceededError');};});
  await action.tap();await history(p).getByRole('alert').getByText('Couldn’t delete the saved conversation. Try again.',{exact:true}).waitFor();
  assert.deepEqual(await allStorage(p),before,'write failure does not pretend data disappeared');
  await p.evaluate(k=>{Storage.prototype.setItem=window.put;localStorage.setItem(k,'unreadable envelope');},key);await action.tap();
  assert.deepEqual(await allStorage(p),{...foreign,[key]:'unreadable envelope'},'never replace unrelated or unreadable data with an empty inbox');
  await p.evaluate(({key,raw})=>localStorage.setItem(key,raw),{key,raw:before[key]});await action.tap();
  const expected=original.filter(t=>t.turns[0].question!=='Remove only this one');assert.deepEqual(await allStorage(p),{...foreign,[key]:JSON.stringify({scope:key,threads:expected})});
  assert.equal(await p.getByRole('textbox').inputValue(),'My unsent draft');assert.match(await p.locator('[data-cova-answer]').innerText(),/Working conversation/);
  await p.getByRole('button',{name:'Conversation history',exact:true}).tap();await pending(p,'Late answer');
  await (await arm(p,'Working conversation')).tap();assert.equal(await p.evaluate(()=>window.signal.aborted),true);
  await finish(p);assert.equal(await p.locator('.ask-cova-exchange').count(),0);assert.deepEqual(await allStorage(p),{...foreign,[key]:JSON.stringify({scope:key,threads:expected.filter(t=>t.turns[0].question==='Keep this one')})});
  await p.reload();await nav(p);assert.deepEqual(await titles(p),['Keep this one'],'confirmed deletions survive reload');
  await p.getByRole('button',{name:'Conversation history',exact:true}).tap();await p.evaluate(()=>{window.holdCapture=true;});await send(p,'Deleted before capture');await p.waitForFunction(()=>!!window.releaseCapture);
  await (await arm(p,'Deleted before capture')).tap();await p.evaluate(async()=>{window.holdCapture=false;window.releaseCapture();await new Promise(r=>setTimeout(r,0));});
  assert.deepEqual(await p.evaluate(()=>window.calls),[],'deleted before capture: no dispatch');
  for(const delayed of [false,true]) {
   const title=delayed?'Deleted before storage event':'Deleted in sibling tab';await pending(p,title);
   await p.evaluate(v=>{window.delayStorageEvents=v;},delayed);
   const other=await page();await (await arm(other,title)).tap();
   if(!delayed)await p.waitForFunction(()=>window.signal.aborted);
   else assert.equal(await p.evaluate(()=>window.signal.aborted),false,'held storage notification: completion must check the durable identity itself');
   await finish(p);await p.locator('.ask-cova-exchange').waitFor({state:'detached'});
   await other.close();
   const raw=await allStorage(p);assert.deepEqual(JSON.parse(raw[key]).threads.map(t=>t.turns[0].question),['Keep this one'],'late completion cannot restore deleted durable ID');
   for(const k of Object.keys(foreign))assert.equal(raw[k],foreign[k]);
  }
  // Deleting an archive row must not abort or redirect an unrelated request, even for identical titles.
  await send(p,'Same title');await waitReply(p);await newChat();await pending(p,'Same title');await nav(p);
  const duplicates=history(p).locator('.ask-recent-row').filter({has:p.getByRole('button',{name:'Delete conversation: Same title',exact:true})});
  assert.equal(await duplicates.count(),2);
  const inactive=duplicates.filter({has:p.locator('.ask-recent-open:not([aria-current])')});await inactive.locator('.ask-recent-delete').tap();await inactive.getByRole('button',{name:'Confirm delete',exact:true}).tap();
  assert.equal(await p.evaluate(()=>window.signal.aborted),false);await finish(p);await waitReply(p);
  assert.equal(await duplicates.count(),1);assert.equal(await duplicates.locator('.ask-recent-open').getAttribute('aria-current'),'page');
  assert.deepEqual(JSON.parse((await allStorage(p))[key]).threads.map(t=>t.turns[0].question),['Same title','Keep this one']);
  const beforeRevocation=await allStorage(p);const revoked=await arm(p,'Keep this one');
  await revoked.evaluate(b=>{window.saved=false;b.click();});assert.deepEqual(await allStorage(p),beforeRevocation,'retained confirmation cannot write after saved authority is revoked');
  assert.equal(await p.locator('.ask-recent-row').count(),0,'revoked authority still invalidates the displayed archive');
  await p.evaluate(k=>{window.leave();const v=JSON.parse(localStorage.getItem(k));v.threads[0].turns=Array.from({length:20},(_,i)=>({question:i===0?'Full conversation':'Earlier message '+i,answer:'Earlier answer'}));window.saved=true;localStorage.setItem(k,JSON.stringify(v));window.show();},key);
  await nav(p);await open(p,'Full conversation');assert.equal(await p.locator('[data-cova-restored]').count(),20);
  assert.equal(await p.getByRole('textbox').isEnabled(),true);await newChat();assert.equal(await p.getByRole('textbox').isEnabled(),true);
  console.log('PASS: real phone taps, Cancel/retained confirm, failed/corrupt storage + retry, inactive delete preserves draft/selection and unrelated pending reply with duplicate titles, active pending abort, reload, pre-capture delete, guarded confirmation, 20-message New conversation and sibling deletion with/without storage notification; other owner/account/range unchanged.');
 } finally { await c.close(); }
}
try {
 await recentTitleCases({browser,site,isolate,send,waitReply,history,open,reveal});
 await deletionCases();
 const c=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
 await isolate(c);
 const page=async()=>{const p=await c.newPage();p.setDefaultTimeout(4000);await p.goto(site);await p.waitForFunction(()=>!!window.show);return p;};
 const newChat=p=>p.getByRole('button',{name:'New conversation',exact:true}).click();
 const keyFor=p=>p.evaluate(()=>Object.keys(localStorage).find(k=>k.includes('ask-transcripts')));
 const p=await page();const title='What did my morning look like?';
 assert.deepEqual(await titles(p),[]);await send(p,title);await waitReply(p);
 assert.equal(await p.getByRole('button',{name:'Clear conversation'}).count(),0,'no destructive action in the conversation header');
 await reveal(p);const trash=history(p).getByRole('button',{name:'Delete conversation: '+title,exact:true});
 await history(p).getByRole('button',{name:'Open conversation: '+title,exact:true}).focus();await p.keyboard.press('Tab');
 assert.equal(await trash.evaluate(el=>el===document.activeElement),true,'Tab from the row title reaches its trash button');
 await trash.press('Enter');const cancel=history(p).getByRole('button',{name:'Cancel',exact:true});
 assert.equal(await cancel.evaluate(el=>el===document.activeElement),true,'keyboard confirmation starts on safe action');
 await captureHistory(p,'desktop-confirm-active');
 await cancel.press('Escape');assert.equal(await trash.evaluate(el=>el===document.activeElement),true);
 assert.equal(await p.locator('[data-cova-answer]').count(),1,'cancel preserves active reply');
 assert.equal(await p.getByRole('button',{name:'Show saved data'}).count(),1,'live checked evidence remains available');
 await p.reload();await p.waitForFunction(()=>!!window.show);await reveal(p);
 await history(p).getByRole('button',{name:'Open conversation: '+title,exact:true}).waitFor();
 assert.deepEqual(await titles(p),[title],'an actual conversation title survives reload');
 await open(p,title);assert.match(await p.locator('[data-cova-restored]').innerText(),/Answer: What did my morning look like\?/);
 assert.deepEqual(await p.evaluate(()=>window.calls),[],'reload and restore do not request a model or context');
 const key=await keyFor(p);const raw=await p.evaluate(k=>localStorage.getItem(k),key);const stored=JSON.parse(raw);
 assert.deepEqual(Object.keys(stored).sort(),['scope','threads']);assert.deepEqual(Object.keys(stored.threads[0]).sort(),['id','revision','turns','version']);assert.equal(stored.threads[0].version,2);
 assert.deepEqual(stored.threads[0].turns,[{question:title,answer:'Answer: '+title+'\n\nMaterial qualification.',memory:'MODEL-ONLY-1'}]);assert.doesNotMatch(raw,/NEVER-STORE|credential|snapshotDigest|tradeIds|supports/);
 assert.match(await p.locator('.ask-cova-conversation').innerText(),/read-only/);
 assert.equal(await p.locator('[data-cova-reply],[data-cova-evidence],.ask-cova-conversation button').count(),0,'no replayed proof/detail controls');
 const other=await page();await open(other,title);assert.deepEqual(await other.evaluate(()=>window.calls),[],'a fresh tab needs no paid or external call');
 await other.close();const reopened=await page();await open(reopened,title);await reopened.close();
 await p.evaluate(()=>{window.leave();window.show();});await open(p,title);
 await p.evaluate(()=>{window.show({visible:false});window.show({visible:true});});await open(p,title);
 assert.deepEqual(await p.evaluate(()=>window.calls),[],'leave/return and close/reopen restore without dispatch');
 // A plausible, edited local answer is display text only. Even its user turn is not model history.
 const poison='<img src=x onerror="window.injected=true"> Previously claimed one million.';
 await p.evaluate(({key,poison})=>{window.leave();const v=JSON.parse(localStorage.getItem(key));v.threads[0]={id:v.threads[0].id,turns:[{question:v.threads[0].turns[0].question,answer:poison}]};localStorage.setItem(key,JSON.stringify(v));window.show();},{key,poison});
 await open(p,title);assert.equal(await p.locator('[data-cova-restored]').innerText(),poison);assert.equal(await p.locator('[data-cova-restored] img').count(),0);
 await send(p,'Fresh check');await waitReply(p);const first=await p.evaluate(()=>window.calls[0]);
 assert.deepEqual(first.conversation,{message:'Fresh check',history:[]});assert.equal(first.previousSnapshotDigest,undefined);
 await p.getByRole('button',{name:'Show saved data'}).click();assert.match(await p.locator('[data-cova-evidence]').innerText(),/NEVER-STORE-ROW/);
 await send(p,'Another fresh question');await p.waitForFunction(()=>document.querySelectorAll('[data-cova-answer]').length===2);
 const second=await p.evaluate(()=>window.calls[1]);assert.deepEqual(second.conversation.history,[{role:'user',content:'Fresh check'},{role:'assistant',content:'MODEL-ONLY-1'}]);
 await newChat(p);assert.equal(await p.locator('[data-cova-evidence]').count(),0);await open(p,title);
 assert.equal(await p.getByRole('button',{name:'Show saved data'}).count(),2,'in-memory checked controls survive switching between live threads');
 await p.getByRole('button',{name:'Show saved data'}).first().click();await p.locator('[data-cova-evidence]').waitFor();
 // Browsers may freeze the entire live document rather than remount React when navigating back.
 await p.evaluate(()=>dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
 assert.equal(await p.locator('[data-cova-evidence],[data-cova-reply]').count(),0,'a frozen navigation entry does not retain proof');
 await p.evaluate(()=>dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));await open(p,title);
 assert.equal(await p.locator('[data-cova-restored]').count(),3);assert.equal(await p.getByRole('button',{name:'Show saved data'}).count(),0);
 console.log('PASS: reload/new tab/close/route return, display-only restore, current live evidence and model history.');

 // A real workspace in another tab must not interpret a local transcript write as a ledger mutation.
 const watcher=await page();await watcher.evaluate(()=>{window.watchWorkspace();window.nextStorage=new Promise(r=>addEventListener('storage',e=>r(e.key),{once:true}));});
 await newChat(p);await send(p,'Separate conversation');await waitReply(p);await watcher.evaluate(()=>window.nextStorage);
 assert.equal(await watcher.locator('output').innerText(),'disabled','transcripts do not invalidate a parallel workspace');
 await p.evaluate(owner=>localStorage.setItem('cova-workspace-test:'+owner,'mutation'),A);
 await watcher.waitForFunction(()=>document.querySelector('output')?.textContent==='error');await watcher.close();

 await p.evaluate(()=>{window.hold=true;});await send(p,'Delayed answer');await p.waitForFunction(()=>!!window.release);
 const untouched=await p.evaluate(k=>localStorage.getItem(k),key);
 await p.evaluate(()=>{window.generation++;window.show({account:'Tradovate:19'});});assert.deepEqual(await titles(p),[]);
 assert.equal(await p.locator('.ask-cova-exchange,[data-cova-evidence]').count(),0);assert.equal(await p.evaluate(()=>window.signal.aborted),true);
 await p.evaluate(()=>{window.hold=false;window.release();});assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),untouched,'late answer never enters even the old account');
 await send(p,'Only account B');await waitReply(p);
 await p.evaluate(()=>{window.hold=true;window.release=undefined;});await send(p,'Old owner pending');await p.waitForFunction(()=>!!window.release);
 const beforeOwnerSwitch=await p.evaluate(()=>JSON.stringify(localStorage));
 await p.evaluate(b=>{window.liveOwner=b;window.generation++;window.show({ownerId:b,account:'local'});},B);assert.deepEqual(await titles(p),[]);
 await p.evaluate(()=>{window.hold=false;window.release();});assert.equal(await p.evaluate(()=>JSON.stringify(localStorage)),beforeOwnerSwitch,'late reply after owner switch cannot mutate either owner');
 await send(p,'Only owner B');await waitReply(p);await p.evaluate(a=>{window.liveOwner=a;window.generation++;window.show({ownerId:a});},A);
 await open(p,title);assert.doesNotMatch(await p.locator('[data-ask-cova]').innerText(),/Only account B|Only owner B/);
 await p.evaluate(()=>{window.show({range:'today'});});assert.deepEqual(await titles(p),[],'ranges cannot share historical answers');
 await p.evaluate(()=>{window.show({range:'all'});});await open(p,title);
 await p.evaluate(()=>{window.saved=false;document.querySelector('.ask-recent-open').click();});assert.deepEqual(await titles(p),[]);assert.equal(await p.locator('.ask-cova-exchange').count(),0);
 // Baseline contact with a cache is insufficient: delay a capture and flip owner A→B→A.
 await p.evaluate(()=>{window.saved=true;window.leave();window.holdCapture=true;window.show();});await p.waitForFunction(()=>!!window.releaseCapture);
 assert.deepEqual(await titles(p),[],'not even a title before capture settles');
 await p.evaluate(b=>{window.oldCapture=window.releaseCapture;window.generation++;window.liveOwner=b;window.holdCapture=false;window.show({ownerId:b});},B);
 await open(p,'Only owner B');await p.evaluate(()=>window.oldCapture());assert.doesNotMatch(await p.locator('[data-ask-cova]').innerText(),/What did my morning/);
 await p.evaluate(a=>{window.generation++;window.liveOwner=a;window.show({ownerId:a});},A);await open(p,title);
 await p.evaluate(()=>{window.enabled=false;window.show();});assert.deepEqual(await titles(p),[]);assert.equal(await p.locator('[data-cova-restored]').count(),0);
 await p.evaluate(()=>{window.leave();window.show();});assert.deepEqual(await titles(p),[],'a denied visit cannot restore');
 await p.evaluate(()=>{window.leave();window.enabled=true;window.show();});await open(p,title);
 await p.evaluate(()=>{window.interacting=false;document.querySelector('.ask-recent-open').click();});assert.deepEqual(await titles(p),[],'a retained history click observes account selection revocation before parent rerender');
 await p.evaluate(()=>{window.interacting=true;});
 console.log('PASS: effective owner/account/range authority, pending capture, stale tabs, and late request isolation.');

 // Both a malformed envelope and a foreign envelope in the correct key fail closed.
 for(const value of ['{not JSON', JSON.stringify({...stored,scope:key+':other'}), JSON.stringify({...stored,threads:[{...stored.threads[0],snapshot:{}}]}),'x'.repeat(2*1024*1024+1)]) {
   await p.evaluate(({key,value})=>{window.leave();window.enabled=true;localStorage.setItem(key,value);window.show();},{key,value});assert.deepEqual(await titles(p),[]);
 }
 await p.evaluate(k=>{localStorage.removeItem(k);},key);
 const blockedDraft=`api_key=${crypto.randomUUID().replaceAll('-','')}`;const sentBefore=await p.evaluate(()=>window.calls.length);await send(p,blockedDraft);await p.getByText(/Remove credentials/).waitFor();assert.equal(await p.evaluate(()=>window.calls.length),sentBefore);
 assert.equal(await p.evaluate(text=>JSON.stringify(localStorage).includes(text),blockedDraft),false,'recognizable credential text is not persisted');
 await p.evaluate(()=>{window.leave();window.show();Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Storage denied','SecurityError');}});});
 // A sibling still has storage. Its writes must not throw in this blocked tab.
 await p.evaluate(()=>{
   for(const key of ['unrelated','cova-account-removal-recovery-v1:storage-denied'])
     window.dispatchEvent(new StorageEvent('storage',{key,newValue:null}));
 });
 await send(p,'Works without storage');await waitReply(p);assert.match(await p.locator('.ask-history-note').innerText(),/this visit/);
 await deleteActiveConversation(p);assert.equal(await p.locator('.ask-cova-exchange').count(),0,'Deletion still discards local state without browser storage');
 await p.evaluate(()=>{window.leave();window.show();});assert.deepEqual(await titles(p),[]);
 const limit=await page();for(let i=0;i<10;i++){if(i)await newChat(limit);await send(limit,'Bounded thread '+i);await waitReply(limit);}
 await open(limit,'Bounded thread 2');
 assert.equal(await limit.evaluate(()=>window.calls.length),10,'reopening oldest does not dispatch');
 await newChat(limit);await send(limit,'Bounded thread 10');await waitReply(limit);
 const expectedRecent=Array.from({length:8},(_,i)=>'Bounded thread '+(10-i));
 const beforeReload=await titles(limit);
 await limit.reload();await reveal(limit);
 assert.deepEqual(await titles(limit),expectedRecent,'storage keeps the eight latest writes');
 assert.deepEqual(beforeReload,expectedRecent,'reopening oldest cannot evict a different chat on screen');
 await captureHistory(limit,'eight-after-reopen');
 await open(limit,'Bounded thread 10');assert.deepEqual(await titles(limit),expectedRecent);
 await reveal(limit);await history(limit).getByRole('button',{name:'Delete conversation: Bounded thread 10',exact:true}).press('Space');await limit.keyboard.press('Tab');
 assert.equal(await history(limit).getByRole('button',{name:'Confirm delete',exact:true}).evaluate(el=>el===document.activeElement),true);await limit.keyboard.press('Enter');
 await limit.reload();await open(limit,'Bounded thread 9');assert.equal((await titles(limit)).includes('Bounded thread 10'),false,'keyboard-confirmed deletion removes its durable entry');
 await limit.evaluate(owner=>{localStorage.setItem('cova-active-storage-identity-v1',owner);window.purge();},A);
 await limit.reload();assert.deepEqual(await titles(limit),[]);await limit.evaluate(b=>{window.liveOwner=b;window.show({ownerId:b});},B);await open(limit,'Only owner B');
 const profile=await mkdtemp(join(process.env.TMPDIR || tmpdir(),'ask-recent-profile-'));
 try {
   for(const restart of [false,true]) {
     const ctx=await chromium.launchPersistentContext(profile,{channel:'chrome',headless:true,reducedMotion:'reduce',serviceWorkers:'block'});
     try {
       await isolate(ctx);const page=await ctx.newPage();await page.goto(site);
       if(!restart){await send(page,'Survives browser restart');await waitReply(page);}
       else{await open(page,'Survives browser restart');assert.match(await page.locator('[data-cova-restored]').innerText(),/Answer: Survives browser restart/);assert.deepEqual(await page.evaluate(()=>window.calls),[]);}
     } finally {await ctx.close();}
   }
 } finally {await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:180});}
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
 console.log('PASS: corrupt/foreign/oversize/denied storage, credential filtering, 8-thread eviction, deletion, owner-only purge, full browser restart; zero unexpected requests.');
} finally {await browser.close();}
