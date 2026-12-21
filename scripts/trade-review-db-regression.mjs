// Offline only: no DSN, HTTP, real JWT, or persistent database.
import assert from 'node:assert/strict';
import { exactSizeJpeg } from './trade-review-db-jpeg-fixture.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { CURRENT_PRIVACY_VERSION, CURRENT_TERMS_VERSION } from '../api/_lib/legal-policy.js';
const sql = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const migration = 'supabase/migrations/20261210010000_trade_journal_reviews.sql';
export async function runContract(db) {
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const acc='Tradovate:12', other='Tradovate:19', trade='tradovate-12:fixture';
const blank={saw:'',did:'',change:'',images:[]}, zero={revision:0,review:blank};
const query=async (q,p=[]) => (await db.query(q,p)).rows;
const read=async (a=acc,t=trade) => (await query('select public.cova_trade_review_read($1,$2) as result',[a,t]))[0].result;
const save=async (expected,review,a=acc,t=trade) => (await query('select public.cova_trade_review_save($1,$2,$3,$4::jsonb) as result',[a,t,expected,JSON.stringify(review)]))[0].result;
const admin=() => db.exec('reset role');
async function member(id=A) {
  await db.exec('reset role; set role authenticated');
  await query("select set_config('request.jwt.claim.sub',$1,false)",[id]);
}
async function consent(id) {await query("insert into public.workspace_settings(owner_id,disclosure_version) values ($1,'workspace-cloud-v1')",[id]);}
async function policy(id,terms=CURRENT_TERMS_VERSION,privacy=CURRENT_PRIVACY_VERSION) {await query(`insert into public.policy_acceptances(user_id,terms_version,privacy_version,source) values ($1,$2,$3,'web-signup')`,[id,terms,privacy]);}
async function parent(id,k,rec,acct,payload) {await query('insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload) values ($1,$2,$3,$4,1,1,$5::jsonb)',[id,k,rec,acct,JSON.stringify(payload)]);}
const account=(id,key) => parent(id,'account',key,key,{name:'Synthetic account'});
const brokerTrade=(id,key=acc,t=trade) => parent(id,'trade',t,key,{id:t,source:{provider:'Tradovate',accountId:key.slice('Tradovate:'.length)}});
const denies=(fn,code,message) => assert.rejects(fn,err=>{assert.equal(err.code,code);assert.equal(err.message,message);return true;});
const denied=fn=>denies(fn,'42501','review_unavailable');
  console.log((await query('select version() as v'))[0].v);
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claim.sub',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
    grant usage on schema auth to authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;`);
  await db.exec(sql('supabase/migrations/20260807010000_auth_policy_acceptances.sql'));
  await db.exec(sql('docs/workspace-production-proposal.sql'));
  await db.exec(sql('docs/workspace-conflict-errors.sql'));
  if(existsSync(new URL('../'+migration,import.meta.url))) await db.exec(sql(migration));
  await query('insert into auth.users values ($1),($2)',[A,B]);
  for(const id of [A,B]) {await consent(id); await policy(id); await account(id,acc); await account(id,other); await brokerTrade(id);}
  await member();
  assert.deepEqual(await read(),zero);
  await denied(()=>read(other)); await denied(()=>read(acc,'missing'));
  await member(''); await denied(()=>read());
  console.log('PASS authorized exact account/trade is blank; different account, absent trade and missing identity return the same denial');
  await member();
  const first={...blank,saw:'Quiet morning',change:'Wait for confirmation'}, second={...first,did:'Waited'};
  assert.deepEqual(await save(0,first),{revision:1,review:first});
  await member(); const device1=await read(); await member(); const device2=await read();
  assert.deepEqual(device1,device2);
  assert.deepEqual(await save(device1.revision,second),{revision:2,review:second});
  await denies(()=>save(device2.revision,first),'PT409','revision_conflict');
  await member(B); assert.deepEqual(await read(),zero); await save(0,{...blank,saw:'B only'});
  await member(A); assert.deepEqual(await read(),{revision:2,review:second});
  await denied(()=>save(0,first,other)); await denied(()=>save(999,null,acc,'absent'));
  const bad=fn=>denies(fn,'22023','invalid_review');
  for(const review of [null,{},[], {...blank, owner:A},{...blank, saw:null},{...blank, did:1}, {...blank,change:'x'.repeat(1201)}, {...blank,images:'[]'}]) await bad(()=>save(2,review));
  await bad(()=>save(null,first)); await bad(()=>save(-1,first));
  assert.deepEqual(await read(),{revision:2,review:second});
  console.log('PASS two logical clients, explicit CAS, owner isolation, closed text schema and rejection rollback');
  // Real Chromium canvas (sRGB ICC included). Pillow's baseline JFIF is also exercised without APP2.
  const prefix='data:image/jpeg;base64,', jpeg=prefix+'/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAgFBgcGBQgHBgcJCAgJDBMMDAsLDBgREg4THBgdHRsYGxofIywlHyEqIRobJjQnKi4vMTIxHiU2OjYwOiwwMTD/2wBDAQgJCQwKDBcMDBcwIBsgMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDD/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCKAWAB/9k=';
  const altJpeg=prefix+'/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCKAVYN/9k=';
  const images=[jpeg,altJpeg,jpeg].map(data=>({id:crypto.randomUUID(),data}));
  const full={...blank,saw:'a'.repeat(1200),did:'b'.repeat(1200),change:'c'.repeat(1200),images};
  assert.deepEqual(await save(2,full),{revision:3,review:full}); assert.deepEqual((await read()).review,full);
  const withImages=items=>save(3,{...blank,images:items});
  const encoded=b=>prefix+Buffer.from(b).toString('base64');
  const raw=Buffer.from(jpeg.slice(prefix.length),'base64');
  const dim=Buffer.from(raw); dim.writeUInt16BE(65535,dim.indexOf(Buffer.from('ffc0','hex'))+5);
  for(const data of [null,'blob:fixture','https://invalid.test/no',jpeg.replace('jpeg','svg+xml'),encoded('<svg/>'),encoded([255,216,255,217]),
    encoded(Buffer.concat([raw.subarray(0,2),Buffer.from('<svg/>'),raw.subarray(-2)])),encoded(raw.subarray(0,-2)),encoded(Buffer.concat([raw,Buffer.from('trailing')])),encoded(dim),
    encoded(Buffer.concat([raw.subarray(0,-2),Buffer.from('ffd8','hex'),raw.subarray(-2)])),prefix+'AAAA$===',jpeg+'\n',encoded(Buffer.alloc(350*1024+1))]) await bad(()=>withImages([{...images[0],data}]));
  for(const items of [[null],[{id:'x',data:jpeg}],[{...images[0],url:'extra'}],[images[0],images[0]],
    [images[0],{...images[0],id:images[0].id.toUpperCase()}],[...images,images[0]]]) await bad(()=>withImages(items));
  assert.deepEqual(await read(),{revision:3,review:full});
  console.log('PASS two actual JPEG encoders, 0–3 images, 1200-character boundary, canonical base64, size/shape/signature/frame/scan/EOI, URL and duplicate rejection');
  // Deleting or moving a parent and recreating its exact ID cannot hydrate old data.
  const edit=async(q,args=[])=>{await admin();await query(q,args);await member();};
  const toggle=(kind,id,deleted)=>edit('update public.workspace_records set deleted_at=case when $4 then now() else null end where owner_id=$1 and kind=$2 and record_id=$3',[A,kind,id,deleted]);
  await toggle('trade',trade,true); await denied(()=>read()); await denied(()=>save(3,blank));
  await toggle('trade',trade,false); assert.deepEqual(await read(),zero);
  const replacement=await save(0,first); assert.ok(replacement.revision>3,'old revision cannot alias a recreated trade');
  await denies(()=>save(3,blank),'PT409','revision_conflict');
  await toggle('account',acc,true); await denied(()=>read()); await toggle('account',acc,false); assert.deepEqual(await read(),zero);
  await save(0,first);
  await edit("update public.workspace_records set account_id=$2 where owner_id=$1 and kind='trade' and record_id=$3",[A,other,trade]);
  await denied(()=>read(other)); await denied(()=>read());
  await edit("update public.workspace_records set account_id=$2 where owner_id=$1 and kind='trade' and record_id=$3",[A,acc,trade]); assert.deepEqual(await read(),zero);
  for(const kind of ['trade','account','workspace']) {
    await save(0,first); await admin();
    if(kind==='workspace') {await query('delete from public.workspace_settings where owner_id=$1',[A]); await consent(A);}
    else {await query('delete from public.workspace_records where owner_id=$1 and kind=$2 and record_id=$3',[A,kind,kind==='trade'?trade:acc]);
      if(kind==='trade') await brokerTrade(A); else await account(A,acc);}
    await member(); assert.deepEqual(await read(),zero);
  }
  await member(B); assert.equal((await read()).review.saw,'B only'); await member(A);
  console.log('PASS trade/account soft-delete + revival, reassignment, exact hard delete + recreation, consent cascade and no cross-owner cleanup');
  const snap=await save(0,first);
  const checks=async()=>{await denied(()=>read()); await denied(()=>save(0,null));};
  await edit('delete from public.policy_acceptances where user_id=$1',[A]); await checks();
  await admin(); await policy(A,CURRENT_TERMS_VERSION,'2025-01-01'); await policy(A,'2099-01-01',CURRENT_PRIVACY_VERSION); await member(); await checks();
  await admin(); await policy(A); await member(); assert.equal((await read()).revision,snap.revision);
  await edit("update public.workspace_settings set pending_manifest='{}' where owner_id=$1",[A]); await checks();
  await edit('update public.workspace_settings set pending_manifest=null where owner_id=$1',[A]);
  await edit('update cova_review_private.required_policy set privacy=$1',['2099-01-01']); await checks();
  await edit('update cova_review_private.required_policy set privacy=$1',[CURRENT_PRIVACY_VERSION]);
  await admin(); assert.deepEqual(await query('select terms,privacy from cova_review_private.required_policy'),[{terms:CURRENT_TERMS_VERSION,privacy:CURRENT_PRIVACY_VERSION}]);
  await query('delete from public.workspace_settings where owner_id=$1',[A]); await member(); await checks();
  await admin(); await consent(A); await member(); assert.deepEqual(await read(),zero);
  for(const [key,id,p] of [['local','csv-a',{}],['Manual:'+A,'manual-test',{manual:{accountKey:'Manual:'+A}}],
    ['Rithmic:abcdefghijklmnopqrst:SIM','rithmic-test',{source:{provider:'Rithmic',accountKey:'abcdefghijklmnopqrst',accountId:'SIM'}}]]) {
    await admin(); await parent(A,'trade',id,key,{id,...p}); await member();
    assert.deepEqual(await read(key,id),zero,'a real synced trade does not require a display name');
    const unnamed=await save(0,{...blank,did:'No account nickname'},key,id);
    await member(B); await denied(()=>read(key,id)); await member(A); await denied(()=>read(other,id));
    await admin(); await account(A,key); await member(); assert.deepEqual(await read(key,id),unnamed,'adding a nickname must preserve existing review');
    await toggle('account',key,true); await denied(()=>read(key,id)); await toggle('account',key,false); assert.deepEqual(await read(key,id),zero);
  }
  await admin();
  assert.equal((await query("select relrowsecurity from pg_class where oid='cova_review_private.confirmed_account_removals'::regclass"))[0].relrowsecurity,true);
  const rpcNames=['public.cova_trade_review_read(text,text)','public.cova_trade_review_save(text,text,integer,jsonb)'];
  const helpers=(await query("select oid::regprocedure::text as n from pg_proc where pronamespace='cova_review_private'::regnamespace")).map(x=>x.n);
  for(const role of ['authenticated','anon','service_role']) {
    for(const [i,n] of [...rpcNames,...helpers].entries()) assert.equal((await query("select has_function_privilege($1,$2,'EXECUTE') as ok",[role,n]))[0].ok,i<2 && role==='authenticated',role+':'+n);
    for(const table of ['reviews','revision_clock','required_policy','confirmed_account_removals']) {
      assert.equal((await query("select has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') as ok",[role,'cova_review_private.'+table]))[0].ok,false);
    }
    await db.exec('set role '+role);
    for(const q of ['select * from cova_review_private.reviews','delete from cova_review_private.reviews','update cova_review_private.required_policy set privacy=privacy']) await assert.rejects(()=>db.exec(q),{code:'42501'});
    if(role!=='authenticated') {await assert.rejects(()=>read(),{code:'42501'}); await assert.rejects(()=>save(0,blank),{code:'42501'});}
    await admin();
  }
  await member();
  console.log('PASS explicit current policy pair and rotation, consent/pending, unnamed synced trades and optional account metadata, provider/manual/local linkage, no direct table or helper bypass even with broad initial default grants');
  const largest=encoded(exactSizeJpeg(350*1024));
  const maxGallery={...blank,images:images.map(im=>({...im,data:largest}))};
  await bad(()=>save(0,{...blank,images:[{...images[0],data:encoded(exactSizeJpeg(350*1024+1))}]}));
  const largeSave=await save(0,maxGallery); assert.equal(largeSave.review.images[2].data,largest);
  // For quota setup clone the already RPC-validated maximal review, not compressed pg_column_size estimates.
  await admin();
  const reviewBytes=(await query('select octet_length(review::text) as n from cova_review_private.reviews where owner_id=$1',[A]))[0].n;
  const capacity=Math.floor(64*1024*1024/reviewBytes);
  await query(`insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload)
    select $1,'trade','quota-'||i,$2,1,1,jsonb_build_object('id','quota-'||i,'source',jsonb_build_object('provider','Tradovate','accountId','12')) from generate_series(1,257) i`,[A,acc]);
  await query(`insert into cova_review_private.reviews(owner_id,account_id,trade_id,revision,review)
    select r.owner_id,r.account_id,'quota-'||i,r.revision,r.review from cova_review_private.reviews r cross join generate_series(1,$2::int-1) i where r.owner_id=$1`,[A,capacity]);
  await member(); const qid='quota-'+capacity;
  const quota=fn=>denies(fn,'PT413','review_quota_exceeded');
  await quota(()=>save(0,maxGallery,acc,qid)); assert.deepEqual(await read(acc,qid),zero);
  const reduced=await save(largeSave.revision,blank); assert.equal(reduced.review.images.length,0);
  assert.ok((await save(0,maxGallery,acc,qid)).revision>reduced.revision);
  await admin(); await query('delete from cova_review_private.reviews where owner_id=$1',[A]); await member();
  for(let i=1;i<=256;i++) await save(0,first,acc,'quota-'+i);
  await quota(()=>save(0,first,acc,'quota-257'));
  const atCap=await read(acc,'quota-256'); await save(atCap.revision,second,acc,'quota-256');
  await toggle('trade','quota-1',true); await save(0,first,acc,'quota-257');
  await member(B); await save((await read()).revision,first);
  await admin(); await query('delete from auth.users where id=$1',[A]);
  const left=await query('select (select count(*) from cova_review_private.reviews where owner_id=$1) + (select count(*) from cova_review_private.revision_clock where owner_id=$1) as n',[A]); assert.equal(Number(left[0].n),0);
  await member(B); assert.deepEqual((await read()).review,first);
  console.log('PASS exact valid 358400/358401-byte JPEG boundary; 64 MiB aggregate, 256 rows, in-place editing, freed budget, independent owner, owner erasure');
  const active=(await read()).revision;
  await bad(()=>save(active,{...blank,saw:'😀'.repeat(601)}));
  await bad(()=>save(active,{...blank,images:[{...images[0],id:'00000000-0000-0000-0000-000000000000'}]}));
  const largeDimension=Buffer.from(raw); largeDimension.writeUInt16BE(1801,largeDimension.indexOf(Buffer.from('ffc0','hex'))+5);
  await bad(()=>save(active,{...blank,images:[{...images[0],data:encoded(largeDimension)}]}));
  const legal=await save(active,{...blank,saw:'😀'.repeat(600)}); assert.equal(legal.review.saw.length,1200);
  console.log('PASS client parity: UTF-16 text, UUID versions/variant and max 1800 px edge');
  await admin();
  const acl=await query(`select p.proname,p.proconfig,p.prosecdef from pg_proc p where p.pronamespace='cova_review_private'::regnamespace or p.oid in ('public.cova_trade_review_read(text,text)'::regprocedure,'public.cova_trade_review_save(text,text,integer,jsonb)'::regprocedure)`);
  for(const f of acl) {assert.deepEqual(f.proconfig,['search_path=pg_catalog, pg_temp']); assert.equal(f.prosecdef,['prune_parent','cova_trade_review_read','cova_trade_review_save'].includes(f.proname));}
  console.log('PASS definer entrypoints and search paths pinned; no temp schema precedence over catalog types');
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  const db=new PGlite({extensions:{pgcrypto}});
  try { await runContract(db); } catch(err) { console.error(err.code || err.name,err.message); process.exitCode=1; } finally { await db.close(); }
}
