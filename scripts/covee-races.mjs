import assert from 'node:assert/strict';
import path from 'node:path';

const chat='[data-ask-cova]';
const tick=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
const button=(p,name)=>p.getByRole('button',{name,exact:true});
const bounded=async promise=>{
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('missing fixture event')),3000);})]);}
  finally{clearTimeout(timer);}
};
export async function runCoveeRaces({run,owner,out}) {
  await run('refresh during replacement sign-in waits for its own policy',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;
    await p.locator(chat).waitFor();
    const first=Promise.withResolvers(),next=Promise.withResolvers(),entered=Promise.withResolvers(),rotated=Promise.withResolvers();
    let reads=0;
    s.pausePolicy=()=>{if(++reads===1){entered.resolve();return first.promise;}rotated.resolve();return next.promise;};
    try {
      await p.evaluate(id=>{window.login='synthetic-'+crypto.randomUUID();window.__qaChange(id,window.login,'SIGNED_IN');},owner);
      await bounded(entered.promise);
      await p.evaluate(id=>window.__qaChange(id,window.login+'~1','TOKEN_REFRESHED'),owner);
      await bounded(Promise.race([rotated.promise,p.locator(chat).waitFor({timeout:2800})]));
      await tick(p);
      assert.equal(s.caps.length,1,'refresh must not publish unapproved login');
      assert.equal(reads,2);assert.equal(await p.locator(chat).count(),0);
      first.resolve();await tick(p);assert.equal(s.caps.length,1,'stale response must not grant access');
      next.resolve();await p.locator(chat).waitFor();assert.equal(s.caps.length,2);
      await p.evaluate(id=>window.__qaChange(id,window.login+'~2','TOKEN_REFRESHED'),owner);
      await p.locator(chat).waitFor();assert.equal(s.caps.length,3);assert.equal(reads,2,'accepted refresh must stay seamless');
      assert.deepEqual([s.contexts.length,s.asks.length],[0,0]);
    } finally {first.resolve();next.resolve();}
  });
  await run('sibling deletion during paid session lookup prevents dispatch',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;
    await p.emulateMedia({reducedMotion:'reduce'});
    await button(p,'Review my results').click();await p.locator('[data-cova-answer]').first().waitFor();
    assert.equal(s.asks.length,1,'positive control: first question sent');
    const sibling=await s.context.newPage();
    await sibling.route('**/sibling-test',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Sibling</title>'}));
    await sibling.goto(new URL('/sibling-test',p.url()).href);
    await p.bringToFront();
    await p.evaluate(()=>{window.__delayStorage=true;});
    const contextStart=Promise.withResolvers();s.holdContext=true;s.onHoldContext=contextStart.resolve;
    await p.getByRole('textbox',{name:'Message Covee'}).fill('How much did I make?');
    await button(p,'Send message').click();await bounded(contextStart.promise);
    await p.evaluate(()=>{
      window.__pauseSession=()=>new Promise(resolve=>{window.__releaseSession=resolve;delete window.__pauseSession;});
    });
    s.releaseContext();await p.waitForFunction(()=>!!window.__releaseSession,null,{timeout:3200});
    const removed=await sibling.evaluate(async()=>{
      const key=Object.keys(localStorage).find(k=>k.includes('ask-transcripts'));
      return navigator.locks.request(key,()=>{
        const data=JSON.parse(localStorage.getItem(key));
        const lengths=data.threads.map(t=>t.turns.length);
        localStorage.removeItem(key);return lengths;
      });
    });
    assert.deepEqual(removed,[2]);await tick(p);
    assert.equal(await p.locator('.ask-cova-typing').count(),1,'no preemptive cancellation from events');
    assert.equal(s.contexts.length,2);assert.equal(s.asks.length,1);
    await p.evaluate(()=>window.__releaseSession());
    await p.locator('.ask-cova-typing').waitFor({state:'detached',timeout:4000});
    assert.equal(s.asks.length,1,'deleted history reached the paid endpoint');
    assert.equal(await p.locator('[data-cova-answer]').count(),0);
    assert.equal(await p.evaluate(()=>Object.keys(localStorage).some(k=>k.includes('ask-transcripts'))),false);
  });
}
