// Native end-to-end fixture. Never accepts a DSN, app environment file, or an existing endpoint.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomBytes,createHmac} from 'node:crypto';
import {createServer} from 'node:net';
import {get} from 'node:http';
import {join,isAbsolute,delimiter} from 'node:path';
import {createRequire} from 'node:module';
import {mkdtempSync,realpathSync,writeFileSync,rmSync,openSync,closeSync,existsSync} from 'node:fs';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright';
import {build} from 'vite';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';
import {install,member,A,B,account,trade,draft,create,list} from './trade-setup-library-db.mjs';
const [bin,driver,scratch,rest]=process.argv.slice(2);
assert.ok([bin,driver,scratch,rest].every(p=>p&&isAbsolute(p)), 'Usage: node scripts/trade-setup-library-native.mjs <absolute pg-bin> <absolute pg-driver-prefix> <absolute scratch> <absolute postgrest-executable>');
const {Client}=createRequire(join(driver,'package.json'))('pg');
const dir=mkdtempSync(join(scratch,'setup-db-')), data=join(dir,'data'), passfile=join(dir,'init-pass');
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG|^PATH$|^.*_PROXY$/i.test(k)));
env.PATH=bin+delimiter+process.env.PATH;
const run=(name,args)=>{const fd=openSync(join(dir,'tools.log'),'a');try{execFileSync(join(bin,name+(process.platform==='win32'?'.exe':'')),args,{env,cwd:dir,stdio:['ignore',fd,fd],timeout:45000,windowsHide:true});}finally{closeSync(fd);}};
async function localPort(){const s=createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const {port}=s.address();await new Promise(ok=>s.close(ok));return port;}
const port=await localPort(), user='test_owner', password=randomBytes(28).toString('hex'), clients=[];
async function connect(){const c=new Client({host:'127.0.0.1',port,user,password,database:'postgres',ssl:false,connectionTimeoutMillis:5000});await c.connect();clients.push(c);return c;}
const adapt=c=>({query:(s,p)=>c.query(s,p),exec:s=>c.query(s)});
let gateway,stopped,browser;
try {
  writeFileSync(passfile,password+'\n',{mode:0o600});run('initdb',['-D',data,'-U',user,'--pwfile='+passfile,'--auth=scram-sha-256','--locale=C','--encoding=UTF8','--no-sync']);rmSync(passfile);
  run('pg_ctl',['-D',data,'-l',join(dir,'server.log'),'-o',`-h 127.0.0.1 -p ${port} -c statement_timeout=15000 -c log_min_error_statement=panic`,'-w','start']);
  const admin=await connect();assert.equal(realpathSync((await admin.query('show data_directory')).rows[0].data_directory),realpathSync(data));
  await install(adapt(admin));
  const a=await connect(),b=await connect();await member(adapt(a));await member(adapt(b));
  async function blocked(holder,waiter,operation){
    const result=operation().then(value=>({value}),err=>({err}));
    const deadline=Date.now()+5000;
    for(;;){if((await admin.query('select $1::int=any(pg_blocking_pids($2::int)) as blocked',[holder.processID,waiter.processID])).rows[0].blocked)break;
      assert.ok(Date.now()<deadline,'expected backend to be blocked by holder');await delay(15);}
    await holder.query('commit');return result;
  }
  await a.query('begin');await create(adapt(a),draft('Straße'));
  const race=await blocked(a,b,()=>create(adapt(b),draft('STRASSE')));
  assert.equal(race.err?.code,'PT409');assert.deepEqual(await list(adapt(b)),[draft('Straße')]);
  await a.query('begin');await list(adapt(a));
  assert.equal((await blocked(a,b,async()=>{await b.query('reset role');return b.query('delete from public.policy_acceptances where user_id=$1',[A]);})).value.rowCount,1);
  await assert.rejects(()=>list(adapt(a)),{code:'42501'});
  console.log('PASS independent native PostgreSQL sessions: observed blocked duplicate create and policy revocation; no duplicate or stale authorized read');
  const gwPass=randomBytes(28).toString('hex'),secret=randomBytes(48).toString('hex'),restPort=await localPort(),origin=`http://127.0.0.1:${restPort}`;
  await admin.query(`create role setup_gateway login noinherit password '${gwPass}';grant anon,authenticated to setup_gateway;`);
  gateway=spawn(rest,[],{cwd:dir,windowsHide:true,stdio:'ignore',env:{...env,PGRST_DB_URI:`postgresql://setup_gateway:${gwPass}@127.0.0.1:${port}/postgres`,PGRST_DB_ANON_ROLE:'anon',PGRST_DB_SCHEMAS:'public',PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(restPort),PGRST_JWT_SECRET:secret,PGRST_LOG_LEVEL:'warn'}});
  stopped=once(gateway,'close').catch(()=>{});
  let ready=false;for(let i=0;i<100&&!ready;i++){assert.equal(gateway.exitCode,null,'PostgREST failed to start');ready=await new Promise(ok=>{const req=get(origin+'/',{agent:false},r=>{r.resume();ok(r.statusCode===200);});req.setTimeout(1000,()=>req.destroy());req.on('error',()=>ok(false));});if(!ready)await delay(50);}assert.ok(ready,'PostgREST did not become ready');
  const jwt=(sub,sid)=>{const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const msg=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub,session_id:sid,role:'authenticated',exp:Math.floor(Date.now()/1000)+120});return msg+'.'+createHmac('sha256',secret).update(msg).digest('base64url');};
  const result=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',define:{'import.meta.env.VITE_SUPABASE_URL':JSON.stringify(origin),'import.meta.env.VITE_SUPABASE_ANON_KEY':JSON.stringify('sb_publishable_fixture')},build:{write:false,lib:{entry:'src/lib/tradeSetupLibrary.ts',name:'setups',formats:['iife']}}});
  const bundle=(Array.isArray(result)?result[0]:result).output.find(x=>x.type==='chunk').code;
  browser=await chromium.launch({...workspaceBrowserOptions,args:[...workspaceBrowserOptions.args,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--no-proxy-server']});
  const responses=[];
  async function device(owner,sid){const ctx=await browser.newContext({serviceWorkers:'block'}),p=await ctx.newPage();
    await ctx.route('**/*',r=>{const {origin:o,pathname}=new URL(r.request().url());if(o!==origin)return r.abort();if(pathname==='/app')return r.fulfill({contentType:'text/html',body:'<meta charset=utf-8>'});
      if(['/rest/v1/rpc/cova_trade_setup_list','/rest/v1/rpc/cova_trade_setup_create'].includes(pathname))return r.continue({url:origin+pathname.slice('/rest/v1'.length)});return r.abort();});
    p.on('requestfailed',r=>console.error('Offline request failed:',new URL(r.url()).pathname,r.failure()?.errorText));
    p.on('response',r=>{if(r.request().method()==='POST')responses.push({status:r.status(),cache:r.headers()['cache-control']});});
    await p.goto(origin+'/app');await p.addScriptTag({content:bundle});
    await p.evaluate(({owner,sid,token,account,trade})=>{window.library=(t=trade)=>setups.createTradeSetupLibrary({owner,account,trade:t,mode:'cloud',current:()=>true,cloud:{sessionId:sid,verifiedToken:()=>token}});},{owner,sid,token:jwt(owner,sid),account,trade});return p;}
  const writer=await device(B,'first'),reader=await device(B,'second'),alien=await device(A,'revoked');
  assert.deepEqual(await reader.evaluate(()=>library().list()),[]);
  const stored=draft('Reclaim','Wait for close','Outside range');assert.deepEqual(await writer.evaluate(s=>library().create(s),stored),stored);
  assert.deepEqual(await reader.evaluate(()=>library('second').list()),[stored]);
  await assert.rejects(reader.evaluate(()=>library().create({name:'RECLAIM'})),/already exists/i);
  await assert.rejects(alien.evaluate(()=>library().list()));await assert.rejects(reader.evaluate(()=>library('missing parent').list()));
  assert.deepEqual(responses.map(x=>x.status),[200,200,200,409,403,403]);assert(responses.filter(x=>x.status===200).every(x=>x.cache==='private, no-store'));
  console.log('PASS Chromium → loopback PostgREST → native PostgreSQL: signed sessions, private/no-store create + list across two devices, 409 duplicate, 403 revoked policy and missing parent');
} finally {
  try{if(browser)await browser.close();if(gateway?.pid&&gateway.exitCode===null)gateway.kill();if(stopped)await stopped;}
  finally{try{await Promise.allSettled(clients.map(c=>c.end()));}finally{if(existsSync(join(data,'postmaster.pid')))run('pg_ctl',['-D',data,'-m','immediate','-w','stop']);rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:150});}}
}
