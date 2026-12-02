import assert from 'node:assert/strict';
import {join} from 'node:path';

// Uses the overview's synthetic reconciled cash report and actual Dashboard range controls.
export async function checkChartGestures(browser, origin) {
  const page = await browser.newPage({isMobile:true, hasTouch:true, viewport:{width:390,height:844}});
  const errors=[]; page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', route=>route.request().url().startsWith(origin)?route.continue():route.abort());
  try {
    await page.goto(origin+'/__overview#cash');
    const card=page.locator('#equity-curve'), svg=card.locator('svg.astra-chart-svg'), tip=card.locator('output');
    const main=card.locator('.astra-chart-main');
    await svg.waitFor(); await page.evaluate(()=>document.fonts.ready);
    assert.equal(await card.getByRole('heading').innerText(),'Net P&L curve');
    const cdp=await page.context().newCDPSession(page);
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y}]});
    const center=async()=>{await svg.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));};
    const dotX=i=>svg.locator(`[data-observation-index="${i}"]`).evaluate(e=>{const b=e.getBoundingClientRect();return b.x+b.width/2;});
    const position=async()=>{await center(); const box=await svg.boundingBox();return box.y+box.height/2;};
    const selected=async(index,delta,total)=>{
      await page.waitForFunction(i=>document.querySelector('#equity-curve .astra-chart-main').dataset.chartSelected===String(i),index,{timeout:1500});
      assert.equal(await main.getAttribute('data-chart-selected'),String(index),'live observation during horizontal drag');
      assert.equal(await tip.locator('.desk-tip-amount').innerText(),delta);
      assert.equal(await tip.locator('.desk-tip-total b').innerText(),total);
    };
    let y=await position();
    await touch('touchStart',await dotX(0),y);
    for(const [i,d,t] of [[1,'+$110.00','+$225.00'],[2,'−$40.00','+$185.00'],[3,'+$51.50','+$236.50'],[2,'−$40.00','+$185.00']]) {
      await touch('touchMove',await dotX(i),y); await selected(i,d,t);
      assert.equal(await tip.locator('.desk-tip-label').innerText(),'Day net');
    }
    await touch('touchEnd'); await selected(2,'−$40.00','+$185.00');
    assert.equal(await main.getAttribute('data-chart-pinned'),'true');
    if(process.env.OVERVIEW_EVIDENCE)await card.screenshot({path:join(process.env.OVERVIEW_EVIDENCE,'net-curve-selected-touch.png')});
    y=await position();await page.touchscreen.tap(await dotX(2),y);assert.equal(await tip.count(),0,'tap pinned point to dismiss');
    await page.touchscreen.tap(await dotX(1),y);await selected(1,'+$110.00','+$225.00');
    const top=await svg.evaluate(e=>e.getBoundingClientRect().top);
    await touch('touchStart',await dotX(1),y);
    for(let i=1;i<=6;i++)await touch('touchMove',await dotX(1),y-i*15);
    await touch('touchEnd'); assert.ok(await svg.evaluate(e=>e.getBoundingClientRect().top)<top-15,'vertical gesture scrolls the page');
    assert.equal(await tip.count(),0,'native scroll cancels selection');
    await card.getByRole('button',{name:'Last 7 days'}).tap();assert.equal(await card.getByRole('heading').innerText(),'Equity curve');
    y=await position();await touch('touchStart',await dotX(1),y);await touch('touchMove',await dotX(3),y);
    await selected(3,'−$40.00','+$185.00'); assert.equal(await tip.getAttribute('data-trade-id'),'overview-2');
    await touch('touchCancel');assert.equal(await tip.count(),0,'canceled scrub cannot leave stale trade');
    await svg.focus();await page.keyboard.press('End');await selected(4,'+$60.00','+$245.00');await page.keyboard.press('Escape');assert.equal(await tip.count(),0);
    await page.evaluate(()=>{
      window.curveEntrances=[];
      document.addEventListener('animationstart',e=>{
        if(!e.target.closest('#equity-curve svg.astra-chart-svg'))return;
        const a=e.target.getAnimations().find(a=>a.animationName===e.animationName);
        if(a)window.curveEntrances.push({duration:a.effect.getTiming().duration,opacity:a.effect.getKeyframes().map(k=>Number(k.opacity))});
      });
    });
    for(const reduced of [false,true]) {
      await page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
      await page.evaluate(()=>window.curveEntrances.length=0);
      await card.getByRole('button',{name:'Latest session'}).tap();
      assert.equal(await card.getByRole('heading').innerText(),'Net P&L curve');
      assert.equal(await card.locator('.astra-chart-endpoint').textContent(),'+$51.50','new period displays exact value immediately');
      assert.equal(await tip.count(),0);
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
      const entrances=await page.evaluate(()=>window.curveEntrances);
      if(reduced)assert.equal(entrances.length,0,'no entrance animation with reduced motion');
      else assert.ok(entrances.some(a=>a.duration>0&&a.duration<=300&&a.opacity[0]>0&&a.opacity[0]<1&&a.opacity.at(-1)===1),'net range replacement softly fades in, without inventing intermediate values');
      await card.getByRole('button',{name:'Last 7 days'}).tap();
    }
    console.log('Net P&L curve: actual range entrance, exact endpoint during transition, reduced-motion bypass pass');
    assert.deepEqual(errors,[]);console.log('390px Risk Desk: trusted horizontal/reverse scrub, release, tap, scroll, cancel, keyboard and exact daily-net/trade values pass');
  } finally {await page.close();}
}
