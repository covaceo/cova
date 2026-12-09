import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import load from './helpers/load-ts.cjs';

// The shipped #181 reader is in its own Git revision. Exercise the later
// sender's actual slot reader, coordinator, and auth subscription here.
const require = createRequire(import.meta.url);
const scope = load('src/lib/storageScope.ts');
const { LEGACY_SESSION_KEY: legacy, CUSTOMER_SESSION_KEY: customer } = scope;
const row = (id, sid, revision=0) => ({user:{id}, expires_at:Math.floor(Date.now()/1000)+3600,
  access_token:'fixture.'+Buffer.from(JSON.stringify({session_id:sid,revision})).toString('base64url')+'.fixture', refresh_token:'offline-'+revision});
function harness() {
  const records = new Map(), reads = [], win = new EventTarget(), doc = new EventTarget();
  const store = {getItem(key){reads.push(key);return records.get(key) ?? null;}}; // No writer or SDK methods.
  win.location = new URL('https://offline.invalid/'); win.setInterval = () => 1; win.clearInterval = () => {};
  doc.visibilityState = 'visible';
  let channel;
  win.BroadcastChannel = class {constructor(name){assert.equal(name,'cova-session-changes-v1');channel=this;}};
  const source = readFileSync(new URL('../src/lib/supabaseClient.ts',import.meta.url),'utf8');
  const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
    .replaceAll('import.meta.env',"({VITE_SUPABASE_URL:'https://offline.invalid',VITE_SUPABASE_ANON_KEY:'fixture'})");
  const api = {};
  new Function('exports','require','window','document','localStorage','navigator','BroadcastChannel',code)(api,
    name => name.startsWith('./') ? load('src/lib/'+name.slice(2)+'.ts') : require(name),win,doc,store,{locks:{request:async(_name,fn)=>fn()}},win.BroadcastChannel);
  const put = (key,value) => records.set(key,JSON.stringify(value));
  const slotChanged = () => win.dispatchEvent(Object.assign(new Event('storage'),{storageArea:store,key:legacy}));
  const delayed = () => channel.onmessage({data:{event:'SIGNED_OUT'}});
  return {api,records,reads,win,doc,store,put,slotChanged,delayed};
}
const settle = () => new Promise(done=>setImmediate(done));

test('sender reads the installed owner + provider session ID, not the token revision; unknown is not empty',()=>{
  const {api,store,put,records} = harness();
  const held = api.sessionIdentity(row('fixture-owner','first'));
  assert.equal(held,'fixture-owner:first');
  assert.equal(api.storedSupabaseIdentity(store),'');
  put(legacy,null); assert.equal(api.storedSupabaseIdentity(store),'');
  put(legacy,row('fixture-owner','first',1)); assert.equal(api.storedSupabaseIdentity(store),held);
  put(legacy,row('fixture-owner','second')); assert.equal(api.storedSupabaseIdentity(store),'fixture-owner:second');
  put(legacy,row('other-owner','first')); assert.equal(api.storedSupabaseIdentity(store),'other-owner:first');
  put(legacy,{}); assert.throws(()=>api.storedSupabaseIdentity(store),/Cannot identify/);
  assert.throws(()=>api.storedSupabaseIdentity({getItem(){throw Error('unavailable');}}),/unavailable/);
  put(legacy,row('fixture-owner','first')); put(customer,row('other-owner','isolated'));
  assert.equal(api.storedSupabaseIdentity(store),'other-owner:isolated');
  put(customer,null); assert.equal(api.storedSupabaseIdentity(store),'','no legacy fallback past the isolated tombstone');
  assert.ok(records.has(legacy));
});

for (const wake of ['storage','visible pageshow']) test('sender subscriber: '+wake+' observes retirement; a late notice cannot retire a same-user successor',async()=>{
  const {api,records,reads,win,store,put,slotChanged,delayed} = harness();
  put(legacy,row('fixture-owner','first'));
  const events=[];
  const sub=api.getSupabaseClient().auth.onAuthStateChange((e,s)=>events.push([e,api.sessionIdentity(s)]));
  try {
    await settle(); assert.deepEqual(events,[['INITIAL_SESSION','fixture-owner:first']]);
    records.delete(legacy); reads.length=0;
    if(wake==='storage') slotChanged(); else win.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));
    await settle(); assert.ok(reads.includes(legacy),'wake must reread the slot, not wait for the next timer');
    assert.deepEqual(events.at(-1),['SIGNED_OUT','']);
    put(legacy,row('fixture-owner','second'));slotChanged();await settle();
    assert.deepEqual(events.at(-1),['SIGNED_IN','fixture-owner:second']);
    const before=events.slice(), bytes=records.get(legacy); reads.length=0; delayed(); await settle();
    assert.ok(reads.includes(legacy),'delayed signal handled');assert.deepEqual(events,before);
    assert.equal(records.get(legacy),bytes);assert.equal(api.storedSupabaseIdentity(store),'fixture-owner:second');
  } finally {sub.data.subscription.unsubscribe();}
});
