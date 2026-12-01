// Default Dashboard, local synthetic rows only; never enable journal review.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {createServer} from 'vite';
const styles = [...(await readFile('src/main.tsx','utf8')).matchAll(/^import "([^";]+(?:css|fontsource[^";]*))";/gm)].map(([,s]) => `import '${s.startsWith('./') ? '/src/'+s.slice(2) : s}';`).join('\n');
const entry = `import React from 'react'; import {createRoot} from 'react-dom/client';
import {Dashboard} from '/src/components/DashboardView'; import {saveBrokerCash} from '/src/lib/brokerCash'; import {analyze,sampleTrades} from '/src/lib/risk'; ${styles}
const scenario=location.hash.slice(1);
const amounts={eur:[10,-1],mixed:[10,-1],refresh:[2,2],transition:[10,-1],unknown:[3],fraction:[1.125],overflow:[75000000000000,75000000000000,-75000000000000],duplicate:[10,10],peak:[13.43,-1000.20,1000.20],large:[75000000000000,.01],grouped:[60,-90,45],cash:[10],cashCent:[75000000000000,.01]};
const rows=amounts[scenario].map((pnl,i)=>({...sampleTrades[0],id:'fixture-'+i,pnl,date:'2026-10-12',market:i?'MNQ':'MES',side:i?'Short':'Long',source:{provider:'Rithmic',accountId:'81',accountKey:'test',currency:'USD'}}));
if(scenario==='eur'||scenario==='mixed') rows.forEach((r,i)=>{if(!i||scenario==='eur')r.source.currency='EUR'});
if(scenario==='transition'){rows[0].date='2026-09-01';rows[0].source.currency='EUR';}
if(scenario==='unknown')rows[0].source=undefined;
if(scenario==='duplicate')rows[1].id=rows[0].id;
if(scenario==='grouped')rows.forEach((r,i)=>Object.assign(r,{id:['tradovate-81:10:11','tradovate-81:10:12','tradovate-81:30:31'][i],market:'MES',side:'Long',source:{provider:'Tradovate',accountId:'81',pnlBasis:'gross_before_fees',timeZone:'UTC',openedAt:'2026-10-12T08:00:00.000Z',closedAt:'2026-10-12T12:0'+i+':00.000Z'}}));
if(scenario==='cashCent'){
 const owner='daily-cent';localStorage.setItem('cova-active-storage-identity-v1',owner);
 rows.forEach((t,i)=>{t.date=i?'2026-10-13':'2026-10-12';t.source={provider:'Tradovate',accountId:'81',pnlBasis:'gross_before_fees'}});
 const entries=[];let balance=0;
 const move=(day,deltaCents,category,type)=>entries.push({id:String(entries.length+1),at:day+'T12:00:00.000Z',deltaCents,balanceCents:balance+=deltaCents,category,type,currency:'USD'});
 for(let i=0;i<75;i++){move(rows[0].date,1e14,'trade','Trade Paired');move(rows[0].date,-1e14,'funding','Fund Transaction');}move(rows[1].date,1,'trade','Trade Paired');
 saveBrokerCash(owner,'81',{status:'reconciled',version:1,accountId:'81',currency:'USD',window:{startDate:'2026-10-12',endDate:'2026-10-14'},asOf:'2026-10-13T22:00:00.000Z',basis:'cash_movements_no_trade_allocation',grossCents:7500000000000001,feeCents:0,netCents:7500000000000001,nonTradingCents:-7500000000000000,openingBalanceCents:0,closingBalanceCents:1,entries},rows);
}
if(scenario==='cash'){
 rows[0].market='UNVERIFIED';rows[0].source={provider:'Tradovate',accountId:'81',pnlBasis:'gross_before_fees'};
 const owner='desk-cash-fixture';localStorage.setItem('cova-active-storage-identity-v1',owner);
 const entries=[[1000,'trade','Trade Paired'],[-19,'fee','Commission']].map(([deltaCents,category,type],i)=>({id:String(i+1),at:'2026-10-12T12:00:00.000Z',deltaCents,balanceCents:i?981:1000,category,type,currency:'USD'}));
 saveBrokerCash(owner,'81',{status:'reconciled',version:1,accountId:'81',currency:'USD',window:{startDate:'2026-10-12',endDate:'2026-10-13'},asOf:'2026-10-12T22:00:00.000Z',basis:'cash_movements_no_trade_allocation',grossCents:1000,feeCents:-19,netCents:981,nonTradingCents:0,openingBalanceCents:0,closingBalanceCents:981,entries},rows);
}
const root=createRoot(document.getElementById('root'));const render=(history)=>root.render(<main className="oa-dashboard-app"><div className="oa-dashboard-shell" data-workspace-section="dashboard" data-compact-navigation="true"><div className="workspace-content"><Dashboard analysis={analyze(history,[])} rules={[]} go={()=>{}}/></div></div></main>);render(rows);window.shrink=()=>render(rows.slice(0,1));`;
const server=await createServer({envDir:false,logLevel:'error',server:{host:'127.0.0.1',port:0},plugins:[{name:'overview-test',resolveId(id){if(id==='/__overview.tsx')return id},load(id){if(id==='/__overview.tsx')return entry},configureServer(v){v.middlewares.use(async(req,res,next)=>{if(req.url?.split('?')[0]!=='/__overview')return next();res.setHeader('Content-Type','text/html');res.end(await v.transformIndexHtml(req.url,'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/__overview.tsx"></script>'));});}}]});
let browser;
try {
 await server.listen(); const origin='http://127.0.0.1:'+server.httpServer.address().port;
 browser=await chromium.launch({channel:'chrome'});
 const failures=[];
 for(const width of [1440,390]){
  const p=await browser.newPage({viewport:{width,height:900},isMobile:width===390,hasTouch:width===390,reducedMotion:'reduce'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>r.request().url().startsWith(origin)?r.continue():r.abort());
  for(const scenario of ['eur','unknown','mixed','fraction','duplicate','overflow','peak','large','grouped','cash','cashCent','transition','refresh']){
   // A query change forces a fresh mount even when only the hash fixture differs.
   await p.goto(origin+'/__overview?case='+scenario+'#'+scenario);await p.locator('#desk-summary-title').waitFor();
   const area=p.locator('#overview-widgets'), chart=area.locator('#equity-curve'), svg=chart.locator('.astra-chart-svg');
   const value=id=>area.locator(`[data-astra-stat=${id}] .astra-stat-value`).innerText();
   const inspect=async index=>{if(width===390){await svg.scrollIntoViewIfNeeded();const dot=await svg.locator(`[data-observation-index="${index}"]`).boundingBox();await p.touchscreen.tap(dot.x+dot.width/2,dot.y+dot.height/2);}else {await svg.focus();await p.keyboard.press('End');}return chart.locator('output').innerText();};
   try{
    if(['eur','unknown','mixed','fraction','duplicate','overflow'].includes(scenario)){
     for(const id of ['pnl','drawdown','profit-factor'])assert.equal(await value(id),'Unavailable');
     assert.equal(await svg.count(),0,'no unsupported axis, endpoint or inspector');assert.match(await chart.innerText(),/currency|whole cents|minor-unit|identity/i);
     const last=await area.locator('ol').innerText();if(scenario==='eur'||scenario==='mixed')assert.match(last,/10.00 \(EUR\)/);if(scenario==='mixed')assert.match(last,/−\$1.00/);if(scenario==='transition'){rows[0].date='2026-09-01';rows[0].source.currency='EUR';}
if(scenario==='unknown')assert.match(last,/currency unknown/);
    }else if(scenario==='transition'){
     for(const open of [false,true]){
      if(open)await area.locator('.astra-metric-details summary').click();let first;
      for(const [label,expected] of [['All trades','Unavailable'],['Latest session','−$1.00'],['All trades','Unavailable']]){
       await chart.getByRole('button',{name:label,exact:true}).click();await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
       assert.equal(await value('pnl'),expected);assert.equal(await svg.count(),Number(expected!=='Unavailable'));
       const boxes=await area.evaluate(root=>['.astra-stats-panel','#equity-curve','.dashboard-review-range','.desk-summary-foot'].map(s=>{const b=root.querySelector(s).getBoundingClientRect();return [b.x+scrollX,b.y+scrollY,b.width,b.height]}));
       if(first)assert.ok(boxes.every((b,i)=>b.every((n,j)=>Math.abs(n-first[i][j])<.15)),`range stability: ${JSON.stringify(first)} to ${JSON.stringify(boxes)}`);else first=boxes;
      }
     }
    }else if(scenario==='refresh'){
     const text=await inspect(2);assert.match(text,/MNQ/);assert.match(text,/Short/);assert.equal(await chart.locator('output').getAttribute('data-trade-id'),'fixture-1');
     await p.evaluate(()=>window.shrink());await p.waitForFunction(()=>document.querySelector('[data-dashboard-trade-count="1"]') && !document.querySelector('.desk-tip'),{},{timeout:2000});
     assert.equal(await value('pnl'),'+$2.00');
    }else if(scenario==='peak'){
     assert.deepEqual(await area.locator('.desk-distribution b').allTextContents(),['2','1']);assert.equal(await value('drawdown'),'−$1,000.20');
    }else if(scenario==='large'){
     const text=await inspect(2);assert.equal(await chart.locator('.desk-tip-amount').innerText(),'+$0.01',text);assert.equal(await chart.locator('output').getAttribute('data-trade-id'),'fixture-1');assert.match(text,/MNQ/);assert.match(text,/Short/);
     const end='+$75,000,000,000,000.01';assert.equal(await value('pnl'),end);assert.equal(await chart.locator('.astra-chart-endpoint').textContent(),end);assert.equal(await chart.locator('.desk-tip-total b').innerText(),end);assert.ok((await svg.getAttribute('aria-label')).includes(end.slice(1)));
    }else if(scenario==='grouped'){
     assert.match(await area.locator('[data-astra-stat=win-rate]').innerText(),/1 of 2 entries won/);const count=await chart.locator('[data-dashboard-trade-count]').innerText();assert.match(count,/2 entries/);assert.match(count,/3 (?:individual )?closes/);assert.equal(await chart.locator('[data-dashboard-trade-count]').getAttribute('data-dashboard-trade-count'),'2');assert.match(await inspect(3),/Close 3/);
    }else if(scenario==='cashCent'){
     const text=await inspect(1);assert.match(text,/Day net/);assert.equal(await chart.locator('.desk-tip-amount').innerText(),'+$0.01');assert.equal(await chart.locator('.desk-tip-total b').innerText(),'+$75,000,000,000,000.01');assert.equal(await chart.locator('.desk-series').count(),0);
    }else{
     assert.equal(await value('pnl'),'+$9.81');assert.equal(await value('drawdown'),'Unavailable');assert.match(await area.locator('ol').innerText(),/currency unknown/);const text=await inspect(0);assert.match(text,/Day net/);assert.match(text,/\+\$9.81/);assert.doesNotMatch(text,/UNVERIFIED|Long|Trade P&L/);assert.equal(await chart.locator('.desk-series').count(),0);
    }
    console.log(width,scenario,'pass');
   }catch(e){failures.push(`${width} ${scenario}: ${e.message}`);}
  }assert.deepEqual(errors,[]);await p.close();
 }assert.deepEqual(failures,[]);
}finally{await browser?.close();await server.close();}
