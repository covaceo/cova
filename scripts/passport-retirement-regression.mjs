import test from 'node:test';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import loadSource from './helpers/load-ts.cjs';
import passport from '../api/passport.js';
import logout from '../api/auth/logout.js';
import deleteAccount from '../api/account/delete.js';
import billing from '../api/billing.js';
import connectors from '../api/connectors/[action].js';

async function invoke(handler, request) {
  const result = { headers: {} };
  await handler(request, { setHeader(key, value) { result.headers[key] = value; },
    status(code) { result.status = code; return this; }, json(body) { result.body = body; return this; } });
  return result;
}

test('legacy Passport is gone before identity, configuration, body parsing or IO', async t => {
  const transport = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected external access'); });
  for (const method of ['GET','POST','DELETE','OPTIONS']) {
    for (const action of ['plan','inspect','review','share','export','unknown']) {
      const req = { method, url: '/api/passport?owner=old&action=' + action,
        get headers() { throw Error('Unexpected auth lookup'); }, get body() { throw Error('Unexpected payload read'); } };
      const r = await invoke(passport, req);
      assert.equal(r.status, 410);
      assert.match(r.body.error, /retired/i);
      assert.match(r.headers['Cache-Control'], /no-store/);
    }
  }
  assert.equal(transport.mock.callCount(), 0);
});

test('unrelated native entrypoints keep their own method and dispatch policies', async () => {
  for (const [handler,url] of [[deleteAccount,'/api/account/delete'],[billing,'/api/billing'],[connectors,'/api/connectors/status'],[connectors,'/api/tradovate/status']]) {
    assert.equal((await invoke(handler,{method:'PATCH',url,headers:{},query:{}})).status,405,url);
  }
  const r = await invoke(logout,{method:'POST',url:'/api/auth/logout'});
  assert.deepEqual(r.body,{ok:true}); assert.ok(r.headers['Set-Cookie'].length);
  assert.equal((await invoke(connectors,{method:'GET',url:'/api/connectors/unknown'})).status,404);
});

test('legacy progress client rejects every operation without authentication or transport', async t => {
  const fetch = t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected transport');});
  const {requestPassportProgress}=loadSource('src/lib/passportProgressClient.ts');
  for(const body of [undefined,{action:'plan'},{action:'inspect'},{action:'review'}])
    await assert.rejects(requestPassportProgress('owner',body),/retired/i);
  assert.equal(fetch.mock.callCount(),0);
});

test('retired share/export implementations are not packaged as callable modules', () => {
  for (const file of ['src/lib/passportShare.ts','src/lib/passportShareActions.ts','src/lib/passportSquare.ts',
    'src/lib/passportSquareMaterials.ts','src/lib/passportHoloExport.ts','server/passport.ts',
    'api/_lib/passport-runtime.mjs','scripts/build-passport-runtime.mjs']) {
    assert.equal(existsSync(new URL('../'+file,import.meta.url)),false,file);
  }
});
