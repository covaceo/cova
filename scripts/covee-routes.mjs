// Imported by the isolated full-App beta browser harness. No external services.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chooseAccount, accountValue } from './helpers/account-picker.mjs';
const chat = '[data-ask-cova]';
export async function runWorkspaceRouteChecks({run,owner,other,out}) {
  for (const width of [1440,390,320]) await run(`desk, navigation and saved scope ${width}`, async open => {
    const s=await open('allowed',{width,answered:true,entry:'dashboard'}),p=s.page;
    await p.locator('.cm-top').getByRole('button',{name:'Covee',exact:true}).waitFor();
    assert.equal(await p.locator(chat).count(),0,'no embedded chat on Risk Desk');
    if (width <= 850) {
      const opener=p.getByRole('button',{name:'Toggle menu',exact:true});
      await opener.tap();
      const drawer=p.locator('#operator-mobile-menu');
      const journal=drawer.getByRole('button',{name:'Journal',exact:true});
      await journal.waitFor();
      await p.keyboard.press('Escape');
      await drawer.waitFor({state:'hidden'});
      await opener.tap();
      await journal.tap();
      await p.waitForURL(/#journal$/);
      await p.locator('.jw-month').waitFor();
      await opener.tap();
      await drawer.getByRole('button',{name:'Risk Desk',exact:true}).tap();
      await p.waitForURL(/#dashboard$/);
      await p.locator('.astra-dashboard').waitFor();
    }
    await p.getByRole('button',{name:'Last 7 days',exact:true}).click();
    await p.locator('.cm-top').getByRole('button',{name:'Covee',exact:true}).click();await p.waitForURL(/#ask-cova$/);
    await p.locator(chat).waitFor();
    assert.equal(await p.getByLabel('Review range').inputValue(),'week');
    assert.equal(await accountValue(p),'local');
    assert.equal(s.asks.length,0);assert.equal(s.contexts.length,0);
    await p.locator('[data-toast-kind="sign-in"]').waitFor({state:'hidden'});
    const controls=await p.locator('.ask-cova-composer :is([aria-label="Trade account"],[aria-label="Review range"]), .cm-top :is(.cm-brand,.operator-mobile-menu-toggle,.cm-ask,.workspace-search-trigger)').evaluateAll(nodes=>nodes.filter(el=>el.checkVisibility()).map(el=>{
      const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return {name:el.getAttribute('aria-label') || el.innerText.trim(),fits:r.left>=0 && r.right<=innerWidth,clickable:!!hit&&el.contains(hit)};
    }));
    assert.deepEqual(controls.map(c=>c.name).sort(),[width<=850?'Toggle menu':'Open workspace menu','Covee','Search workspace','Trade account','Review range'].sort());
    assert.ok(controls.every(c=>c.fits&&c.clickable),JSON.stringify(controls));
    await p.screenshot({path:path.join(out,`workspace-${width}.png`)});
    await p.getByRole('button',{name:'Review my results',exact:true}).click();
    await p.locator('[data-cova-answer]').first().waitFor();
    assert.deepEqual(s.asks.map(({owner,account,range})=>({owner,account,range})),[{owner,account:'local',range:'week'}]);
    await chooseAccount(p,'all');
    assert.equal(await p.locator('[data-cova-answer]').count(),0,'account change clears history');
    await p.getByLabel('Review range').selectOption('today');
    await p.goBack();await p.locator('.astra-dashboard').waitFor();
    assert.equal(await accountValue(p),'all');assert.equal(await p.getByRole('button',{name:'Latest session',exact:true}).getAttribute('aria-pressed'),'true');
    const menu=p.getByRole('button',{name:width<=850?'Toggle menu':'Open workspace menu',exact:true});
    await menu.click();
    const drawer=p.locator(width<=850?'#operator-mobile-menu':'#cova-workspace-menu');
    assert.equal(await drawer.getByRole('button',{name:'Passport',exact:true}).count(),0);
    await drawer.getByRole('button',{name:'Covee',exact:true}).click();await p.locator(chat).waitFor();
    await menu.click();await drawer.getByRole('button',{name:'Insights',exact:true}).click();await p.waitForURL(/#coach$/);
    assert.equal(await p.getByRole('button',{name:/passport/i}).count(),0);
    await menu.click();await drawer.getByRole('button',{name:'Search workspace',exact:true}).click();
    await p.locator('#cova-workspace-search input').fill('Ask Cova');
    await p.getByRole('option',{name:/Covee/i}).click();await p.locator(chat).waitFor();
    await p.goBack();await p.waitForURL(/#coach$/);assert.equal(await p.locator(chat).count(),0);
    assert.equal(s.asks.length,1,'only the explicit question dispatched');
  });
  for(const mode of ['allowed','denied']) await run(`retired bookmark and history: ${mode}`,async open=>{
    const s=await open(mode,{entry:'passport',answered:true}),p=s.page;
    await p.waitForURL(/#ask-cova$/);await p.locator('[data-astra-route="ask-cova"]').waitFor();
    if(mode==='allowed')await p.locator(chat).waitFor();
    else {await p.getByText('This page is unavailable for this session.').waitFor();assert.equal(await p.locator(chat).count(),0);}
    await p.evaluate(()=>location.hash='rules');await p.getByRole('heading',{name:'Limits',exact:true}).waitFor();
    await p.evaluate(()=>location.hash='passport');await p.waitForURL(/#ask-cova$/);
    await p.goBack();await p.waitForURL(/#rules$/);
    if(mode==='denied'){
      assert.equal(await p.locator('.cm-top .cm-ask').count(),0);
      await p.getByRole('button',{name:'Open workspace menu'}).click();const drawer=p.locator('#cova-workspace-menu');
      assert.equal(await drawer.getByRole('button',{name:'Covee',exact:true}).count(),0);
      await drawer.getByRole('button',{name:'Search workspace'}).click();await p.locator('#cova-workspace-search input').fill('Ask Cova');
      await p.getByText('0 results',{exact:true}).waitFor();assert.equal(await p.getByRole('option').count(),0);
    }
    if(mode==='allowed'){
      await p.getByRole('button',{name:'Open workspace menu'}).click();const drawer=p.locator('#cova-workspace-menu');
      await drawer.getByRole('button',{name:'Profile menu'}).click();await drawer.getByRole('menuitem',{name:'Settings'}).click();
      const settings=p.getByRole('dialog',{name:'Settings'});
      for(const tab of await settings.getByRole('tab').all()) {
        await tab.click();assert.doesNotMatch(await settings.innerText(),/passport|shareable trading card/i);
        assert.equal(await settings.locator('[href*="passport" i]').count(),0);
      }
      await settings.getByRole('tab',{name:'Connections'}).click();await settings.getByRole('button',{name:'Manage connections'}).click();await p.waitForURL(/#import$/);
    }
    assert.deepEqual(s.asks,[]);assert.deepEqual(s.contexts,[]);
  });
  await run('public shared-card fragment is discarded without decoding, including SPA Back',async open=>{
    // The original public app emitted #passport=<base64url JSON>; it was not an account bookmark.
    const marker='retired-public-card-fixture',payload=Buffer.from(JSON.stringify({accountLabel:marker})).toString('base64url');
    const s=await open('denied',{entry:'passport='+payload,live:false}),p=s.page;
    await p.waitForURL(/#overview$/);
    assert.equal(await p.locator(chat).count(),0);
    await p.evaluate(()=>location.hash='features');await p.waitForURL(/#features$/);
    await p.evaluate(payload=>location.hash='passport='+payload,payload);await p.waitForURL(/#overview$/);
    assert.equal(await p.evaluate(({marker,payload})=>[document.body.innerText,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(t=>t.includes(marker)||t.includes(payload)),{marker,payload}),false);
    await p.goBack();await p.waitForURL(/#features$/);assert.deepEqual([s.caps,s.asks,s.contexts],[[],[],[]]);
  });
  await run('leaving while a context read is pending never dispatches the metered question',async open=>{
    const s=await open('allowed',{answered:true,entry:'dashboard'}),p=s.page;
    await p.locator('.cm-top').getByRole('button',{name:'Covee',exact:true}).click();await p.locator(chat).waitFor();s.holdContext=true;
    const contextRead=p.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON()?.action==='ask_cova_context');
    await p.getByRole('button',{name:'Review my results',exact:true}).click();await contextRead;
    await p.goBack();await p.locator('.astra-dashboard').waitFor();s.releaseContext();
    await p.locator('.cm-top').getByRole('button',{name:'Covee',exact:true}).click();await p.locator(chat).waitFor();
    assert.equal(s.contexts.length,1);assert.equal(s.asks.length,0);assert.equal(await p.locator('[data-cova-answer]').count(),0);
  });
  for(const successor of ['same-owner','different-owner']) await run(`answered chat revoked synchronously: ${successor}`,async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;
    await p.getByRole('button',{name:'Review my results',exact:true}).click();await p.locator('[data-cova-answer]').first().waitFor();
    const before=[s.asks.length,s.contexts.length];s.current=successor==='same-owner'?owner:other;s.mode='denied';
    let releasePolicy, reachedPolicy;
    const held = new Promise(resolve=>{releasePolicy=resolve;});
    const started = new Promise(resolve=>{reachedPolicy=resolve;});
    s.pausePolicy=async()=>{reachedPolicy();await held;};
    const denied=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/workspace' && r.request().method()==='POST' && r.request().postDataJSON()?.action==='ask_cova_access' && r.request().headers().authorization==='Bearer synthetic-successor');
    denied.catch(()=>{});
    const result=await p.evaluate(id=>{
      const el=document.querySelector('[data-ask-cova]'),button=el.querySelector('.ask-cova-questions button');
      window.__qaChange(id,'synthetic-successor');button.click();
      return {connected:el.isConnected,answer:!!document.querySelector('[data-cova-answer]')};
    },s.current);
    try {
      assert.deepEqual(result,{connected:false,answer:false});
      await Promise.race([started, p.waitForTimeout(3500).then(()=>{throw Error('missing successor policy read')})]);
      await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      assert.equal(s.caps.length,1,'no discovery before replacement login passes policy');
      assert.equal(await p.locator(chat).count(),0);
      assert.deepEqual([s.asks.length,s.contexts.length],before);
    } finally { releasePolicy(); }
    assert.deepEqual(await (await denied).json(),{owner:s.current,enabled:false});
    assert.equal(s.caps.length,2);assert.equal(s.caps[1].body.owner,s.current);
    assert.equal(await p.locator(chat).count(),0);assert.deepEqual([s.asks.length,s.contexts.length],before);
  });
}
