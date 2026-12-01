// Local regression only: supplies two disjoint account scopes to the real dashboard.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const scratch = await mkdtemp(join(tmpdir(), 'cova-ledger-'));
const styles = [...(await readFile('src/main.tsx', 'utf8')).matchAll(/import ["']([^"']+)["'];/g)]
  .map(m => m[1]).filter(s => s.startsWith('@fontsource') || s.endsWith('.css'))
  .map(s => `import ${JSON.stringify(s.startsWith('./') ? `/src/${s.slice(2)}` : s)};`).join('\n');
const entry = `import React, {useState} from 'react'; import {createRoot} from 'react-dom/client';
import {Dashboard} from '/src/components/DashboardView.tsx'; import {WorkspaceShell} from '/src/components/WorkspaceShell.tsx';
import {analyze} from '/src/lib/risk.ts'; ${styles}
function Test() {const [account,switchAccount]=useState('one'); const [edited,setEdited]=useState({}); window.switchTestAccount=switchAccount;
 const trades=Array.from({length:account==='one'?7:1},(_,i)=>({id:'row-'+i,date:'2026-01-'+String(i+1).padStart(2,'0'),market:account==='one'?'MNQ':'MES',side:i%2?'Long':'Short',contracts:i+1,entry:i+0.125,exit:i+0.25,pnl:(i%2?i*522:-i*212)/100,risk:0,riskStatus:'missing',setup:i===0?' =1+1':'Breakout',notes:edited[account+i]??'record '+i,manual:{accountKey:account,currency:'USD',pnlBasis:'reported_net'}}));
 const route=s=>window.testRoute=s;return <div className="oa-dashboard-app"><WorkspaceShell brokerLabel="Manual" section="dashboard" go={route} signOut={()=>{}} deleteAccount={()=>{}}><Dashboard selectedAccount={account} noteDraftOwner="ledger-check" analysis={analyze(trades,[])} rules={[]} go={route} onAddManualTrade={()=>'Not submitted'} onSaveTradeNote={(id,note)=>{setEdited({...edited,[account+id.slice(4)]:note});return true;}} /></WorkspaceShell></div>}
 createRoot(document.getElementById('root')).render(<Test/>);`;
