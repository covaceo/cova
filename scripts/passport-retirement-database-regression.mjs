import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// In-memory PostgreSQL only. No credentials or remote connection.
test('retirement closes direct table/RPC privileges without changing history or owner-deletion cascades', async () => {
  const db = new PGlite();
  const owner = '11111111-1111-4111-8111-111111111111';
  const tables = ['passport_rule_plans','passport_session_reviews','passport_reward_days'];
  const functions = ['passport_save_plan(uuid,jsonb)','passport_progress_snapshot(uuid)','passport_commit_review(uuid,date,text,text,integer,text,text,timestamptz,integer)'];
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
      grant usage on schema auth to authenticated; insert into auth.users values ('${owner}');`);
    await db.exec(readFileSync('supabase/migrations/20260923010000_passport_progress.sql','utf8'));
    await db.exec(`set role authenticated; select public.passport_save_plan('${owner}','{"maxContracts":1,"maxTradeLoss":null,"maxDailyLoss":null,"maxLossStreak":null}');
      reset role; set role service_role; select public.passport_commit_review('${owner}','2026-01-01','local','Existing owner review',15,'saved',repeat('a',64),null,0); reset role;`);
    const archive=async()=>Promise.all(tables.map(async table=>(await db.query('select * from public.'+table)).rows));
    const before=await archive();assert.ok(before.every(rows=>rows.length===1));
    const migration='supabase/migrations/20261201010000_retire_passport_access.sql';
    if(existsSync(migration)) await db.exec(readFileSync(migration,'utf8'));
    for(const role of ['anon','authenticated','service_role']) {
      for(const fn of functions) assert.equal((await db.query("select has_function_privilege($1,$2,'EXECUTE') as allowed",[role,fn])).rows[0].allowed,false,role+' '+fn);
      for(const table of tables) assert.equal((await db.query("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') as allowed",[role,table])).rows[0].allowed,false,role+' '+table);
    }
    assert.deepEqual(await archive(),before);
    await db.exec(`delete from auth.users where id='${owner}'`); // Verify existing privacy cascade on fixture only.
    assert.deepEqual(await archive(),[[],[],[]]);
  } finally { await db.close(); }
});
