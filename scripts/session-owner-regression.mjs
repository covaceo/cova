import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import load from './helpers/load-ts.cjs';
const source = new URL('../src/lib/sessionCoordinator.ts',import.meta.url);
const session=(id,token='old',expiry=-5)=>({access_token:token,refresh_token:'fixture-'+token,user:{id},expires_at:Math.floor(Date.now()/1000)+expiry,expires_in:3600,token_type:'bearer'});
function harness(exchange,key='slot',isolatedKey='social'){
  assert.ok(existsSync(source),'shared session writer not implemented');
  const code=ts.transpileModule(readFileSync(source,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};new Function('exports',code)(exports);
  const map=new Map();const store={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const events=[];const make=()=>new exports.SessionCoordinator({store,key,isolatedKey,lock:async fn=>fn(),identity:s=>s?.user.id ? s.user.id+':fixture-sid' : '',exchange,notify:(e)=>events.push(e)});
  return {a:make(),b:make(),store,events};
}
test('two readers in separate tabs rotate one revision once',async()=>{
 let calls=0, release, started;const pending=new Promise(r=>started=r);
 const {a,b,events}=harness(async()=>{calls++;started();await new Promise(r=>release=r);return {session:session('A','new',3600),terminal:false};});
 a.installLocked(session('A'));const before=a.capture(), pendingSession=a.peek();const first=a.read();await pending;const second=b.read();release();
 assert.equal((await first).data.session.access_token,'new');assert.equal((await second).data.session.access_token,'new');assert.equal(calls,1);
 assert.ok(a.owns(pendingSession));assert.equal(a.currentRevision(pendingSession),false);
 assert.equal(a.capture().generation,before.generation);assert.notEqual(a.capture().revision,before.revision);assert.equal(events.filter(e=>e==='TOKEN_REFRESHED').length,1);
});

test('accepted social login uses its own slot, rotation and retirement; existing email is not migrated', async () => {
 const {a,b,store}=harness(async()=>({session:session('social','rotated',3600),terminal:false}));
 const email=session('email','legacy',3600); store.setItem('slot',JSON.stringify(email));
 const prior=a.capture(); assert.equal(b.peek().user.id,'email');
 a.installLocked(session('social'),true);
 assert.ok(store.getItem('social'),'published into a distinct slot');
 assert.deepEqual(JSON.parse(store.getItem('slot')),email); assert.equal(b.matchesAttempt(prior),false);
 assert.equal((await b.read()).data.session.access_token,'rotated'); assert.ok(a.removeLocked(a.peek()));
 assert.equal(b.peek(),null,'does not fall back to a superseded email session');
 b.installLocked(session('next email','new',3600)); assert.equal(a.peek().user.id,'next email');
 assert.deepEqual(JSON.parse(store.getItem('slot')),email,'still usable by the previous build');
});

test('real application uses only a coordinator-backed auth facade and a data-only SDK',()=>{
 const code=readFileSync(new URL('../src/lib/supabaseClient.ts',import.meta.url),'utf8');
 assert.match(code,/new SessionCoordinator/); assert.match(code,/accessToken:/); assert.doesNotMatch(code,/persistSession:\s*true/);
});
for (const terminal of [true,false]) test('late '+(terminal?'terminal':'success')+' leaves the newly installed login untouched',async()=>{
 let release,start;const sent=new Promise(r=>start=r);const {a,b,store,events}=harness(async()=>{start();await new Promise(r=>release=r);return {session:terminal?null:session('A','later',3600),terminal};});
 a.installLocked(session('A'));const before=a.capture(),job=a.read();await sent;b.installLocked(session('A','second-login',3600));const successor=store.getItem('slot'), notifications=events.length;release();assert.equal((await job).data.session,null);
 assert.equal(store.getItem('slot'),successor);assert.equal(events.length,notifications);assert.equal(a.matchesAttempt(before,true),false);
});
test('only proven natural retirement of the captured login preserves a recovery ceremony',async()=>{
 const {a,b}=harness(async()=>({session:null,terminal:true}));a.installLocked(session('A'));const parent=a.capture();await b.read();assert.equal(a.matchesAttempt(parent,true),true);assert.equal(a.matchesAttempt(parent,false),false);
 b.installLocked(session('A'));await b.read();assert.equal(a.matchesAttempt(parent,true),false);
 const known=session('B');b.installLocked(known);const explicit=a.capture();assert.ok(b.removeLocked(known));assert.equal(a.matchesAttempt(explicit,true),false);
});
test('temporary failure preserves credentials, generation and revision; waiters share backoff',async()=>{
 let calls=0;const {a,b,store,events}=harness(async()=>{calls++;return {session:null,terminal:false};});a.installLocked(session('A'));const slot=store.getItem('slot');
 assert.ok((await a.read()).error);assert.ok((await b.read()).error);assert.equal(calls,1);assert.equal(store.getItem('slot'),slot);assert.deepEqual(events,['SIGNED_IN']);
});

test('an interrupted refresh is not silently dispatched a second time after its claim deadline',async()=>{
 let calls=0;const {a,b,store}=harness(async()=>{calls++;return {session:null,terminal:false};});a.installLocked(session('A'));
 const stamp=a.capture(),before=store.getItem('slot');store.setItem('slot-refresh',JSON.stringify({stamp,id:'departed-tab',until:Date.now()-1}));
 assert.ok((await b.read()).error);assert.equal(calls,0);assert.equal(store.getItem('slot'),before);
});

function policyModule(owner) {
 const code=ts.transpileModule(readFileSync(new URL('../src/lib/stopHistoryLogin.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const exports={};new Function('exports','require',code)(exports,id=>id==='./storageScope'?load('src/lib/storageScope.ts'):id==='./legal'?load('src/lib/legal.ts'):{getSessionOwner:()=>owner});return exports;
}
test('tab policy requirement follows the captured login until checked acceptance',()=>{
 const {a}=harness(()=>assert.fail('passive contract')); const member=session('A','accepted',3600);a.installLocked(member);
 const tab=new Map();const store={getItem:k=>tab.get(k)??null,setItem:(k,v)=>tab.set(k,v),removeItem:k=>tab.delete(k)};
 const policy=policyModule(a);assert.equal(typeof policy.requireLoginPolicy,'function','tab policy API');
 const login=a.loginOf(member);policy.requireLoginPolicy(login,store);
 assert.equal(tab.size,1);assert.ok(![...tab.keys()][0].includes(':'),'a receipt cannot match the legacy workspace :owner suffix');
 const reopened=policyModule(a);assert.ok(reopened.loginPolicyRequired(a.loginOf(a.peek()),store));
 const sibling=session('A','next',3600);a.installLocked(sibling);assert.notEqual(a.loginOf(sibling),login);
 assert.equal(reopened.loginPolicyRequired(a.loginOf(sibling),store),false);
 assert.equal(a.loginOf(session('private')), '');reopened.acceptLoginPolicy(a.loginOf(sibling),store);
 assert.ok(reopened.loginPolicyRequired(login,store));reopened.acceptLoginPolicy(login,store);assert.equal(reopened.loginPolicyRequired(login,store),false);
});

test('deleted-owner cleanup removes only that owner’s policy receipts across installations',()=>{
 const {a}=harness(()=>assert.fail('storage only')); const policy=policyModule(a);
 const member='A:B',near='b';
 const install=id=>{const s=session(id,'fixture',3600);a.installLocked(s);return a.loginOf(s);};
 const denied=install(member),accepted=install(member),other=install(near);
 const storage=()=>{const items=new Map();return {get length(){return items.size;},key:i=>[...items.keys()][i],getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)};};
 const prior=[global.localStorage,global.sessionStorage],stores=[storage(),storage()];
 [global.localStorage,global.sessionStorage]=stores;
 try {
   for(const s of stores){policy.requireLoginPolicy(denied,s);policy.acceptLoginPolicy(accepted,s);policy.acceptLoginPolicy(other,s);s.setItem('other-app/'+encodeURIComponent(accepted),'keep');}
   const {removeDeletedOwnerStorage}=load('src/lib/storageScope.ts');removeDeletedOwnerStorage(near);
   for(const s of stores){assert.ok(policy.loginPolicyRequired(denied,s));assert.ok(policy.hasCurrentLoginPolicy(accepted,s));assert.equal(s.getItem(policy.loginPolicyKey(other)),null);}
   removeDeletedOwnerStorage(' A:B ');
   for(const s of stores){assert.equal(s.getItem(policy.loginPolicyKey(denied)),null);assert.equal(s.getItem(policy.loginPolicyKey(accepted)),null);assert.equal(s.getItem('other-app/'+encodeURIComponent(accepted)),'keep');}
 } finally {[global.localStorage,global.sessionStorage]=prior;}
});

test('a scoped foreground session read carries its grant to the exchange dispatch',async()=>{
 let checked=0, exchanges=0;
 const {a}=harness(async(_refresh,beforeDispatch)=>{
   assert.equal(typeof beforeDispatch,'function');beforeDispatch();exchanges++;
   return {session:session('A','current',3600),terminal:false};
 });
 a.installLocked(session('A'));const login=a.loginOf(a.peek());
 assert.equal(typeof a.readWhile,'function','scoped foreground reader');
 const result=await a.readWhile(()=>{checked++;return a.loginOf(a.peek())===login;});
 assert.equal(result.data.session.access_token,'current');assert.equal(exchanges,1);assert.ok(checked>1);
});

test('passive session hints register and clean up without owning a refresh schedule',async()=>{
 const win=new EventTarget(),tab=new Map(),listeners=new Set();
 win.location=new URL('https://offline.invalid/#stop-history');
 const add=win.addEventListener.bind(win),remove=win.removeEventListener.bind(win);
 win.addEventListener=(name,fn)=>{if(name==='storage')listeners.add(fn);add(name,fn);};
 win.removeEventListener=(name,fn)=>{if(name==='storage')listeners.delete(fn);remove(name,fn);};
 const store={getItem:k=>tab.get(k)??null};const exports={};
 const src=readFileSync(new URL('../src/lib/supabaseClient.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText.replaceAll('import.meta.env','undefined');
 const {a}=harness(()=>assert.fail('passive observer must not exchange'));
 new Function('exports','require','window','localStorage','navigator',compiled)(exports,id=>id==='./storageScope' ? load('src/lib/storageScope.ts') : ({SessionCoordinator:class {constructor(){return a;}}}),win,store,{locks:{request:async(_key,fn)=>fn()}});
 let notifications=0;assert.equal(typeof exports.observeSessionChanges,'function','passive hint API');
 const dispose=exports.observeSessionChanges(()=>notifications++);
 assert.equal(listeners.size,1);a.installLocked(session('A','fresh',3600));
 const change=Object.assign(new Event('storage'),{storageArea:store,key:exports.COVA_SUPABASE_STORAGE_KEY});
 win.dispatchEvent(change);await Promise.resolve();assert.equal(notifications,1);
 dispose();assert.equal(listeners.size,0);a.installLocked(session('B','fresh',3600));win.dispatchEvent(change);await Promise.resolve();assert.equal(notifications,1);
});

test('disposing a read scope returns an unused reservation to regular readers',async()=>{
 const scope=new AbortController();let ready,release,exchanges=0;
 const pending=new Promise(resolve=>{ready=resolve;});
 const {a,store}=harness(async(_token,authorize)=>{
   if(authorize){ready();await new Promise(resolve=>{release=resolve;});authorize();}
   exchanges++;return {session:session('A','new',3600),terminal:false};
 });
 a.installLocked(session('A'));const read=a.readWhile(()=>!scope.signal.aborted);
 await pending;scope.abort();release();assert.equal((await read).data.session,null);
 assert.equal(exchanges,0);assert.equal(store.getItem('slot-refresh'),null);
 assert.equal((await a.read()).data.session.access_token,'new');assert.equal(exchanges,1);
});

test('a dispatched rotation settles for its owner after the requesting view closes',async()=>{
 const scope=new AbortController();let started,release;const sent=new Promise(r=>{started=r;});
 const {a}=harness(async(_token,authorize)=>{authorize();started();await new Promise(r=>{release=r;});return {session:session('A','settled',3600),terminal:false};});
 a.installLocked(session('A'));const read=a.readWhile(()=>!scope.signal.aborted);await sent;scope.abort();release();
 assert.equal((await read).data.session,null);assert.equal(a.peek().access_token,'settled');assert.equal(a.capture().revision,1);
});

test('a rotation is reconciled to its reserved slot; only the selected login is delivered',async()=>{
 let began,finish;const sent=new Promise(r=>began=r);
 const {a,b,store,events}=harness(async()=>{began();await new Promise(r=>finish=r);return {session:session('email','renewed',3600),terminal:false};});
 store.setItem('slot',JSON.stringify(session('email')));const read=a.read();await sent;
 b.installLocked(session('social','current',3600),true);const selected=store.getItem('social');finish();
 assert.equal((await read).data.session,null);assert.equal(JSON.parse(store.getItem('slot')).access_token,'renewed');
 assert.equal(store.getItem('slot-refresh'),null);assert.equal(store.getItem('social'),selected);assert.deepEqual(events,['SIGNED_IN']);
});

test('a mounted ordinary auth subscriber adopts a legacy-only renewal as a refresh',async()=>{
 const {a,store}=harness(()=>assert.fail('fresh ordinary login needs no exchange'));
 const put=label=>store.setItem('slot',JSON.stringify(session('member',label,3600)));put('one');
 const win=new EventTarget(),doc=new EventTarget();let tick;win.location=new URL('https://offline.invalid/');
 win.setInterval=fn=>{tick=fn;return 1;};win.clearInterval=()=>{};
 const src=readFileSync(new URL('../src/lib/supabaseClient.ts',import.meta.url),'utf8');
 const code=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText.replaceAll('import.meta.env',"({VITE_SUPABASE_URL:'https://offline.invalid',VITE_SUPABASE_ANON_KEY:'fixture'})");
 const api={};new Function('exports','require','window','document','localStorage','navigator',code)(api,id=>id==='./storageScope'?load('src/lib/storageScope.ts'):{SessionCoordinator:class{constructor(){return a;}}},win,doc,store,{locks:{request:async(_k,fn)=>fn()}});
 const seen=[];const sub=api.getSupabaseClient().auth.onAuthStateChange((event,s)=>seen.push([event,s]));
 const settle=()=>new Promise(resolve=>setImmediate(resolve));await settle();const login=a.loginOf(seen[0][1]);
 put('two');win.dispatchEvent(Object.assign(new Event('storage'),{storageArea:store,key:api.COVA_SUPABASE_STORAGE_KEY}));await settle();
 put('three');tick();await settle();tick();await settle();sub.data.subscription.unsubscribe();
 assert.deepEqual(seen.map(([event])=>event),['INITIAL_SESSION','TOKEN_REFRESHED','TOKEN_REFRESHED']);
 assert.ok(seen.every(([,s])=>a.loginOf(s)===login));assert.ok(seen.at(-1)[1].access_token==='three');
});

test('protected admission requires current terms and privacy for this installed login in shared storage',()=>{
 const {store}=harness(()=>assert.fail('passive check'));const a=policyModule(),b=policyModule();
 const {CURRENT_TERMS_VERSION:termsVersion,CURRENT_PRIVACY_VERSION:privacyVersion}=load('src/lib/legal.ts');
 const login='first:a',other='next:b';assert.equal(a.hasCurrentLoginPolicy?.(login,store),false);
 for(const receipt of [{accepted:true},{accepted:true,termsVersion,privacyVersion:'old'},{accepted:true,privacyVersion,termsVersion:'old'},{accepted:false,termsVersion,privacyVersion}])assert.equal(a.currentPolicyAcceptance(receipt),false);
 assert.ok(a.currentPolicyAcceptance({accepted:true,termsVersion,privacyVersion}));a.acceptLoginPolicy(login,store);
 assert.ok(b.hasCurrentLoginPolicy(login,store));assert.equal(b.hasCurrentLoginPolicy(other,store),false);
 b.requireLoginPolicy(login,store);assert.equal(a.hasCurrentLoginPolicy(login,store),false);assert.ok(a.loginPolicyRequired(login,store));
});

test('ledger snapshots retain their own destination and expire with the originating login',()=>{
 const {a,b,store}=harness(()=>assert.fail('ledger storage must not refresh'),'cova-supabase-auth-v1','cova-supabase-auth-v1-customer');
 const {captureOwnedStorageKey}=load('src/lib/storageScope.ts');assert.equal(typeof captureOwnedStorageKey,'function');
 const grant=member=>captureOwnedStorageKey('ledger',member.user.id,()=>a.owns(member),store);
 const active=id=>store.setItem(load('src/lib/storageScope.ts').sessionStorageKey('cova-active-storage-identity-v1',false,store),id.toLowerCase());
 const save=(permit,value)=>{const key=permit();if(key)store.setItem(key,value);return !!key;};
 const first=session('A','first',3600);a.installLocked(first);active('A');const prior=grant(first);
 assert.ok(save(prior,'first ledger'));const next=session('B','second',3600);b.installLocked(next,true);
 assert.equal(save(prior,'obsolete'),false);active('B');const current=grant(a.peek());assert.ok(save(current,'second ledger'));
 assert.equal(save(prior,'obsolete'),false);assert.equal(store.getItem('ledger:a'),'first ledger');assert.equal(store.getItem('ledger:b'),'second ledger');
});

test('the legacy SDK may renew an installed email login without copying Cova metadata',()=>{
 const {a,b,store}=harness(()=>assert.fail('storage-only check'));
 const member=session('email','installed',3600);a.installLocked(member);const login=a.loginOf(member);
 store.setItem('slot',JSON.stringify(session('email','renewed',3600)));
 const fresh=b.peek();assert.equal(b.loginOf(fresh),login);assert.ok(a.owns(member));assert.ok(!a.currentRevision(member));
 const other=session('different','first',3600);store.setItem('slot',JSON.stringify(other));assert.notEqual(b.loginOf(b.peek()),login);
});

test('two passive reader contexts use the same versioned decision for one login',()=>{
 const {a,store}=harness(()=>assert.fail('passive readers must not refresh'));const member=session('member','fixture',3600);a.installLocked(member);
 const src=readFileSync(new URL('../src/lib/stopHistoryLogin.ts',import.meta.url),'utf8');
 const code=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const reader=()=>{const api={};new Function('exports','require','window','localStorage',code)(api,id=>id==='./legal'?load('src/lib/legal.ts'):id==='./storageScope'?{...load('src/lib/storageScope.ts'),sessionStorageKey:k=>k}:{getSessionOwner:()=>a,getSupabaseAuthSessionId:()=> 'sid',requiresFreshSignIn:()=>false},{location:{hash:'#stop-history'}},store);return api;};
 const author=reader(),peer=reader(),login=a.loginOf(member);store.setItem('cova-auth-session-v1',JSON.stringify({source:'supabase',userId:'member',providerSessionId:'sid'}));
 assert.equal(peer.stopHistoryLogin(),'');author.acceptLoginPolicy(login,store);assert.equal(peer.stopHistoryLogin(),login);
 author.requireLoginPolicy(login,store);assert.equal(peer.stopHistoryLogin(),'');assert.equal(reader().stopHistoryLogin(),'');
});

test('confirmed removal releases only the reservations for the deleted installations', () => {
 const {a,store}=harness(()=>assert.fail('storage-only cleanup'));
 const member=session('member','legacy',3600);store.setItem('slot',JSON.stringify(member));
 const legacy=a.capture();a.installLocked(session('member','customer',3600),true);
 const customer=a.capture();
 for(const [slot,key,stamp] of [['legacy','slot',legacy],['customer','social',customer]]) {
   const login=a.deletionLogin('member',slot);
   store.setItem(key+'-refresh',JSON.stringify({stamp,id:'reservation',until:Date.now()+60000}));
   assert.equal(a.removeDeletedLoginLocked('different',slot,login),false);
   assert.ok(store.getItem(key+'-refresh'));
   assert.ok(a.removeDeletedLoginLocked('member',slot,login));
   assert.equal(store.getItem(key+'-refresh'),null);
   const end=JSON.parse(store.getItem(key+'-retired'));
   assert.notEqual(end.generation,stamp.generation,'deletion must replace even a legacy identity-derived generation');
   assert.match(end.generation,/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
   assert.deepEqual(Object.keys(end),['generation']);
 }
 assert.equal(store.getItem('slot'),null);assert.equal(store.getItem('social'),'null');
});

test('confirmed deletion replaces the owner’s old retirement without reviving recovery or changing slot selection',async()=>{
 for(const [slot,key,natural] of [['legacy','slot',false],['legacy','slot',true],['customer','social',true]]) {
   const {a,b,store,events}=harness(async()=>({session:null,terminal:true}));
   if(slot==='customer') a.installLocked(session('member-neighbor','other',3600));
   if(natural) a.installLocked(session('member'),slot==='customer'); else store.setItem(key,JSON.stringify(session('member')));
   const installed=a.capture();
   if(natural) await a.read(); else assert.ok(a.removeLocked(a.peek()));
   assert.deepEqual(JSON.parse(store.getItem(key+'-retired')),{generation:installed.generation,natural:natural ? installed.identity : ''});
   assert.equal(b.matchesAttempt(installed,true),natural);
   const before=b.capture(), slotValue=store.getItem(key), notices=events.length;
   assert.equal(a.deletionLogin('member',slot),'');
   assert.ok(a.removeDeletedLoginLocked('member',slot,''));
   const end=JSON.parse(store.getItem(key+'-retired'));
   assert.deepEqual(Object.keys(end),['generation']);assert.match(end.generation,/^[\da-f-]{36}$/i);
   assert.notEqual(end.generation,before.generation);assert.equal(b.matchesAttempt(installed,true),false);
   assert.equal(b.matchesAttempt(before),false);assert.equal(b.peek(),null);
   assert.equal(store.getItem(key),slotValue);assert.equal(events.length,notices);
   assert.ok(a.removeDeletedLoginLocked('member',slot,''));assert.equal(b.capture().generation,end.generation,'already opaque is unchanged');
 }
});

test('confirmed deletion drops orphaned login markers and refresh claims without touching a replacement row',async()=>{
 for(const [slot,key] of [['legacy','slot'],['customer','social']]) {
   const {a,store}=harness(async()=>({session:null,terminal:false}));
   a.installLocked(session('member'),slot==='customer');assert.ok((await a.read()).error);
   assert.ok(store.getItem(key+'-refresh'));
   if(slot==='legacy') {
     assert.ok(store.getItem(key+'-login'));
     store.setItem(key,JSON.stringify(session('member-other','later',3600))); // Plain legacy replacement.
   } else assert.ok(a.removeLocked(a.peek()));
   const row=store.getItem(key), current=a.capture();
   assert.ok(a.removeDeletedLoginLocked('member',slot,''));
   assert.equal(store.getItem(key+'-refresh'),null);assert.equal(store.getItem(key+'-login'),null);
   assert.equal(store.getItem(key),row);assert.deepEqual(a.capture(),current);
 }
});

test('confirmed deletion preserves other owners’ orphaned markers and a newer same-member installation',async()=>{
 const {a,store}=harness(async()=>({session:null,terminal:false}));
 a.installLocked(session('member-other'));assert.ok((await a.read()).error);
 const marker=store.getItem('slot-login'),claim=store.getItem('slot-refresh');
 store.setItem('slot',JSON.stringify(session('member','plain',3600)));
 assert.ok(a.removeDeletedLoginLocked('member','legacy',a.deletionLogin('member','legacy')));
 assert.equal(store.getItem('slot-login'),marker);assert.equal(store.getItem('slot-refresh'),claim);
 a.installLocked(session('member'));const obsolete=a.deletionLogin('member','legacy');a.installLocked(session('member'));
 assert.ok((await a.read()).error);
 const keys=['slot','slot-login','slot-refresh','slot-retired'],values=()=>keys.map(key=>store.getItem(key)),before=values();
 for(const stale of [obsolete,'']) {assert.equal(a.removeDeletedLoginLocked('member','legacy',stale),false);assert.deepEqual(values(),before);}
});

test('deletion leaves unrelated, ambiguous and inconsistent metadata byte-for-byte alone',()=>{
 const {a,store}=harness(()=>assert.fail('storage only'));
 const cases=[['member-neighbor:sid','member-neighbor:sid'],['other:member','other:member'],
   ['member:group:sid','member:group:sid'],['member:','member:'],['other:sid','member:sid']];
 for(const [legacy,identity] of cases) {
   const generation='legacy:'+legacy, stamp={identity,generation,revision:0};
   const records=[['slot-retired',{generation,natural:identity}],['slot-login',{generation,identity}],['slot-refresh',{stamp,id:'fixture',until:0}]];
   const bytes=records.map(([key,value])=>[key,JSON.stringify(value)]);
   for(const [key,value] of bytes) store.setItem(key,value);
   assert.ok(a.removeDeletedLoginLocked('member','legacy',''));
   for(const [key,value] of bytes) assert.equal(store.getItem(key),value,key);
 }
 for(const key of ['slot-retired','slot-login','slot-refresh']) store.setItem(key,'unreadable');
 assert.ok(a.removeDeletedLoginLocked('member','legacy',''));
 for(const key of ['slot-retired','slot-login','slot-refresh']) assert.equal(store.getItem(key),'unreadable');
});

test('a completed exchange leaves a separately renewed originating credential alone',async()=>{
 let begin,finish;const started=new Promise(r=>begin=r);const {a,b,store}=harness(async()=>{begin();await new Promise(r=>finish=r);return {session:session('email','answer',3600),terminal:false};});
 store.setItem('slot',JSON.stringify(session('email')));const pending=a.read();await started;
 const renewed=JSON.stringify(session('email','independent-renewal',3600));store.setItem('slot',renewed);
 b.installLocked(session('social','current',3600),true);finish();assert.equal((await pending).data.session,null);
 assert.equal(store.getItem('slot'),renewed);assert.equal(store.getItem('slot-refresh'),null);assert.equal(a.peek().user.id,'social');
});

test('ordinary cached broker status requires a live workspace grant and reads only the granted owner',()=>{
 const {readBrokerStatus,BROKER_STATUS_KEY}=load('src/lib/brokerStatus.ts');
 const previous=global.localStorage, reads=[], data=new Map([['cova-active-storage-identity-v1','a'],[BROKER_STATUS_KEY+':a',JSON.stringify({provider:'Tradovate',status:'connected',message:'Fixture status'})]]);
 global.localStorage={getItem:key=>{if(key.startsWith(BROKER_STATUS_KEY+':'))reads.push(key);return data.get(key)??null;}};
 try {
  const grant={owner:'a',current:()=>false};assert.equal(readBrokerStatus(grant),null);assert.deepEqual(reads,[]);
  grant.current=()=>true;assert.equal(readBrokerStatus(grant)?.message,'Fixture status');assert.deepEqual(reads,[BROKER_STATUS_KEY+':a']);
  data.set('cova-active-storage-identity-v1','b');assert.equal(readBrokerStatus(grant),null);assert.deepEqual(reads,[BROKER_STATUS_KEY+':a']);
 } finally {global.localStorage=previous;}
});