let browser, server;
try {
  server = await createServer({ cacheDir:join(scratch,'vite'), envDir:scratch, logLevel:'error',server:{host:'127.0.0.1',port:0}, plugins:[{
    name:'ledger-regression',resolveId(id){if(id==='/__ledger.tsx')return id;},load(id){if(id==='/__ledger.tsx')return entry;},
    configureServer(vite){vite.middlewares.use(async(req,res,next)=>{if(req.url!=='/__ledger.html')return next();res.setHeader('Content-Type','text/html');res.end(await vite.transformIndexHtml(req.url,'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__ledger.tsx"></script></body></html>'));});}
  }] }); await server.listen();
  browser = await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
  const origin=`http://127.0.0.1:${server.httpServer.address().port}`;
  for(const width of [1440,768,390,320]) {
    const context=await browser.newContext({viewport:{width,height:900},isMobile:width<400,hasTouch:width<400,reducedMotion:'reduce'});
    const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    await page.goto(origin+'/__ledger.html');await page.getByRole('heading',{name:'Recent trades',exact:true}).waitFor();await page.evaluate(()=>document.fonts.ready);
    const ledger=page.locator('.astra-recent-trades');assert.equal(await ledger.getByRole('button',{name:'Reported P&L',exact:true}).count(),1,'sortable reported P&L header');
    const btn=(name)=>ledger.getByRole('button',{name,exact:true});
    const rows=ledger.locator('tbody tr[data-recent-trade]'),first=rows.first(),all=ledger.getByRole('checkbox').first();
    assert.equal(await rows.count(),4);assert.equal(await first.getAttribute('data-recent-trade'),'row-6');assert.equal(await first.locator('[data-field=r]').innerText(),'—');
    const sc=ledger.getByRole('region');await ledger.scrollIntoViewIfNeeded();
    const bounds=await ledger.evaluate(e=>{const scroll=e.querySelector('.ledger-scroll'),rect=s=>e.querySelector(s).getBoundingClientRect();return {
      overflow:scroll.scrollWidth-scroll.clientWidth,docFits:document.documentElement.scrollWidth<=innerWidth,
      primary:getComputedStyle(e.querySelector('.ledger-primary')).backgroundColor,table:getComputedStyle(e.querySelector('tbody tr')).display,
      pnlFits:rect('tbody [data-field=pnl]').right<=scroll.getBoundingClientRect().right,smallStack:rect('.ledger-primary').bottom<=rect('.ledger-actions button:nth-child(2)').top,
      side:getComputedStyle(e.querySelector('[data-side=Short]')).backgroundColor,header:rect('thead').height,row:rect('tbody tr').height,width:e.clientWidth,
    };});console.log(width,bounds);assert(bounds.docFits);assert.equal(bounds.primary,'rgb(52, 92, 231)');assert.equal(bounds.table,'table-row');assert.equal(bounds.side,'rgb(65, 33, 42)');assert.equal(bounds.row,51);assert.equal(bounds.header,39);
    if(width<400){assert(bounds.overflow>0 && bounds.smallStack);assert(bounds.pnlFits,'P&L fits initial phone viewport');}
    if(width===1440)assert.equal(bounds.overflow,0);
    if(process.env.LEDGER_EVIDENCE){await mkdir(process.env.LEDGER_EVIDENCE,{recursive:true});await ledger.screenshot({path:join(process.env.LEDGER_EVIDENCE,`ledger-${width}.png`)});}
    const size=ledger.getByRole('combobox',{name:'Trades per page'});assert.match(await ledger.locator('.ledger-summary').innerText(),/\+\$21\.54/);await size.selectOption('2');await btn('Next page').click();assert.equal(await first.getAttribute('data-recent-trade'),'row-4');assert(await btn('Page 2').evaluate(b=>b===document.activeElement),'focus follows pagination');
    await first.getByRole('checkbox').check();assert.equal(await all.evaluate(el=>el.indeterminate),true);await btn('Previous page').click();
    const csv=async(button)=>{const [download]=await Promise.all([page.waitForEvent('download'),button.click()]);assert.equal(download.suggestedFilename(),'cova-trades.csv');return readFile(await download.path(),'utf8');};
    const picked=await csv(btn('Export 1 selected trades as CSV'));assert.equal(picked.trim().split('\r\n').length,2);assert(picked.includes('2026-01-05'));assert(!picked.includes('2026-01-07'));
    await all.check();assert.equal((await csv(btn('Export 7 selected trades as CSV'))).trim().split('\r\n').length,8);await all.uncheck();
    const full=await csv(btn('Export trades as CSV'));assert(full.includes(`"' =1+1"`));assert(!full.includes('record 0'));assert(!full.includes('row-'));
    await btn('Reported P&L').click();assert.equal(await first.getAttribute('data-recent-trade'),'row-6');await btn('Reported P&L').press('Enter');assert.equal(await first.getAttribute('data-recent-trade'),'row-5');
    const more=first.getByRole('button',{name:/^Actions for/});await more.focus();await more.press('ArrowUp');const menu=page.getByRole('menu');const single=menu.getByRole('menuitem',{name:'Export trade'});assert.equal(await single.evaluate(el=>el===document.activeElement),true);
    const one=await csv(single);assert(one.includes('2026-01-06'));assert.equal(one.trim().split('\r\n').length,2);await more.click();await page.keyboard.press('Escape');assert.equal(await more.evaluate(el=>el===document.activeElement),true);
    await more.click();await menu.getByRole('menuitem',{name:'View trade'}).click();const note=page.getByRole('dialog').getByRole('textbox');assert.equal(await note.inputValue(),'record 5');await note.fill('updated scoped note');await page.getByRole('dialog').getByRole('button',{name:'Save note'}).click();
    await first.getByRole('button',{name:/^Review /}).click();assert.equal(await note.inputValue(),'updated scoped note');await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Latest session',exact:true}).click();assert.equal(await rows.count(),1);await btn('View all trades').click();assert.equal(await page.getByRole('dialog').locator('tbody tr').count(),7);await page.keyboard.press('Escape');
    await btn('Add trade').click();assert.equal(await page.getByRole('dialog').count(),1);await page.keyboard.press('Escape');await btn('Import trades').click();assert.equal(await page.evaluate(()=>window.testRoute),'import');
    await page.getByRole('button',{name:'All trades',exact:true}).click();await all.check();await page.evaluate(()=>window.switchTestAccount('two'));await first.getByRole('button',{name:/^Review MES /}).waitFor();assert.equal(await all.isChecked(),false);const switched=await csv(btn('Export trades as CSV'));assert(switched.includes('MES'));assert(!switched.includes('MNQ'));
    assert.deepEqual(errors,[]);await context.close();console.log(`PASS recent trades ledger at ${width}px`);
  }
} finally {await browser?.close();await server?.close();await rm(scratch,{recursive:true,force:true,maxRetries:5});}
