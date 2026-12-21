import assert from 'node:assert/strict';
import test from 'node:test';
import load from './helpers/load-ts.cjs';
const {prepareAccountRemoval,commitAccountRemoval,recoverAccountRemoval}=load('src/lib/accountRemoval.ts');
const {readJournalDraft,saveJournalDraft}=load('src/lib/journalDrafts.ts');
const {setActiveStorageIdentity,clearActiveStorageIdentity}=load('src/lib/storageScope.ts');
const owner='member-a', other='member-b', account='local', day='2026-11-01';
const daily=(o,a,d=day)=>JSON.stringify(['daily',JSON.stringify([o,a]),d]);
const trade=(o,id)=>JSON.stringify(['trade',o,id]);
const key='cova-react-risk-os-v2:'+owner, recovery='cova-account-removal-recovery-v1:'+owner;
const target=[daily(owner,account),daily(owner,account,'2026-11-02'),trade(owner,'one')];
const keep=[daily(owner,'all'),daily(owner,'Tradovate:9'),trade(owner,'one-extra'),daily(other,account),trade(other,'one')];
function store(){const m=new Map();return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),snapshot:()=>[...m].sort()};}
function seed(){globalThis.window=new EventTarget();globalThis.localStorage=store();globalThis.sessionStorage=store();setActiveStorageIdentity(owner);
  const trades=[{id:'one'},{id:'one-extra',source:{provider:'Tradovate',accountId:'9'}}];localStorage.setItem(key,JSON.stringify({trades,rules:[],tradeAccount:account}));
  for(const s of [...target,...keep])assert.equal(saveJournalDraft(s,s),true);
  const p=prepareAccountRemoval(owner,account,trades,[account]);assert.ok(p);return ()=>commitAccountRemoval(owner,p,trades,[],account);
}
test('committed removal physically erases only the exact daily and trade drafts in both stores',()=>{
  const commit=seed();assert.equal(commit().error,null);
  for(const store of [localStorage,sessionStorage]) for(const s of target)assert.ok(!store.snapshot().some(([,v])=>v===JSON.stringify(s)),'removed draft payload still present');
  for(const s of target)assert.equal(readJournalDraft(s),null);for(const s of keep)assert.equal(readJournalDraft(s),s);
});
test('suspended sibling misses events across two removals of the same key, then adopts only fresh recovery',()=>{
  const commit=seed(), first=sessionStorage, sibling=store();globalThis.sessionStorage=sibling;
  for(const s of [...target,...keep])assert.equal(saveJournalDraft(s,'sibling '+s),true);
  // One sibling-only draft has no shared recovery key at commit.
  const absent=daily(owner,account,'2026-11-03');assert.ok(saveJournalDraft(absent,'private'));localStorage.removeItem('cova-journal-draft-v1:'+encodeURIComponent(absent)+':'+owner);
  globalThis.sessionStorage=first;assert.equal(commit().error,null);
  const next=prepareAccountRemoval(owner,account,[{id:'one-extra',source:{provider:'Tradovate',accountId:'9'}}],[account]);
  assert.ok(saveJournalDraft(target[0],'second incarnation'));
  assert.equal(commitAccountRemoval(owner,next,[{id:'one-extra',source:{provider:'Tradovate',accountId:'9'}}],[],'all').error,null);
  assert.ok(saveJournalDraft(target[0],'fresh incarnation'));
  globalThis.sessionStorage=sibling;assert.equal(readJournalDraft(target[0]),'fresh incarnation');
  for(const s of [...target.slice(1),absent])assert.equal(readJournalDraft(s),null);
  for(const s of keep)assert.equal(readJournalDraft(s),'sibling '+s);
  assert.ok(!sibling.snapshot().some(([,v])=>v==='"private"'||target.some(s=>v===JSON.stringify('sibling '+s))));
});
test('stale preview, logout, switch, and failed final journal release preserve both draft stores',()=>{
  for(const mode of ['stale','logout','switch','release','interrupted']){
    const commit=seed(), copies=[localStorage,sessionStorage].map(store=>store.snapshot().filter(([k])=>k.startsWith('cova-journal-draft')));
    if(mode==='logout')clearActiveStorageIdentity();if(mode==='switch')setActiveStorageIdentity(other);
    if(mode==='stale')localStorage.setItem(key,'{}');
    const remove=localStorage.removeItem;let fail=true;
    if(mode==='release'||mode==='interrupted')localStorage.removeItem=k=>{if(k===recovery&&fail){if(mode==='release')fail=false;throw Error('simulated storage failure')}remove(k)};
    assert.ok(commit().error,mode);localStorage.removeItem=remove;
    if(mode==='interrupted'){assert.ok(localStorage.getItem(recovery));recoverAccountRemoval(owner);}
    setActiveStorageIdentity(owner);assert.equal(localStorage.getItem(recovery),null);
    assert.deepEqual([localStorage,sessionStorage].map(store=>store.snapshot().filter(([k])=>k.startsWith('cova-journal-draft'))),copies,mode);
    for(const s of [...target,...keep])assert.equal(readJournalDraft(s),s,mode);
  }
});
test('reading during an ultimately rolled-back removal cannot adopt a missing shared copy as a permanent discard',()=>{
  const commit=seed(), first=sessionStorage, sibling=store(), remove=localStorage.removeItem;
  let seen=false;localStorage.removeItem=k=>{
    if(k===recovery&&!seen){seen=true;globalThis.sessionStorage=sibling;
      readJournalDraft(target[0]);globalThis.sessionStorage=first;throw Error('release failed');}
    remove(k);
  };
  assert.ok(commit().error);assert.ok(seen);globalThis.sessionStorage=sibling;
  assert.equal(readJournalDraft(target[0]),target[0],'shared copy is still recoverable after rollback');
});
test('a repeated removal of an identical empty account invalidates old confirmation, not new drafts',()=>{
  const initial=seed();assert.equal(initial().error,null);const trades=JSON.parse(localStorage.getItem(key)).trades;
  const preview=prepareAccountRemoval(owner,account,trades,[account]);
  assert.equal(commitAccountRemoval(owner,preview,trades,[],'all').error,null);
  assert.ok(saveJournalDraft(target[0],'new incarnation'));
  assert.ok(commitAccountRemoval(owner,preview,trades,[],'all').error,'confirmation is not reusable across removals');
  assert.equal(readJournalDraft(target[0]),'new incarnation');
});
test('a racing stale writer cannot leave a shared payload after the removal commits',()=>{
  const commit=seed(), set=localStorage.setItem;let crossed=false;
  localStorage.setItem=(k,v)=>{if(!crossed&&v==='"late stale write"'){crossed=true;assert.equal(commit().error,null)}set(k,v)};
  assert.equal(saveJournalDraft(target[0],'late stale write'),false);assert.ok(crossed);
  assert.ok(!localStorage.snapshot().some(([,v])=>v==='"late stale write"'));
});

