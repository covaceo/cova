import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceHandler } from '../api/workspace.js';

test('Ask context reads workspace only, never even requests retired tables', async () => {
  const owner = '11111111-1111-4111-8111-111111111111', reads = [];
  const handler = createWorkspaceHandler({enabled:()=>true,auth:async()=>({id:owner}),
    environment:()=>({WORKSPACE_SYNC_PROJECT_REF:'aaaaaaaaaaaaaaaaaaaa',SUPABASE_URL:'https://aaaaaaaaaaaaaaaaaaaa.supabase.co',ASK_COVA_ENABLED:'true',ASK_COVA_BETA_USER_ID:owner}),
    rest:async(path, options)=>{reads.push(path);assert.equal(options.body,undefined);
      if(path==='workspace_settings') return [{disclosure_version:'workspace-cloud-v1',revision:1,pending_manifest:null}];
      assert.equal(path,'workspace_records');return [];}});
  let status, body;
  await handler({method:'POST',url:'/api/workspace',body:{action:'ask_cova_context',owner,account:'local',range:'all'}},
    { setHeader(){},status(n){status=n;return this;},json(v){body=v;} });
  assert.equal(status,200); assert.deepEqual(body.workspaceRecords,[]); assert.ok(reads.includes('workspace_records'));
  assert.doesNotMatch(JSON.stringify(body), /passport/i);
});
