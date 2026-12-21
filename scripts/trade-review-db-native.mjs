// Native multi-backend test. Starts/stops a fresh password-protected loopback cluster;
// intentionally no DSN, hosted mode, package installation, or connection to an existing DB.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { join, isAbsolute } from 'node:path';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync, realpathSync, existsSync, openSync, closeSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { restSmoke } from './trade-review-db-rest.mjs';
import { runContract } from './trade-review-db-regression.mjs';
import { CURRENT_TERMS_VERSION, CURRENT_PRIVACY_VERSION } from '../api/_lib/legal-policy.js';

const [bindir,driverDir,scratch,restBinary]=process.argv.slice(2);
if(!bindir || !driverDir || !scratch || ![bindir,driverDir,scratch].every(x=>isAbsolute(x))) throw Error('Usage: node scripts/trade-review-db-native.mjs <absolute-pg-bin> <absolute-pg-driver-prefix> <absolute-scratch-dir> [absolute-postgrest-binary]');
const { Client }=createRequire(join(driverDir,'package.json'))('pg');
const dir=mkdtempSync(join(scratch,'review-db-')), data=join(dir,'data'), pwfile=join(dir,'password');
const password=randomBytes(32).toString('hex'), user='fixture_owner', sockets=[];
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.toUpperCase().startsWith('PG')));
const toolLog=join(dir,'tools.log');
const run=(cmd,args)=>{
  // On Windows a spawned postmaster can inherit pg_ctl's pipe and keep spawnSync waiting after pg_ctl exits.
  const fd=openSync(toolLog,'a');
  try {execFileSync(join(bindir,cmd+(process.platform==='win32'?'.exe':'')),args,{env,cwd:dir,windowsHide:true,timeout:45000,stdio:['ignore',fd,fd]});}
  finally {closeSync(fd);}
};
const portProbe=createServer(); await new Promise((ok,fail)=>portProbe.once('error',fail).listen(0,'127.0.0.1',ok));
const {port}=portProbe.address(); await new Promise(ok=>portProbe.close(ok));
let started=false;
const connect=async()=>{const c=new Client({host:'127.0.0.1',port,user,password,database:'postgres',ssl:false,connectionTimeoutMillis:5000});await c.connect();sockets.push(c);return c;};
try {
  writeFileSync(pwfile,password+'\n',{mode:0o600});
  run('initdb',['-D',data,'-U',user,'--pwfile='+pwfile,'--auth=scram-sha-256','--locale=C','--encoding=UTF8','--no-sync']);
  rmSync(pwfile);
  run('pg_ctl',['-D',data,'-l',join(dir,'postgres.log'),'-o',`-h 127.0.0.1 -p ${port} -c statement_timeout=15000 -c log_min_error_statement=panic`, '-w','start']); started=true;
  const admin=await connect();
  assert.equal(realpathSync((await admin.query('show data_directory')).rows[0].data_directory),realpathSync(data));
  // Send simple-query scripts and parameterized single statements through the same contract as PGlite.
  await runContract({exec:s=>admin.query(s),query:(s,p)=>admin.query(s,p)});
  await admin.query('reset role');
  if(restBinary) {
    assert.ok(isAbsolute(restBinary),'PostgREST binary must have an absolute path');
    await restSmoke({admin,port,binary:restBinary,bindir,cwd:dir,fixtureUser:'22222222-2222-4222-8222-222222222222'});
  }
  const C='33333333-3333-4333-8333-333333333333', blank={saw:'',did:'',change:'',images:[]};
  await admin.query('insert into auth.users values ($1)',[C]);
  await admin.query("insert into public.workspace_settings(owner_id,disclosure_version) values ($1,'workspace-cloud-v1')",[C]);
  await admin.query("insert into public.policy_acceptances(user_id,terms_version,privacy_version,source) values($1,$2,$3,'web-signup')",[C,CURRENT_TERMS_VERSION,CURRENT_PRIVACY_VERSION]);
  await admin.query(`insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload)
    values ($1,'account','local','local',1,1,'{"name":"fixture"}')`,[C]);
  await admin.query(`insert into public.workspace_records(owner_id,kind,record_id,account_id,schema_version,revision,payload)
    select $1,'trade','t'||i,'local',1,1,jsonb_build_object('id','t'||i) from generate_series(1,257) i`,[C]);
  const a=await connect(), b=await connect(), w=await connect();
  for(const c of [a,b]) {await c.query('set role authenticated'); await c.query("select set_config('request.jwt.claim.sub',$1,false)",[C]);}
  const read=async(c,t='t1')=>(await c.query("select public.cova_trade_review_read('local',$1) as r",[t])).rows[0].r;
  const save=async(c,t,rev,review)=>(await c.query("select public.cova_trade_review_save('local',$1,$2,$3::jsonb) as r",[t,rev,JSON.stringify(review)])).rows[0].r;
  // Observe the actual blocking PID on the server before releasing the holder. A timing delay is not evidence of a lock.
  const observed=async(holder,waiter,op)=>{
    const [h,q]=[holder.processID,waiter.processID]; assert.notEqual(h,q);
    const outcome=op().then(value=>({value}),err=>({err})); const deadline=Date.now()+5000;
    for(;;) {
      if((await admin.query('select $1::int=any(pg_blocking_pids($2::int)) as blocked',[h,q])).rows[0].blocked) break;
      assert.ok(Date.now()<deadline,'expected waiter backend to block on holder'); await delay(15);
    }
    await holder.query('commit'); return outcome;
  };
  const [r1,r2]=await Promise.all([read(a),read(b)]); assert.equal(r1.revision,0); assert.deepEqual(r1,r2);
  await a.query('begin'); const winner=await save(a,'t1',r1.revision,{...blank,did:'A'});
  const conflict=await observed(a,b,()=>save(b,'t1',r2.revision,{...blank,did:'B'})); assert.equal(conflict.err?.code,'PT409');
  assert.deepEqual(await read(b),winner); console.log('PASS independent concurrent backend reads and blocked same-revision saves: one winner, one HTTP 409');
  // A write not taking the workspace advisory lock still owns the parent row lock.
  await w.query('begin'); await w.query("update public.workspace_records set deleted_at=now() where owner_id=$1 and kind='trade' and record_id='t1'",[C]);
  assert.equal((await observed(w,b,()=>save(b,'t1',winner.revision,blank))).err?.code,'42501');
  await w.query("update public.workspace_records set deleted_at=null where owner_id=$1 and kind='trade' and record_id='t1'",[C]);
  assert.equal((await read(a)).revision,0);
  // Read's policy lock holds through transaction completion even against an independent revocation.
  await a.query('begin'); await read(a);
  const revoke=await observed(a,w,()=>w.query('delete from public.policy_acceptances where user_id=$1',[C])); assert.equal(revoke.value?.rowCount,1);
  await assert.rejects(()=>read(b),{code:'42501'});
  await w.query("insert into public.policy_acceptances(user_id,terms_version,privacy_version,source) values($1,$2,$3,'web-signup')",[C,CURRENT_TERMS_VERSION,CURRENT_PRIVACY_VERSION]);
  console.log('PASS non-cooperating tombstone vs pending save, read vs independent policy revocation; no resurrection');
  await w.query(`insert into cova_review_private.reviews(owner_id,account_id,trade_id,revision,review)
    select $1,'local','t'||i,1,$2::jsonb from generate_series(1,255) i`,[C,JSON.stringify(blank)]);
  await a.query('begin'); await save(a,'t256',0,blank);
  const over=await observed(a,b,()=>save(b,'t257',0,blank)); assert.equal(over.err?.code,'PT413');
  assert.equal((await read(b,'t257')).revision,0); assert.equal((await w.query('select count(*)::int as n from cova_review_private.reviews where owner_id=$1',[C])).rows[0].n,256);
  console.log('PASS independent concurrent writers to different trades at owner quota: persisted exactly 256; loser remains blank');
} catch(err) { console.error(err.code || err.name,err.message,existsSync(toolLog)?readFileSync(toolLog,'utf8').slice(-1200):''); process.exitCode=1; }
finally {
  for(const client of sockets) await client.end();
  if(started || existsSync(join(data,'postmaster.pid'))) run('pg_ctl',['-D',data,'-m','immediate','-w','stop']);
  rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});
}
