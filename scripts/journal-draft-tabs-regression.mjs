import test from 'node:test';
import assert from 'node:assert/strict';
import load from './helpers/load-ts.cjs';
const drafts = load('src/lib/journalDrafts.ts');
const storageScope = load('src/lib/storageScope.ts');
function storage() {
  const values = new Map();
  return { get length() { return values.size; }, key: n => [...values.keys()][n] ?? null,
    getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,String(v)), removeItem: k => values.delete(k) };
}
for (const kind of ['daily', 'trade', 'legacy-trade']) test(`${kind}: another tab's overwrite/save cannot erase a retained draft`, () => {
  globalThis.localStorage = storage();
  const first = storage(), second = storage();
  const scope = kind === 'trade' ? drafts.tradeNoteDraftScope('owner-a','local','trade-1') :
    JSON.stringify(kind === 'daily' ? [kind, JSON.stringify(['owner-a','local']), '2026-10-01'] : ['trade','owner-a','trade-1']);
  const stale = kind === 'daily' ? {note:'unsaved stale',tradeId:null} : 'unsaved stale';
  const newer = kind === 'daily' ? {note:'new saved',tradeId:null} : 'new saved';
  globalThis.sessionStorage = first;
  assert.equal(drafts.readJournalDraft(scope), null);
  globalThis.sessionStorage = second;
  assert(drafts.saveJournalDraft(scope, stale));
  globalThis.sessionStorage = first;
  assert(drafts.saveJournalDraft(scope, newer));
  drafts.clearJournalDraft(scope);
  globalThis.sessionStorage = second;
  assert.deepEqual(drafts.readJournalDraft(scope), stale); // same session storage survives refresh
  drafts.clearJournalDraft(scope);
  assert.equal(drafts.readJournalDraft(scope), null);
});

test('saving or discarding one tab leaves a different shared recovery draft intact', () => {
  globalThis.localStorage = storage();
  const first = storage(), second = storage(), scope = JSON.stringify(['trade','owner-a','1']);
  globalThis.sessionStorage = first; drafts.saveJournalDraft(scope,'first');
  globalThis.sessionStorage = second; drafts.saveJournalDraft(scope,'second');
  globalThis.sessionStorage = first; drafts.clearJournalDraft(scope);
  assert.equal(drafts.readJournalDraft(scope),null);
  globalThis.sessionStorage = storage();
  assert.equal(drafts.readJournalDraft(scope),'second');
});

test('legacy recovery adopts into a tab; owner/account/date scopes and owner purge remain separate', () => {
  globalThis.localStorage = storage(); globalThis.sessionStorage = storage();
  const a=JSON.stringify(['daily',JSON.stringify(['owner-a','local']),'2026-10-01']);
  const b=JSON.stringify(['daily',JSON.stringify(['owner-b','local']),'2026-10-01']);
  const legacyKey='cova-journal-draft-v1:'+encodeURIComponent(a)+':owner-a';
  localStorage.setItem(legacyKey,JSON.stringify({note:'legacy',tradeId:null}));
  assert.equal(drafts.readJournalDraft(a).note,'legacy');
  localStorage.removeItem(legacyKey);
  assert.equal(drafts.readJournalDraft(a).note,'legacy');
  assert.equal(drafts.readJournalDraft(JSON.stringify(['daily',JSON.stringify(['owner-a','all']),'2026-10-01'])),null);
  assert.equal(drafts.readJournalDraft(JSON.stringify(['daily',JSON.stringify(['owner-a','local']),'2026-10-02'])),null);
  drafts.saveJournalDraft(b,{note:'other owner',tradeId:null});
  storageScope.setActiveStorageIdentity('owner-a'); storageScope.removeCurrentIdentityStorage();
  assert.equal(drafts.readJournalDraft(a),null);
  assert.equal(drafts.readJournalDraft(b).note,'other owner');
});

test('unassigned preview fails closed on stale, discarded, malformed or unavailable storage without adopting the shared copy', () => {
  globalThis.localStorage=storage(); globalThis.sessionStorage=storage();
  const owner='synthetic+desk@example.invalid', suffix=encodeURIComponent(owner);
  const row={id:'tradovate-9:1:2',date:'2026-11-01',market:'ES',side:'Long',contracts:1,entry:5000,exit:5001,pnl:50,risk:0,setup:'',notes:'saved',source:{provider:'Tradovate',accountId:'9'}};
  storageScope.setActiveStorageIdentity(owner);
  const ledger='cova-react-risk-os-v2:'+suffix, key='cova-journal-draft-v1:'+encodeURIComponent(JSON.stringify(['trade',owner,row.id]))+':'+suffix;
  const peek=()=>drafts.readUnassignedTradeDraft(owner,row);
  localStorage.setItem(key,JSON.stringify(' older text '));
  assert.equal(peek(),null);
  localStorage.setItem(ledger,JSON.stringify({trades:[row]}));
  assert.equal(peek(),' older text ');assert.equal(sessionStorage.length,0);
  assert.equal(drafts.readUnassignedTradeDraft(owner,{...row,market:'NQ'}),null);
  for(const bad of ['null','false','{}','[]','""','"  "','not json']){
    sessionStorage.setItem(key,bad);assert.equal(peek(),null);assert.equal(sessionStorage.getItem(key),bad);
  }
  sessionStorage.removeItem(key);
  for(const prefix of ['cova-journal-cleanup-v1:','cova-account-removal-recovery-v1:','cova-journal-draft-epochs-v1:']){
    localStorage.setItem(prefix+suffix,'invalid');assert.equal(peek(),null);localStorage.removeItem(prefix+suffix);
  }
  assert.equal(peek(),' older text ');
  sessionStorage.getItem=()=>{throw Error('private storage denied')};assert.equal(peek(),null);
  assert.equal(localStorage.getItem(key),JSON.stringify(' older text '));
});

test('a current unique ID is not an attribution when another account already used that ID', () => {
  globalThis.localStorage=storage(); globalThis.sessionStorage=storage();
  const owner='member-a', row={id:'manual-1',date:'2026-11-01',market:'ES',side:'Long',contracts:1,entry:5000,exit:5001,pnl:50,risk:0,setup:'',notes:'',manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}};
  const legacy=JSON.stringify(['trade',owner,row.id]);
  storageScope.setActiveStorageIdentity(owner);
  localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({trades:[row],rules:[],tradeAccount:'all'}));
  drafts.saveJournalDraft(legacy,'unassigned trade text');
  assert.equal(drafts.readUnassignedTradeDraft(owner,row),'unassigned trade text');
  const sibling = drafts.tradeNoteDraftScope(owner,'Manual:01234567-8888-4999-8444-123456789abc',row.id);
  drafts.saveJournalDraft(sibling,'another account');
  assert.equal(drafts.readUnassignedTradeDraft(owner,row),null,'another account used the ID');
  assert.equal(drafts.readJournalDraft(sibling),'another account');
  assert.equal(drafts.readJournalDraft(legacy),'unassigned trade text');
});

test('session quota failure reports failure without overwriting another tab recovery', () => {
  globalThis.localStorage=storage(); globalThis.sessionStorage=storage();
  const scope=JSON.stringify(['trade','owner-a','1']);
  drafts.saveJournalDraft(scope,'retained');
  globalThis.sessionStorage={getItem:()=>null,setItem(){throw Error('quota');}};
  assert.equal(drafts.saveJournalDraft(scope,'not persisted'),false);
  globalThis.sessionStorage=storage(); assert.equal(drafts.readJournalDraft(scope),'retained');
});
