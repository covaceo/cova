// Mounted App, canonical styles, synthetic local ledger. No provider traffic.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { workspaceBrowserOptions, workspaceEvidence } from './workspace-browser-support.mjs';
import { chooseAccount } from './helpers/account-picker.mjs';
import load from './helpers/load-ts.cjs';
const { analyze, defaultRules } = load('src/lib/risk.ts');
const out = workspaceEvidence('fracture-score'); await mkdir(out, { recursive: true });
const temp = await mkdtemp(path.join(out, 'fixture-'));
const other = 'Manual:11111111-1111-4111-8111-111111111111', empty = 'Manual:22222222-2222-4222-8222-222222222222';
const row = (i, pnl, accountKey, pnlBasis) => ({ id:`manual-${i}`, date:`2026-01-${String(i+1).padStart(2,'0')}`, market:'ES', side:'Long', contracts:i===1?8:1, entry:100, exit:102, pnl, risk:0, riskStatus:'missing', notes:'', setup:'', manual:{accountKey,currency:'USD',pnlBasis} });
const a = [row(0,120,'local','reported_net'),row(1,-40,'local','reported_net')], b=[row(2,-50,other,'gross_before_fees')];
const all = [...a,...b], analysis = trades => analyze(trades,defaultRules);
assert.notEqual(analysis(a).score,analysis(a.slice(-1)).score);
assert.equal(analysis(all).score,null);
let server, browser;
try {
  server = await createServer({ envDir:temp, cacheDir:path.join(temp,'vite'), logLevel:'error', server:{host:'127.0.0.1',port:0,hmr:false}, plugins:[{
    name:'score-test-local-auth',enforce:'pre',transform(code,id) {
      if (!id.endsWith('/src/lib/supabaseClient.ts')) return;
      return code.replace('export function getSupabaseClient() {','function unusedRealClient() {') + `\nexport function getSupabaseClient(){return {auth:{getSession:async()=>({data:{session:window.__qaSession}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}}}`;
    },
  }] });
  await server.listen(); const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
  browser=await chromium.launch(workspaceBrowserOptions);
  for (const width of [1440,390,320]) {
    const mobile=width<600, ctx=await browser.newContext({viewport:{width,height:mobile?844:900},isMobile:mobile,hasTouch:mobile});
    const owner=crypto.randomUUID(), errors=[];
    await ctx.route('**/*',route=>{ const url=new URL(route.request().url()); if(url.origin!==origin)return route.abort(); if(url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/_lib/'))return route.fulfill(url.pathname==='/api/auth/consent'?{json:{accepted:true}}:{status:404,json:{error:'Offline test'}});return route.continue(); });
    await ctx.addInitScript(({owner,all,other,empty,defaultRules})=>{
      if(location.origin==='null')return;
      const user={id:owner,email:'score@example.invalid',app_metadata:{plan:'pro'}};
      window.__qaSession={user,access_token:'test.'+btoa(JSON.stringify({session_id:'qa-session'}))+'.test'};
      localStorage.setItem('cova-auth-session-v1',JSON.stringify({source:'supabase',userId:owner,providerSessionId:'qa-session',email:user.email,signedInAt:new Date().toISOString()}));
      localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');
      localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({trades:all,rules:defaultRules,tradeAccount:'local'}));
      localStorage.setItem('cova-workspace-aux-v1:'+owner,JSON.stringify({version:1,names:{local:'Selected history',[other]:'Second account',[empty]:'Empty account'},notes:{},cash:{}}));
    },{owner,all,other,empty,defaultRules});
    const p=await ctx.newPage(); p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    await p.goto(origin+'/#dashboard');const card=p.locator('#cova-score');await card.waitFor({timeout:12000}).catch(async e=>{console.error(p.url(),(await p.locator('body').innerText()).slice(0,2200));throw e});await p.evaluate(()=>document.fonts.ready);
    async function reading(score,showCard=true) {
      const value=score===null?'—':String(score),label=score===null?'Cova Score unavailable':`Cova Score ${value} out of 100`;
      for(const selector of ['.workspace-risk-status','.header-risk-button']) {
        const n=p.locator(selector);assert.equal(await n.getAttribute('aria-label'),label);assert.equal(await n.locator('strong').textContent(),value);assert.ok((await n.textContent()).includes('Cova Score'));
      }
      if(showCard){assert.equal(await card.locator('svg[role="img"]').getAttribute('aria-label'),label);assert.equal(await card.locator('.fx-chart text').textContent(),value);}
    }
    await reading(analysis(a).score);
    for(const range of ['Latest session','Last 7 days','All trades']) {const control=p.getByRole('button',{name:range,exact:true});await control.click();assert.equal(await control.getAttribute('aria-pressed'),'true');await reading(analysis(a).score);}
    await card.scrollIntoViewIfNeeded();const svg=card.locator('.fx-chart svg'), labels=card.locator('.fx-options button');
    const center=await svg.locator('text').boundingBox();assert.equal(await labels.count(),6);
    const hitBoxes = () => svg.locator('.fx-hit').evaluateAll(hits => hits.map(hit => hit.getBoundingClientRect().toJSON()));
    const stationaryHits = await hitBoxes();
    for(let i=0;i<6;i++) {
      // Observe the CSS transition caused by real mouse/touch input, not a test animation.
      const face = svg.locator('.fx-face').nth(i);
      await face.evaluate(el => {
        delete el.dataset.elapsed;
        el.addEventListener('transitionend', function onEnd(event) {
          if (event.propertyName !== 'transform') return;
          el.dataset.elapsed = String(event.elapsedTime);
          el.removeEventListener('transitionend', onEnd);
        });
      });
      const pt=await svg.evaluate((el,i)=>{const a=(i*60-60)*Math.PI/180;const pt=new DOMPoint(100+60*Math.cos(a),100+60*Math.sin(a)).matrixTransform(el.getScreenCTM());return [pt.x,pt.y]},i);
      if(mobile)await p.touchscreen.tap(...pt);else await p.mouse.move(...pt);
      await p.waitForFunction(i=>document.querySelectorAll('.fx-face')[i]?.classList.contains('fx-active'),i);
      assert.equal(await card.locator('.fx-options button:visible').count(),6);
      assert.equal(await card.locator('.fx-options button[aria-pressed="true"]').count(),1);
      await p.waitForFunction(i => document.querySelectorAll('.fx-face')[i].hasAttribute('data-elapsed'), i, {timeout:3000});
      const duration = Number(await face.getAttribute('data-elapsed'));
      assert.ok(duration >= .22 && duration <= .35, `Expected a gentle transform transition; got ${duration}s`);
      const offsets = await svg.locator('.fx-face').evaluateAll(faces => faces.map(face => {
        const transform = getComputedStyle(face).transform;
        const m = new DOMMatrix(transform === 'none' ? undefined : transform);
        return { travel: Math.hypot(m.e, m.f), linear: [m.a, m.b, m.c, m.d] };
      }));
      for (const [j, {travel, linear}] of offsets.entries()) {
        assert.deepEqual(linear, [1, 0, 0, 1], 'No rotation or scaling');
        if (j === i) assert.ok(travel >= 1.5 && travel <= 2.5, `Short radial lift; got ${travel}`);
        else assert.ok(travel < .01, 'Inactive slice returns to rest');
      }
      assert.deepEqual(await hitBoxes(), stationaryHits);
      assert.deepEqual(await svg.locator('text').boundingBox(),center);
      assert.equal(await card.locator('.fx-options button[aria-pressed="true"]').innerText(),
        await card.locator('.fx-evidence [aria-hidden="false"] h3').innerText());
      if (i === 4) await card.screenshot({path:path.join(out, `score-motion-${width}.png`)});
    }
    await labels.first().focus();await p.keyboard.press('ArrowRight');assert.ok(await labels.nth(1).evaluate(e=>e===document.activeElement));
    if(!mobile){await labels.last().hover();assert.equal(await labels.last().getAttribute('aria-pressed'),'true');await p.mouse.move(1,1);assert.equal(await labels.nth(1).getAttribute('aria-pressed'),'true');}
    await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await card.locator('.fx-active').evaluate(e=>getComputedStyle(e).transform),'none');
    await labels.first().click();await labels.first().blur();
    assert.equal(await labels.first().getAttribute('aria-pressed'), 'true');
    assert.ok(await svg.locator('.fx-face').evaluateAll(faces => faces.every(face => getComputedStyle(face).transform === 'none')));
    assert.ok(await svg.locator('.fx-active').evaluate(face => getComputedStyle(face).stroke !== getComputedStyle(face.parentNode.querySelector('.fx-face:not(.fx-active)')).stroke), 'Motion-free selection keeps its outline');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await card.screenshot({path:path.join(out,`score-${width}.png`)});
    assert.ok(await card.evaluate(e=>getComputedStyle(e).backgroundColor==='rgb(23, 23, 23)' && getComputedStyle(e).borderRadius==='8px'), 'Approved card shell, not the dashboard panel reset');
    assert.ok(await labels.evaluateAll(els=>els.every(e=>e.scrollWidth<=e.clientWidth+1)), 'No topic label overflow');
    assert.ok(await card.locator('h2').evaluate(e=>e.clientHeight<parseFloat(getComputedStyle(e).lineHeight)*1.5), 'Branded heading stays on one line');
    await card.getByRole('button',{name:'Review details',exact:true}).click();await p.getByRole('dialog',{name:'Review details'}).waitFor();await p.keyboard.press('Escape');await p.getByRole('dialog',{name:'Review details'}).waitFor({state:'detached'});
    await chooseAccount(p,other);await reading(analysis(b).score);
    for(const [route,title] of [['coach','Insights'],['rules','Limits'],['dashboard','Risk Desk']]) {
      await p.evaluate(route=>{location.hash=route},route);await p.getByRole('heading',{name:title,exact:true,level:1}).waitFor();await reading(analysis(b).score,route==='dashboard');
    }
    await chooseAccount(p,'all');await reading(null);assert.ok((await card.innerText()).includes(analysis(all).performanceScore.reason));
    await chooseAccount(p,empty);await p.locator('[data-dashboard-empty]').waitFor();await reading(null,false);assert.equal(await card.count(),0);
    assert.deepEqual(errors,[]);console.log(width,'PASS: scoped value, range invariance, six inputs, stationary score, keyboard, reduced motion, details, mixed and empty accounts');await ctx.close();
  }
  console.log('Screenshots:',out);
} finally { await browser?.close();await server?.close();await rm(temp,{recursive:true,force:true}); }
