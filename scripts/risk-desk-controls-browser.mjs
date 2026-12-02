// Canonical App + CSS; isolated browser identity, local storage only. No remote requests.
import assert from 'node:assert/strict';
import {before, after, test} from 'node:test';
import {createServer} from 'node:http';
import {mkdtemp, mkdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {build} from 'vite';
import {chromium} from 'playwright';
import {workspaceBrowserOptions, workspaceEvidence} from './workspace-browser-support.mjs';
import load from './helpers/load-ts.cjs';
const {defaultRules}=load('src/lib/risk.ts');
const trade={id:'manual-controls-original',market:'ES',date:'2026-10-05',side:'Short',entry:120,exit:110,contracts:1,pnl:100,risk:50,riskStatus:'provided',setup:'Breakout',notes:'Isolated review note',manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}};
let server,browser,origin,out;
before(async()=>{
  const dir=workspaceEvidence('risk-desk-controls');await mkdir(dir,{recursive:true});out=await mkdtemp(join(dir,'run-'));console.log('Screenshots:',out);
  const bundle=await build({envDir:false,logLevel:'error',build:{write:false},define:{'import.meta.env.VITE_WORKSPACE_SYNC_ENABLED':'"true"'},plugins:[{name:'local-controls-session',enforce:'pre',transform(code,id){if(!id.endsWith('/src/lib/supabaseClient.ts'))return;return code.replace('export function getSupabaseClient() {',`export function getSupabaseClient() {return {auth:{getSession:async()=>({data:{session:window.qaSession}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}};}\nfunction unusedClient() {`);}}]});
  const files=new Map(bundle.output.map(o=>['/'+o.fileName,o.type==='chunk'?o.code:o.source]));
  const wordmark='/media/wordmark-options/cova-wordmark-option-3-sleek-cropped.png';files.set(wordmark,await readFile('public'+wordmark));
  server=createServer((req,res)=>{const url=new URL(req.url,'http://localhost').pathname;const name=url==='/'?'/index.html':url;const data=files.get(name);if(data==null){res.writeHead(404);return res.end();}res.setHeader('Content-Type',({'js':'text/javascript','css':'text/css','html':'text/html','woff2':'font/woff2','svg':'image/svg+xml','png':'image/png'})[name.split('.').pop()]||'application/octet-stream');res.end(data);});await new Promise(r=>server.listen(0,'127.0.0.1',r));origin=`http://127.0.0.1:${server.address().port}`;browser=await chromium.launch(workspaceBrowserOptions);
});
after(async()=>{await browser?.close();if(server)await new Promise(r=>server.close(r));});
async function scenario(t,width,route){
 const owner=crypto.randomUUID(),errors=[],writes=[];const ctx=await browser.newContext({viewport:{width,height:width===320?568:900},isMobile:width<=390,hasTouch:width<=390,reducedMotion:'reduce'});t.after(async()=>{await ctx.close();assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin){errors.push('Unexpected external request: '+u.origin+u.pathname);return r.abort();}if(u.pathname.startsWith('/api/')){if(r.request().method()!=='GET'&&!u.pathname.includes('/auth/consent'))writes.push(u.pathname);return r.fulfill(u.pathname==='/api/auth/consent'?{json:{accepted:true}}:{status:404,json:{error:'Local fixture'}});}return r.continue();});
 await ctx.addInitScript(({owner,trade,defaultRules})=>{if(window!==window.top)return;const email='controls@example.invalid',sessionId='controls-fixture';window.qaSession={user:{id:owner,email,app_metadata:{plan:'pro'}},access_token:'qa.'+btoa(JSON.stringify({session_id:sessionId}))+'.fixture'};localStorage.setItem('cova-auth-session-v1',JSON.stringify({source:'supabase',userId:owner,providerSessionId:sessionId,email,signedInAt:new Date().toISOString()}));localStorage.setItem('cova-workspace-mode-v2:'+owner,'local');const key='cova-react-risk-os-v2:'+owner;if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({trades:[trade],rules:defaultRules,tradeAccount:'local'}));},{owner,trade,defaultRules});
 const p=await ctx.newPage();p.setDefaultTimeout(5000);p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/#'+route);await p.locator('.oa-dashboard-shell').waitFor();return {p,ledger:()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),'cova-react-risk-os-v2:'+owner)};
}
const paint=(el,prop)=>el.evaluate((e,p)=>getComputedStyle(e)[p],prop);
// The roots used by the journal/risk and Tradovate paths, plus the existing NG suggestion.
// These are logging suggestions, not a statement of provider coverage or a symbol allowlist.
const supportedRoots = 'NQ MNQ ES MES YM MYM RTY M2K CL MCL GC MGC SI SIL HG ZB ZN ZF ZT NG'.split(' ');
const addTrade = p => p.locator('.astra-trade-actions').getByRole('button',{name:'Add trade',exact:true});
async function saveMarket(d) {
  for (const [name,value] of Object.entries({date:'2026-10-06',contracts:'1',entry:'100',exit:'101',pnl:'17.25'})) await d.locator(`[name=${name}]`).fill(value);
  await d.getByRole('button',{name:'Save trade',exact:true}).click();
  await d.waitFor({state:'detached'});
}
test('Manual picker lists and logs every established root, retaining user-entered net P&L', async t => {
  const {p,ledger}=await scenario(t,1440,'dashboard'), add=addTrade(p), d=p.getByRole('dialog',{name:'Add trade'});
  for (const [i,root] of supportedRoots.entries()) {
    await add.click(); await d.getByRole('combobox',{name:'Market',exact:true}).click();
    if (!i) {
      const listed=await d.locator('[role=option] small').allTextContents();
      assert.deepEqual([...new Set(listed)].sort(), [...listed].sort(),'no duplicate symbols');
      assert.deepEqual(supportedRoots.filter(symbol=>!listed.includes(symbol)),[],'missing established roots');
    }
    const search=d.getByPlaceholder('Search markets or symbols');
    if(root==='ZB') {
      await search.fill('U.S. Treasury');
      await d.getByRole('option',{name:/Treasury Bond ZB$/}).waitFor();
      await d.screenshot({path:join(out,'treasury-markets-1440.png')});
    }
    await search.fill(root);
    if (root==='SIL') { // "Silver SI" also matches the prefix; exact ticker must win Enter.
      await d.getByPlaceholder('Search markets or symbols').press('Enter');
    } else {
      await d.getByRole('option',{name:new RegExp(` ${root}$`)}).click();
    }
    assert.equal(await d.locator('[name=market]').inputValue(),root);
    await saveMarket(d);
  }
  await p.reload(); await add.waitFor();
  const {trades}=await ledger(); assert.deepEqual(trades[0],trade);
  assert.deepEqual(trades.slice(1).map(row=>[row.market,row.pnl,row.manual.accountKey]),supportedRoots.map(root=>[root,17.25,'local']));
});
test('Manual picker logs a typed symbol directly, including partial suggestion matches', async t => {
  const {p,ledger}=await scenario(t,390,'dashboard'), add=addTrade(p), d=p.getByRole('dialog',{name:'Add trade'});
  const market=d.getByRole('combobox',{name:'Market',exact:true}), search=d.getByPlaceholder('Search markets or symbols');
  for (const [query,symbol] of [['  qa/brk.b-7  ','QA/BRK.B-7'],['ndx','NDX']]) {
    await add.click(); await market.click(); await search.fill(query);
    const option=d.getByRole('option',{name:`Use this symbol ${symbol}`,exact:true});
    assert.equal(await option.count(),1,'the typed symbol is a selectable option');
    if(symbol==='NDX') { // Alias search must not force one of the Nasdaq futures.
      assert(await d.getByRole('option',{name:/Nasdaq.* NQ$/}).count()); await option.tap();
    } else {
      await d.screenshot({path:join(out,'typed-market-390.png')}); await search.press('Enter');
    }
    assert.equal(await market.inputValue(),symbol); assert.equal(await market.getAttribute('aria-expanded'),'false');
    assert(await market.evaluate(e=>e===document.activeElement)); await saveMarket(d);
  }
  await p.reload(); await add.waitFor(); assert.deepEqual((await ledger()).trades.map(t=>t.market),[trade.market,'QA/BRK.B-7','NDX']);
  await add.click(); await market.click();
  for(const value of ['/BAD','NO SPACE','A'.repeat(21),'BAD_UNDERSCORE']) {
    await search.fill(value); await d.getByRole('status').filter({hasText:'No matching markets.'}).waitFor();
    assert.equal(await d.getByRole('listbox',{name:'Markets'}).getByRole('option').count(),0,value);
    await search.press('Enter'); assert.equal(await market.inputValue(),'');
  }
  await search.press('Escape'); await d.getByRole('button',{name:'Close Add trade'}).click();
  assert.equal((await ledger()).trades.length,3);
});
for(const width of [1440,390,320]){
 test(`Action priority, Market search and owned manual save at ${width}`,async t=>{
  const {p,ledger}=await scenario(t,width,'dashboard');const add=p.locator('.astra-trade-actions').getByRole('button',{name:'Add trade',exact:true}),imp=p.locator('.astra-trade-actions .astra-import-action');await add.waitFor();
  assert.equal(await paint(add,'backgroundColor'),'rgb(0, 85, 255)');assert.equal(await paint(imp,'backgroundColor'),'rgb(21, 21, 21)');assert.equal(await paint(add,'height'),width<=650?'44px':'40px');
  await p.locator('.astra-trade-actions').screenshot({path:join(out,`actions-${width}.png`)});await add.click();const d=p.getByRole('dialog',{name:'Add trade'}),market=d.getByRole('combobox',{name:'Market',exact:true}),search=d.getByPlaceholder('Search markets or symbols');assert(await d.evaluate(e=>e.matches(':modal')));if(width>=375 && width<=850){const row=await d.evaluate(dialog=>[...dialog.querySelectorAll('[name=date], [name=market]')].map(e=>({y:e.getBoundingClientRect().y,h:e.getBoundingClientRect().height,m:getComputedStyle(e.parentElement).margin,align:getComputedStyle(e.parentElement).alignSelf})));assert(Math.abs(row[0].y-row[1].y)<1 && Math.abs(row[0].h-row[1].h)<1,JSON.stringify(row));}await market.press('ArrowDown');await search.fill('E-mini Nasdaq');await search.press('End');await search.press('Enter');assert.equal(await d.locator('[name=market]').inputValue(),'MNQ');
  await market.press('Space');await search.fill('no_such_market');await d.getByText('No matching markets.').waitFor();await search.press('Escape');assert(await d.evaluate(e=>e.matches(':modal')));assert(await market.evaluate(e=>e===document.activeElement));await market.press('Enter');await search.fill('custom');await search.press('Enter');await d.locator('[name=market]').fill('MY/ROOT.Z-7');await market.click();assert.equal(await market.getAttribute('aria-expanded'),'false','a manual symbol stays editable when tapped');
  for(const [name,v] of Object.entries({date:'2026-10-06',contracts:'1',entry:'100',exit:'110',pnl:'45.50'}))await d.locator(`[name=${name}]`).fill(v);await d.locator('summary').click();await d.locator('[name=setup]').fill('Custom');await d.locator('[name=notes]').fill('Private note');await market.fill('BAD SYMBOL');await d.getByRole('button',{name:'Save trade'}).click();assert.match(await d.getByRole('alert').innerText(),/symbol and side/);assert.equal((await ledger()).trades.length,1);await market.fill('MY/ROOT.Z-7');await d.getByRole('button',{name:'Save trade'}).click();await d.waitFor({state:'detached'});await p.reload();await add.waitFor();const saved=await ledger();assert.equal(saved.trades.length,2);assert.deepEqual(saved.trades[0],trade);const row=saved.trades[1];assert.equal(row.market,'MY/ROOT.Z-7');assert.equal(row.notes,'Private note');assert.equal(row.setup,'Custom');assert.equal(row.manual.accountKey,'local');assert.equal(row.pnl,45.5);assert(!('tags' in row));
  await add.click();await market.click();await search.fill('micro');const bounds=await d.locator('.manual-market-panel').boundingBox(),grid=await d.locator('.manual-trade-fields').boundingBox();assert(Math.abs(bounds.width-grid.width)<2,'in-flow picker panel uses the dialog form width');await search.scrollIntoViewIfNeeded();await d.screenshot({path:join(out,`market-${width}.png`)});assert(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1));await search.press('Home');await search.press('Enter');assert.equal(await market.inputValue(),'MES');await d.getByRole('button',{name:'Clear Market'}).click();assert.equal(await market.inputValue(),'');await market.press('ArrowUp');const last = d.getByRole('option',{name:'Enter another symbol'});assert(await last.evaluate(e=>{const l=e.closest('[role=listbox]');return e.getBoundingClientRect().bottom<=l.getBoundingClientRect().bottom+1;}),'ArrowUp opens on a visible last option');await search.fill('Silver');const silver=d.getByRole('option',{name:'Silver SI',exact:true});if(width<=390)await silver.tap();else await silver.click();assert.equal(await market.inputValue(),'SI');await market.press('ArrowDown');await search.press('Tab');await search.waitFor({state:'detached'});assert(await d.evaluate(e=>e.contains(document.activeElement)));await market.press('Escape');await d.waitFor({state:'detached'});assert(await add.evaluate(e=>e===document.activeElement));await imp.click();await p.waitForFunction(()=>!document.querySelector('.astra-dashboard'));assert.match(p.url(),/#(?:import|connect)/);
 });
 test(`Limits edits, validation and readback at ${width}`,async t=>{
  const {p,ledger}=await scenario(t,width,'rules');const panel=p.locator('.limits-core'),r=panel.locator('[data-rule-metric=maxDailyLoss]'),field=r.locator('input[type=number]'),toggle=r.getByRole('switch');await panel.waitFor();assert.equal(await paint(panel,'backgroundColor'),'rgb(21, 21, 21)');assert.equal(await paint(panel,'borderRadius'),'10px');await field.fill('50');await field.press('Enter');await r.getByRole('alert').waitFor();assert.equal((await ledger()).rules.find(x=>x.metric==='maxDailyLoss').limit,2500);await field.fill('1450');await field.press('Enter');await toggle.click();await p.reload();await panel.waitFor();assert.equal(await field.inputValue(),'1450');assert.equal(await toggle.getAttribute('aria-checked'),'false');await r.locator('summary').click();await r.getByRole('slider').waitFor();await p.locator('.limits-advanced > summary').click();await p.locator('.limits-advanced input[type=number]').first().waitFor();assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.locator('[data-toast-kind="sign-in"]').waitFor({state:'hidden',timeout:12000});await p.screenshot({path:join(out,`limits-${width}.png`)});
 });
 test(`Insights keeps its three working questions at ${width}`,async t=>{
  const {p}=await scenario(t,width,'coach');const panel=p.locator('.ip-setups');await panel.waitFor();assert.equal(await paint(panel,'backgroundColor'),'rgb(21, 21, 21)');assert.equal(await paint(panel.locator('h2'),'fontSize'),'17px');await p.locator('[data-toast-kind="sign-in"]').waitFor({state:'hidden',timeout:12000});await p.screenshot({path:join(out,`insights-${width}.png`)});for(const [index,key] of [[1,'tripping'],[2,'why'],[0,'working']]){await p.locator('.ip-question').nth(index).click();assert.equal(await p.locator('.ip-workbench').getAttribute('data-question'),key);}await panel.locator('[data-setup-row]').first().click();await p.locator('#ip-setup-evidence').waitFor();assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 });
}
