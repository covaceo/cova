// PostgreSQL WASM in memory; deliberately no DSN, API client, environment file or external service.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {CURRENT_PRIVACY_VERSION,CURRENT_TERMS_VERSION} from '../api/_lib/legal-policy.js';
export const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
export const account='Tradovate:17', trade='execution:23', other='Tradovate:18';
const ddl=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
export async function install(db){
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
    grant usage on schema auth to authenticated;
    alter default privileges grant execute on functions to anon, authenticated, service_role;
    alter default privileges grant all on tables to anon, authenticated, service_role;`);
  for(const path of ['supabase/migrations/20260807010000_auth_policy_acceptances.sql','docs/workspace-production-proposal.sql','docs/workspace-conflict-errors.sql','supabase/migrations/20261210010000_trade_journal_reviews.sql']) await db.exec(ddl(path));
  const migration='supabase/migrations/20261210020000_trade_setup_library.sql';
  if(existsSync(new URL('../'+migration,import.meta.url))) await db.exec(ddl(migration));
  await db.exec(ddl('supabase/migrations/20261210030000_explicit_trading_account_removal.sql'));
  for(const id of [A,B]){
    await db.query('insert into auth.users values ($1)',[id]);
    await db.query("insert into public.workspace_settings(owner_id,disclosure_version) values ($1,'workspace-cloud-v1')",[id]);
    await db.query("insert into public.policy_acceptances(user_id,terms_version,privacy_version,source) values($1,$2,$3,'web-signup')",[id,CURRENT_TERMS_VERSION,CURRENT_PRIVACY_VERSION]);
    for(const [acc,t] of [[account,trade],[account,'second'],[other,'elsewhere']]) await db.query(`insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload) values($1,'trade',$2,$3,1,1,$4::jsonb)`,[id,t,acc,JSON.stringify({id:t,source:{provider:'Tradovate',accountId:acc.split(':')[1]}})]);
  }
}
export async function member(db,id=A){await db.exec('reset role; set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
export const list=async(db,a=account,t=trade)=>(await db.query('select public.cova_trade_setup_list($1,$2) as r',[a,t])).rows[0].r;
export const create=async(db,setup,a=account,t=trade)=>(await db.query('select public.cova_trade_setup_create($1,$2,$3::jsonb) as r',[a,t,JSON.stringify(setup)])).rows[0].r;
export const draft=(name,criteria='',invalidation='')=>({name,criteria,invalidation});
async function namedReimport(db){
  const named='Tradovate:19', sibling='Tradovate:20', old='tradovate-19:old', fresh='tradovate-19:fresh', keep='tradovate-20:keep';
  const blank={saw:'',did:'',change:'',images:[]};
  const row=(kind,recordId,accountId,payload)=>({kind,recordId,accountId,payload,schemaVersion:1,expectedRevision:0,deleted:false});
  const nickname=row('account',named,named,{name:'Named history'});
  const execution=(id,a=named)=>row('trade',id,a,{id,date:'2026-11-30',market:'ES',side:'Long',contracts:1,
    entry:100,exit:101,pnl:50,risk:0,riskStatus:'missing',setup:'',notes:'Synthetic trade',
    source:{provider:'Tradovate',accountId:a.split(':')[1],pnlBasis:'gross_before_fees'}});
  const result=async(sql,args)=>(await db.query(sql,args)).rows[0].r;
  const service=()=>db.exec('reset role; set role service_role');
  const apply=async(owner,rows)=>{
    await service();
    return result('select public.cova_apply_workspace_plan($1,$2,$3,$4,null,null) r',[owner,crypto.randomUUID(),'0'.repeat(64),JSON.stringify(rows)]);
  };
  const revision=()=>result('select revision as r from public.workspace_settings where owner_id=$1',[A]);
  const remove=async(rev,id=crypto.randomUUID())=>{
    await service();
    return result('select public.cova_remove_trading_account($1,$2,$3,$4) r',[A,named,rev,id]);
  };
  const read=(a,t)=>result('select public.cova_trade_review_read($1,$2) r',[a,t]);
  const save=(a,t,expected,saw)=>result('select public.cova_trade_review_save($1,$2,$3,$4) r',[a,t,expected,JSON.stringify({...blank,saw})]);
  const denied=async(a,t)=>{
    for(const fn of [()=>read(a,t),()=>save(a,t,0,'stale'),()=>list(db,a,t),()=>create(db,draft('stale'),a,t)])
      await assert.rejects(fn,{code:'42501',message:'review_unavailable'});
  };
  const seed=async(owner,a,t,label)=>{
    await member(db,owner);await create(db,draft(label),a,t);return save(a,t,0,label);
  };
  await apply(A,[nickname,execution(old),execution(keep,sibling)]);
  await apply(B,[nickname,execution(old)]);
  const retained=await seed(B,named,old,'Other member'), neighbor=await seed(A,sibling,keep,'Sibling');
  const erased=await seed(A,named,old,'Removed');
  const rev=await revision(), op=crypto.randomUUID(), receipt=await remove(rev,op);
  await db.exec('reset role');
  assert.equal(await result(`select (select count(*) from cova_review_private.reviews where owner_id=$1 and account_id=$2)
    + (select count(*) from cova_review_private.trade_setups where owner_id=$1 and account_id=$2) = 0 as r`,[A,named]),true);
  await member(db);await denied(named,old);
  // Neither an old client nor one holding the current tombstone revision can restore either record.
  for(const record of [nickname,execution(old)]){
    await assert.rejects(()=>apply(A,[{...record,expectedRevision:1}]),{code:'PT409',message:'revision_conflict'});
    await assert.rejects(()=>apply(A,[{...record,expectedRevision:2}]),{code:'PT409',message:'deleted_record'});
  }
  await apply(A,[execution(fresh)]);
  assert.equal(await result(`select count(*)=2 as r from public.workspace_records where owner_id=$1 and account_id=$2
    and kind in ('trade','account') and deleted_at is not null and revision=2 and payload='{}'`,[A,named]),true);
  await member(db);await denied(named,old);await denied(sibling,fresh);await denied(named,keep);
  await member(db,B);await denied(named,fresh);await member(db);
  console.log('PASS named account removed: old content physically erased, both tombstones retained, new trade synced, stale and mismatched scopes denied');
  const setup=draft('Fresh'), checks=[];
  for(const fn of [()=>read(named,fresh),()=>list(db,named,fresh),()=>save(named,fresh,0,'Fresh'),()=>create(db,setup,named,fresh)])
    checks.push(await fn().then(value=>({value}),e=>({error:e.code||e.name})));
  assert.deepEqual(checks.map(c=>c.error??'ok'),['ok','ok','ok','ok'],'named reimport: read, list, save, create');
  const [initial,empty,saved,created]=checks.map(c=>c.value);
  assert.deepEqual(initial,{revision:0,review:blank});assert.deepEqual(empty,[]);
  assert.ok(saved.revision>erased.revision);assert.deepEqual(saved.review,{...blank,saw:'Fresh'});assert.deepEqual(created,setup);
  await assert.rejects(()=>save(named,fresh,erased.revision,'stale'),{code:'PT409',message:'revision_conflict'});
  assert.deepEqual(await remove(rev,op),receipt);await assert.rejects(()=>remove(rev),{code:'PT409'});
  await member(db);await denied(named,old);assert.deepEqual(await read(named,fresh),saved);assert.deepEqual(await list(db,named,fresh),[setup]);
  assert.deepEqual(await read(sibling,keep),neighbor);assert.deepEqual(await list(db,sibling,keep),[draft('Sibling')]);
  await member(db,B);assert.deepEqual(await read(named,old),retained);assert.deepEqual(await list(db,named,old),[draft('Other member')]);
  await member(db);await remove(await revision());
  const next='tradovate-19:next';await apply(A,[execution(next)]);await member(db);await denied(named,fresh);
  assert.deepEqual(await read(named,next),{revision:0,review:blank});assert.deepEqual(await list(db,named,next),[]);
  // An ordinary metadata tombstone is not a confirmed account removal, even for a later insert.
  await apply(B,[{...nickname,expectedRevision:1,deleted:true,payload:{}}]);await apply(B,[execution(next)]);
  await member(db,B);await denied(named,old);await denied(named,next);
  // Even the same owner/key needs a matching tombstone version. An old receipt cannot reauthorize it.
  await apply(A,[{...nickname,expectedRevision:2,deleted:true,payload:{}}]);
  await member(db);await denied(named,next);assert.deepEqual(await remove(rev,op),receipt);
  await member(db);await denied(named,next);
  console.log('PASS same-key named reimport twice: blank review, empty library, fresh saves, CAS/replay safety, sibling and owner isolation, ordinary and superseding tombstone denial');
}
export async function contract(db){
  await install(db);await namedReimport(db);await member(db);
  assert.deepEqual(await list(db),[]);
  assert.deepEqual(await create(db,draft('Breakout')),draft('Breakout'));
  assert.deepEqual(await list(db,account,'second'),[draft('Breakout')]);
  assert.deepEqual(await list(db,other,'elsewhere'),[]);
  await member(db,B);assert.deepEqual(await list(db),[]);
  console.log('PASS SQL create/list; authorized sibling trade sees the same library, other account and member see none');
  await member(db);
  assert.deepEqual(await create(db,{name:'\t\u00a0Straße\u3000'}),draft('Straße'));
  await assert.rejects(()=>create(db,draft(' STRASSE ')),{code:'PT409'});
  await create(db,draft('Élan'));
  await assert.rejects(()=>create(db,draft('e\u0301LAN')),{code:'PT409'});
  const boundary=draft('🙂'.repeat(60),'🙂'.repeat(300),'x'.repeat(600));
  assert.deepEqual(await create(db,boundary),boundary);
  for(const bad of [draft(' \t'),draft('x'.repeat(121)),draft('🙂'.repeat(61)),draft('bad','x'.repeat(601)),draft('bad','','🙂'.repeat(301)),{...draft('extra'),owner:A},null,{name:9},{name:'x',criteria:null}]) await assert.rejects(()=>create(db,bad),{code:'22023'});
  assert.deepEqual(await list(db),[draft('Breakout'),draft('Straße'),draft('Élan'),boundary]);
  console.log('PASS DB trimmed Unicode names, duplicate conflict, optional text, exact UTF-16 boundaries and deterministic response order');
  const denied=async(a=account,t=trade)=>{for(const op of [()=>list(db,a,t),()=>create(db,null,a,t)]) await assert.rejects(op,{code:'42501',message:'review_unavailable'});};
  const admin=async(sql,args=[])=>{await db.exec('reset role');await db.query(sql,args);await member(db);};
  for(const [a,t] of [[other,trade],[account,'missing'],['all',trade],[account,'demo-public']]) await denied(a,t);
  await member(db,'');await denied();await member(db);
  await admin('update public.workspace_settings set pending_manifest=\'{}\' where owner_id=$1',[A]);await denied();
  await admin('update public.workspace_settings set pending_manifest=null where owner_id=$1',[A]);
  await admin('update cova_review_private.required_policy set privacy=\'new-policy\'');await denied();
  await admin('update cova_review_private.required_policy set privacy=$1',[CURRENT_PRIVACY_VERSION]);
  await admin("update public.workspace_records set payload=jsonb_set(payload,'{source,accountId}', '\"999\"') where owner_id=$1 and record_id=$2",[A,trade]);await denied();
  await admin("delete from public.workspace_records where owner_id=$1 and kind='trade' and record_id=$2",[A,trade]);
  assert.equal((await list(db,account,'second')).length,4,'library survives removal of a selected trade');
  const named=`insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload) values($1,'account',$2,$2,1,1,'{}')`;
  await admin(named,[A,account]);assert.equal((await list(db,account,'second')).length,4,'adding display metadata preserves the library');
  await create(db,draft('other account'),other,'elsewhere');await member(db,B);await create(db,draft('other member'));await member(db);
  await admin("update public.workspace_records set deleted_at=now() where kind='account' and owner_id=$1 and record_id=$2",[A,account]);await denied(account,'second');
  await admin("update public.workspace_records set deleted_at=null where kind='account' and owner_id=$1 and record_id=$2",[A,account]);assert.deepEqual(await list(db,account,'second'),[],'account tombstone must erase setups');
  await create(db,draft('fresh'),account,'second');await admin("delete from public.workspace_records where kind='account' and owner_id=$1 and record_id=$2",[A,account]);assert.deepEqual(await list(db,account,'second'),[]);
  assert.deepEqual(await list(db,other,'elsewhere'),[draft('other account')]);
  await admin('delete from public.workspace_settings where owner_id=$1',[A]);await denied(other,'elsewhere');
  await admin("insert into public.workspace_settings(owner_id,disclosure_version) values ($1,'workspace-cloud-v1')",[A]);assert.deepEqual(await list(db,other,'elsewhere'),[]);
  await member(db,B);assert.deepEqual(await list(db),[draft('other member')]);
  await db.exec('reset role');
  assert.equal((await db.query("select relrowsecurity from pg_class where oid='cova_review_private.trade_setups'::regclass")).rows[0].relrowsecurity,true);
  for(const role of ['anon','authenticated','service_role']){
    for(const privilege of ['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) assert.equal((await db.query("select has_table_privilege($1,'cova_review_private.trade_setups',$2) as ok",[role,privilege])).rows[0].ok,false);
    assert.equal((await db.query("select has_function_privilege($1,'cova_review_private.prune_setup_account()','EXECUTE') as ok",[role])).rows[0].ok,false);
  }
  for(const role of ['anon','authenticated','service_role']){
    await db.exec(`reset role; set role ${role}`);
    await assert.rejects(()=>db.query('select * from cova_review_private.trade_setups'),{code:'42501'});
    for(const signature of ['public.cova_trade_setup_list(text,text)','public.cova_trade_setup_create(text,text,jsonb)']) assert.equal((await db.query("select has_function_privilege(current_user,$1,'EXECUTE') as ok",[signature])).rows[0].ok,role==='authenticated');
  }
  console.log('PASS consent, pinned policy, parent, anonymous and ACL gates; trade independence, named account tombstone/hard delete and workspace cascade');
  await member(db,B);
  for(let i=1;i<256;i++) await create(db,draft('slot-'+i));
  await assert.rejects(()=>create(db,draft('full')),{code:'PT413'});await assert.rejects(()=>create(db,draft('OTHER MEMBER')),{code:'PT409'});
  assert.equal((await list(db)).length,256);assert.deepEqual(await create(db,draft('still available'),other,'elsewhere'),draft('still available'));
  await db.exec('reset role');await db.query('delete from auth.users where id=$1',[B]);
  assert.equal((await db.query('select count(*)::int as n from cova_review_private.trade_setups where owner_id=$1',[B])).rows[0].n,0);
  console.log('PASS bounded SQL account capacity, atomic rejection and user-deletion cascade');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const db=new PGlite({extensions:{pgcrypto}});
  try {await contract(db);} catch(e){console.error(e.code||e.name,e.message);process.exitCode=1;} finally{await db.close();}
}
