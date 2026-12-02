// Synthetic rows exist only in this isolated real-component browser test.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { checkChartGestures } from './helpers/check-chart-gestures.mjs';
import { createServer } from 'vite';
const styles = [...(await readFile('src/main.tsx','utf8')).matchAll(/^import "([^";]+(?:css|fontsource[^";]*))";/gm)].map(([,s]) => `import '${s.startsWith('./') ? '/src/'+s.slice(2) : s}';`).join('\n');
const entry = `import React from 'react'; import {createRoot} from 'react-dom/client';
import {Dashboard} from '/src/components/DashboardView'; import {saveBrokerCash} from '/src/lib/brokerCash'; import {analyze,sampleTrades} from '/src/lib/risk'; ${styles}
const rows=[115,110,-40,60].map((pnl,i)=>({...sampleTrades[0],id:'overview-'+i,date:['2026-10-01','2026-10-20','2026-10-21','2026-10-22'][i],pnl,market:i===2?'MNQ':'MES',side:i===2?'Short':'Long',source:{provider:'Tradovate',accountId:'81',pnlBasis:'gross_before_fees',timeZone:'UTC'}}));
const cashFixture=location.hash==='#cash';
if(cashFixture){
  const owner='desk-test-owner';localStorage.setItem('cova-active-storage-identity-v1',owner);
  rows.forEach((t,i)=>{t.date='2026-10-'+(19+i)});
  let balance=0;const movements=[['2026-10-19',50000,'funding','Fund Transaction'],...rows.map(t=>[t.date,t.pnl*100,'trade','Trade Paired']),['2026-10-22',-850,'fee','Commission']];
  const entries=movements.map(([day,delta,category,type],i)=>({id:String(i+1),at:day+'T12:00:00.000Z',deltaCents:delta,balanceCents:balance+=delta,category,type,currency:'USD'}));
  saveBrokerCash(owner,'81',{status:'reconciled',version:1,accountId:'81',currency:'USD',window:{startDate:'2026-10-19',endDate:'2026-10-23'},asOf:'2026-10-22T22:00:00.000Z',basis:'cash_movements_no_trade_allocation',grossCents:24500,feeCents:-850,netCents:23650,nonTradingCents:50000,openingBalanceCents:0,closingBalanceCents:73650,entries},rows);
}
createRoot(document.getElementById('root')).render(<main className="oa-dashboard-app"><div className="oa-dashboard-shell" data-workspace-section="dashboard" data-compact-navigation="true"><div className="workspace-content"><Dashboard analysis={analyze(rows,[])} rules={[]} go={()=>{}}/></div></div></main>);`;
const server=await createServer({envDir:false,logLevel:'error',server:{host:'127.0.0.1',port:0},plugins:[{name:'overview-test',resolveId(id){if(id==='/__overview.tsx')return id},load(id){if(id==='/__overview.tsx')return entry},configureServer(v){v.middlewares.use(async(req,res,next)=>{if(req.url!=='/__overview')return next();res.setHeader('Content-Type','text/html');res.end(await v.transformIndexHtml(req.url,'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/__overview.tsx"></script>'));});}}]});
let browser;
try {
 await server.listen(); const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:'chrome'});
 const gesturesOnly=process.argv.includes('--chart-gestures');
 await checkChartGestures(browser,origin);
 for(const width of gesturesOnly?[]:[2391,1440,1720,1180,1024,768,540,390,360,320,1920,2560]){
  const p=await browser.newPage({viewport:{width,height:width===2391?1250:900},hasTouch:width<=540,reducedMotion:'reduce'});const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await p.goto(origin+'/__overview');await p.locator('.astra-chart-svg').waitFor();await p.evaluate(()=>document.fonts.ready);
  assert.equal(await p.getByRole('heading',{name:'Trade summary',exact:true}).count(),1,'Trade summary mounted');
  const ledgerBounds=await p.locator('#recent-trades').boundingBox(), overviewBounds=await p.locator('#overview-widgets').boundingBox();
  if(width===2391 && process.env.OVERVIEW_EVIDENCE)await p.screenshot({path:join(process.env.OVERVIEW_EVIDENCE,'full-desk-wide.png')});
  if(width>=1180)assert.ok(Math.abs(ledgerBounds.x-overviewBounds.x)<2 && Math.abs(ledgerBounds.width-overviewBounds.width)<2,`ledger must follow both overview edges at ${width}: ${ledgerBounds.width} vs ${overviewBounds.width}`);
  const chart=p.locator('#equity-curve'), summary=p.locator('.astra-stats-panel'), svg=chart.locator('svg.astra-chart-svg');
  const titles=await Promise.all([summary.getByRole('heading').boundingBox(),chart.getByRole('heading').boundingBox()]);
  const title=chart.getByRole('heading'), note=chart.locator('.astra-chart-note');
  assert.ok(Math.abs((await title.boundingBox()).y+(await title.boundingBox()).height/2-(await note.boundingBox()).y-(await note.boundingBox()).height/2)<1,'chart heading and scope share one row');
  if(width>=1180)assert.ok(Math.abs(titles[0].y-titles[1].y)<1,'paired title baseline');else assert.ok(titles[1].y>titles[0].y,'stack');
  if(process.env.OVERVIEW_EVIDENCE && [1440,390,320].includes(width))await p.locator('#overview-widgets').screenshot({path:join(process.env.OVERVIEW_EVIDENCE,`pair-${width}.png`)});
  assert.deepEqual(await chart.locator('.dashboard-range-controls button').allTextContents(),['Latest session','Last 7 days','All trades']);
  assert.deepEqual(await chart.locator('.desk-legend span').allTextContents(),['Running P&L','Total won','Total lost']);
  assert.match(await chart.locator('[data-key=lost]').evaluate(e=>getComputedStyle(e,'::before').backgroundImage),/repeating-linear-gradient/);
  const identityError=await svg.evaluate(el=>{
    const paths=['.astra-curve','.desk-series-won path[stroke]','.desk-series-lost path[stroke]'].map(s=>el.querySelector(s));
    const a=el.querySelector('[data-observation-index="0"]'),b=el.querySelector('[data-observation-index="4"]');
    function at(p,x){let lo=0,hi=p.getTotalLength();for(let i=0;i<25;i++){const n=(lo+hi)/2;if(p.getPointAtLength(n).x<x)lo=n;else hi=n;}return p.getPointAtLength((lo+hi)/2).y;}
    return Math.max(...Array.from({length:25},(_,i)=>{const x=a.cx.baseVal.value+(b.cx.baseVal.value-a.cx.baseVal.value)*i/24;
      const [net,won,lost]=paths.map(p=>at(p,x));return Math.abs(net-(won-lost+a.cy.baseVal.value));}));
  });assert.ok(identityError<.15,'running P&L equals won less lost between observations');
  const point = svg.locator('[data-observation-index="3"]');
  if(width<=540){await point.tap();assert.equal(await chart.locator('.astra-chart-main').getAttribute('data-chart-pinned'),'true');
    const tip=await chart.locator('output').boundingBox(),plot=await svg.boundingBox();assert.ok(tip.y>=plot.y+plot.height-1,'in-flow phone tooltip');await point.tap();
  }else{await point.hover();assert.equal(await chart.locator('output').getAttribute('data-trade-id'),'overview-2');await point.click();await point.click();}
  assert.equal(await chart.locator('output').count(),0,'repeat click / tap clears pin');
  for(const open of [false,true]){
   if(open)await summary.locator('summary').click();let baseline;
   for(const [label,amounts,net] of [['All trades',['+$110','−$40','+$60'],'+$245.00'],['Latest session',['+$60'],'+$60.00'],['Last 7 days',['+$110','−$40','+$60'],'+$130.00'],['All trades',['+$110','−$40','+$60'],'+$245.00']]){
    const button=chart.getByRole('button',{name:label,exact:true});await button.click();await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await button.getAttribute('aria-pressed'),'true');assert.equal(await summary.locator('details').evaluate(e=>e.open),open);assert.deepEqual(await summary.locator('ol li').allTextContents(),amounts);assert.equal(await summary.locator('[data-astra-stat=pnl] .astra-stat-value').textContent(),net);
    const bounds=await p.evaluate(()=>Object.fromEntries(['.astra-stats-panel','#equity-curve','.dashboard-review-range','.astra-chart-svg','.desk-legend','.desk-summary-foot'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [s,[b.x+scrollX,b.y+scrollY,b.width,b.height]]})));
    if(!baseline)baseline=bounds;else for(const [s,box] of Object.entries(bounds))assert.ok(box.every((n,i)=>Math.abs(n-baseline[s][i])<0.15),`${width}px ${label} open=${open} ${s}: ${baseline[s]} → ${box}`);
   }
  }
  if(width===1440){
    await svg.focus();await p.keyboard.press('End');await p.setViewportSize({width:390,height:900});
    await p.waitForFunction(()=>document.querySelector('.astra-chart-svg').viewBox.baseVal.width<500);
    assert.equal(await chart.locator('.astra-chart-main').getAttribute('data-chart-selected'),'4');
    assert.equal(await svg.evaluate(e=>e===document.activeElement),true);await p.setViewportSize({width,height:900});
    await chart.getByRole('button',{name:'Latest session'}).click();assert.equal(await chart.locator('output').count(),0);
    await chart.getByRole('button',{name:'All trades'}).click();
  }
  await svg.focus();await p.keyboard.press('End');await p.keyboard.press('ArrowLeft');let text=await chart.locator('output').innerText();for(const v of ['MNQ','Short','Trade P&L','−$40.00','Cumulative P&L','+$185.00'])assert.ok(text.includes(v),text);
  await p.keyboard.press('Home');text=await chart.locator('output').innerText();assert.ok(text.includes('Range start')&&!text.includes('Trade P&L'));
  await p.keyboard.press('Escape');assert.equal(await chart.locator('output').count(),0);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);assert.deepEqual(errors,[]);await p.close();console.log(width+'px: range, geometry, details, inspection pass');
 }
 for(const width of gesturesOnly?[]:[1440,1180,390,320]){
  const p=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  await p.goto(origin+'/__overview#cash');const card=p.locator('.astra-stats-panel'),chart=p.locator('#equity-curve');await chart.locator('svg.astra-chart-svg').waitFor();await p.evaluate(()=>document.fonts.ready);
  for(const open of [false,true]){if(open)await card.locator('summary').click();let initial;
    for(const [label,net,headline,closes] of [['All trades',true,'+$236.50',['+$110','−$40','+$60']],['Latest session',true,'+$51.50',['+$60']],['Last 7 days',false,'+$245.00',['+$110','−$40','+$60']]]){
      await chart.getByRole('button',{name:label,exact:true}).click();await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert.equal(await card.locator('[data-astra-stat=pnl] .astra-stat-value').innerText(),headline);assert.deepEqual(await card.locator('ol li').allTextContents(),closes);
      assert.equal(await chart.locator('.desk-series').count(),net?0:2);assert.equal(await chart.locator('.dashboard-review-cash-period').count(),net?1:0);
      await chart.locator('.astra-chart-svg').focus();await p.keyboard.press('End');const output=await chart.locator('output').innerText();assert.ok(output.includes(net?'Day net':'Trade P&L'),output);assert.ok(output.includes(net?'+$51.50':'+$60.00'),output);if(net)assert.ok(!output.includes('MES')&&!output.includes('Long'),'cash day has no trade identity');await p.keyboard.press('Escape');
      const boxes=await p.evaluate(()=>['.astra-stats-panel','#equity-curve','.astra-chart-svg','.desk-summary-foot'].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [b.x+scrollX,b.y+scrollY,b.width,b.height]}));
      if(!initial)initial=boxes;else assert.ok(boxes.every((b,i)=>b.every((n,j)=>Math.abs(n-initial[i][j])<.15)),`${width}px ${label} open=${open} cash geometry ${JSON.stringify(initial)} → ${JSON.stringify(boxes)}`);
    }
  }await p.close();console.log(width+'px: reconciled daily cash, gross fallback, funding and fee isolation pass');
 }
}finally{await browser?.close();await server.close();}
