import assert from 'node:assert/strict';
import test from 'node:test';
import * as auth from '../src/lib/supabaseClient.ts';

// Synthetic identities only. The reader receives a get-only store, never an SDK.
const row = (id, sid, revision=0) => ({user:{id}, access_token:'fixture.'+Buffer.from(JSON.stringify({session_id:sid,revision})).toString('base64url')+'.fixture'});
test('retirement compares the mounted provider login to the legacy slot, not the user or token revision alone',()=>{
  assert.equal(typeof auth.readLegacyLoginState,'function','missing read-only legacy login comparison');
  const held = row('fixture-owner','first');
  let value = null;
  const store = {getItem(key){assert.equal(key,auth.COVA_SUPABASE_STORAGE_KEY);return value;}};
  assert.equal(auth.readLegacyLoginState(store,held),'empty');
  value=JSON.stringify(row('fixture-owner','first',1)); assert.equal(auth.readLegacyLoginState(store,held),'current');
  value=JSON.stringify(row('fixture-owner','second')); assert.equal(auth.readLegacyLoginState(store,held),'different');
  value=JSON.stringify(row('other-owner','first')); assert.equal(auth.readLegacyLoginState(store,held),'different');
  value='{}'; assert.equal(auth.readLegacyLoginState(store,held),'unknown');
  assert.equal(auth.readLegacyLoginState({getItem(){throw Error('unavailable');}},held),'unknown');
});
