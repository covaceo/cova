// Used only by trade-review-db-native.mjs against its newly created cluster.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, createHmac } from 'node:crypto';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { delimiter } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

export async function restSmoke({admin, port, binary, bindir, cwd, fixtureUser}) {
  const dbPass=randomBytes(32).toString('hex'), jwtSecret=randomBytes(48).toString('hex');
  // SQL identifiers are fixed; the only interpolated value is generated hex, not caller input.
  await admin.query(`create role fixture_gateway login noinherit password '${dbPass}'; grant anon, authenticated to fixture_gateway;`);
  const probe=createServer(); await new Promise((ok,fail)=>probe.once('error',fail).listen(0,'127.0.0.1',ok));
  const restPort=probe.address().port; await new Promise(ok=>probe.close(ok));
  const url=`http://127.0.0.1:${restPort}`;
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG|^PGRST_|^PATH$|^.*_PROXY$/i.test(k)));
  const child=spawn(binary,[],{cwd,windowsHide:true,stdio:['ignore','ignore','pipe'],env:{...env,PATH:bindir+delimiter+process.env.PATH,
    PGRST_DB_URI:`postgresql://fixture_gateway:${dbPass}@127.0.0.1:${port}/postgres`,PGRST_DB_ANON_ROLE:'anon',PGRST_DB_SCHEMAS:'public',
    PGRST_SERVER_HOST:'127.0.0.1',PGRST_SERVER_PORT:String(restPort),PGRST_JWT_SECRET:jwtSecret,PGRST_LOG_LEVEL:'warn'}});
  const closed=once(child,'close').then(()=>true,()=>false); child.stderr.resume();
  const jwt=sub=>{const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
    const msg=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role:'authenticated',sub,exp:Math.floor(Date.now()/1000)+120});
    return msg+'.'+createHmac('sha256',jwtSecret).update(msg).digest('base64url');};
  const call=(path,token,body)=>new Promise((ok,fail)=>{
    // Dedicated loopback socket; no ambient proxy, redirects, browser cookies or external URL.
    const req=request(url+path,{agent:false,method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}},res=>{
      let raw=''; res.setEncoding('utf8'); res.on('data',s=>{raw+=s;}); res.on('error',fail);
      res.on('end',()=>{try {ok({status:res.statusCode,data:JSON.parse(raw),cache:res.headers['cache-control']});} catch(e){fail(e);}});
    });
    req.on('error',fail); req.setTimeout(3000,()=>req.destroy(Error('offline REST timeout'))); req.end(body?JSON.stringify(body):undefined);
  });
  try {
    let ready=false; for(let i=0;i<100;i++) {
      assert.equal(child.exitCode,null,'PostgREST exited during startup');
      try {ready=(await call('/')).status===200;} catch {}
      if(ready) break; await delay(50);
    }
    assert.ok(ready,'offline REST listener/schema cache did not become ready');
    const auth=jwt(fixtureUser), scope={p_account:'Tradovate:12',p_trade:'tradovate-12:fixture'};
    const read='/rpc/cova_trade_review_read', save='/rpc/cova_trade_review_save';
    const current=await call(read,auth,scope); assert.equal(current.status,200); assert.equal(current.data.review.saw.length,1200);
    const review={saw:'Wire fixture',did:'Read on another session',change:'',images:[]};
    const payload={...scope,p_expected:current.data.revision,p_review:review};
    const saved=await call(save,auth,payload); assert.equal(saved.status,200); assert.ok(saved.data.revision>current.data.revision); assert.deepEqual(saved.data.review,review);
    assert.equal(current.cache,'private, no-store'); assert.equal(saved.cache,'private, no-store');
    assert.deepEqual(await call(read,jwt(fixtureUser),scope),saved);
    const stale=await call(save,auth,payload); assert.equal(stale.status,409); assert.equal(stale.data.message,'revision_conflict');
    const alien=await call(read,jwt('44444444-4444-4444-8444-444444444444'),scope); assert.equal(alien.status,403); assert.equal(alien.data.message,'review_unavailable');
    assert.ok([401,403,404].includes((await call(read,null,scope)).status));
    assert.equal((await call('/reviews',auth)).status,404);
    for(const err of [stale,alien]) assert.ok(!JSON.stringify(err).includes(review.saw));
    console.log('PASS loopback PostgREST, signed synthetic JWT: private/no-store single object, save/reload, 409 conflict, 403 owner gate, anonymous denial, no table route');
  } finally {if(child.pid && child.exitCode===null) child.kill(); await closed;}
}