test('malformed owner generation metadata fails closed without purging any draft',()=>{
  const commit=seed(), before=sessionStorage.snapshot();localStorage.setItem('cova-journal-draft-epochs-v1:'+owner,'[]');
  assert.ok(commit().error);assert.deepEqual(sessionStorage.snapshot(),before);
});

test('legacy ambiguous trade identifier also present in a surviving account is never purged',()=>{
  seed();const rows=[{id:'one'},{id:'one',source:{provider:'Tradovate',accountId:'9'}}];
  localStorage.setItem(key,JSON.stringify({trades:rows,rules:[],tradeAccount:account}));
  const preview=prepareAccountRemoval(owner,account,rows,[account]);assert.equal(commitAccountRemoval(owner,preview,rows,[],account).error,null);
  assert.equal(readJournalDraft(trade(owner,'one')),trade(owner,'one'));assert.equal(readJournalDraft(target[0]),null);
});
test('unreadable active identity denies removal without throwing or touching drafts',()=>{
  const commit=seed(),before=sessionStorage.snapshot(),get=localStorage.getItem;
  localStorage.getItem=k=>{if(k.startsWith('cova-active-storage-identity'))throw Error('unavailable');return get(k)};
  assert.ok(commit().error);assert.deepEqual(sessionStorage.snapshot(),before);
});

test('a commit crossing a sibling restore cannot return the previously read private payload',()=>{
  const commit=seed(), first=sessionStorage, sibling=store();globalThis.sessionStorage=sibling;
  assert.ok(saveJournalDraft(target[0],'old private note'));const get=sibling.getItem;let crossed=false;
  sibling.getItem=k=>{const old=get(k);if(!crossed&&old==='"old private note"'){crossed=true;globalThis.sessionStorage=first;assert.equal(commit().error,null);globalThis.sessionStorage=sibling;}return old};
  assert.equal(readJournalDraft(target[0]),null);assert.ok(crossed);
});
