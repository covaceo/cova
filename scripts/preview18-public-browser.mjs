// Run with node scripts/preview18-public-browser.mjs. No external site or API access.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { build, preview } from "vite";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve('tmp/public-site-browser');
const buildDir = path.join(root,'dist');
const origin = 'https://preview.cova.invalid';
const failures = [];
const result = [];
const sizes = (process.env.PUBLIC_WIDTHS || "1440,1024,768,390,320").split(",").map(Number);

fs.mkdirSync(root,{recursive:true});
Object.assign(process.env, {
  VITE_COVA_BILLING_ENABLED: 'true',
  VITE_GOOGLE_AUTH_ENABLED: 'true',
  VITE_SUPABASE_URL: 'https://fixture.supabase.invalid',
  VITE_SUPABASE_ANON_KEY: 'local-only',
  VITE_ENABLE_DEMO_PREVIEW: 'false',
});
await build({logLevel:'error', build:{outDir:buildDir, emptyOutDir:false}});
const server=await preview({build:{outDir:buildDir},preview:{host:'127.0.0.1',port:0,open:false}});
const local='http://127.0.0.1:'+server.httpServer.address().port;
const browser=await chromium.launch({channel:'chrome',headless:true});

async function visit(width) {
  const height=width>=1200?980:width>=720?900:844;
  const ctx=await browser.newContext({viewport:{width,height},deviceScaleFactor:width>=1200?.65:1,
    isMobile:width<720,hasTouch:width<720,serviceWorkers:'block',reducedMotion:width===1440?'no-preference':'reduce'});
  const p=await ctx.newPage();
  p.setDefaultTimeout(5500);
  p.on('pageerror',error=>failures.push([width,'JS',error.message.slice(0,125)]));
  p.on('console',msg=>{if(msg.type()==='error')failures.push([width,'console',msg.text().slice(0,125)])});
  p.on('response',response=>{if(response.status()>=400)failures.push([width,response.status(),new URL(response.url()).pathname])});
  await ctx.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin===origin&&r.request().method()==='GET'&&!url.pathname.startsWith('/api/')){
      try{return await r.fulfill({response:await r.fetch({url:local+url.pathname+url.search,maxRedirects:0})})}
      catch(err){if(!p.isClosed())failures.push([width,'local',url.pathname]);return}
    }
    failures.push([width,'unexpected request',r.request().method(),url.pathname]);
    return r.abort();
  });

  const loc=s=>p.locator(s);
  const nav=async section=>{
    await p.goto(origin+'/#'+section,{waitUntil:'domcontentloaded'});
    await loc('#cova-public[data-route="'+section+'"] main').waitFor();
    await p.evaluate(()=>document.fonts.ready.then(()=>true));
  };
  const inspect=async (name,fullPage=false)=>{
    await p.waitForTimeout(110);
    const data=await p.evaluate(()=>({
      width:document.documentElement.scrollWidth, screen:window.innerWidth, text:document.body.innerText,
      broken:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length,
      headline:document.querySelector('h1,h2')?.textContent?.slice(0,65)
    }));
    if(data.width>width+1 || data.screen!==width || data.broken>0 || !data.headline)failures.push([width,name,data.width,data.screen,data.broken,data.headline]);
    if(/Dev preview|Try a sample|\$29\b|\$30\b|fictional workspace|Explore six trades/i.test(data.text))failures.push([width,name,'stale content']);
    if(width===1440||width===390||name==='pro'||name==='gate')await p.screenshot({path:path.join(root,name+'-'+width+'.png'),fullPage,animations:'disabled'});
    result.push([width,name]);
  };
  const closeSheet=async()=>{await p.keyboard.press("Escape");await loc("dialog[open]").waitFor({state:'hidden'})};
  const auth=async(name)=>{
    const sheet=loc('.entry-form');await sheet.waitFor();
    assert.equal(await sheet.locator('.entry-google svg').count(),1);
    assert.equal(await sheet.getByText('Continue with Google').count(),1);
    if(name==='pro') assert.match(await sheet.innerText(),/\$10 per month/);
    await p.waitForTimeout(330);
    await inspect(name);
    await p.keyboard.press("Escape");
    await sheet.waitFor({state:"hidden"});
  };
  const header=async action=>{
    const menu=loc('.public-nav .navtoggle');
    if(await menu.isVisible()){
      await menu.click();
      await loc('.nav-dialog').getByText(action,{exact:true}).click();
    }else await loc('.public-nav').getByText(action,{exact:true}).click();
  };
  try{
    await nav('home');
    await loc('#opening-title').waitFor();
    await p.waitForFunction(()=>Boolean(document.querySelector('.spacewalker')));
    assert.equal(await loc('#reviews .review-author').count(),3);
    if(width===1440){
      const before=await loc('.spacewalker').evaluate(x=>getComputedStyle(x).transform);
      await p.waitForTimeout(520);
      assert.notEqual(await loc('.spacewalker').evaluate(x=>getComputedStyle(x).transform),before,'astronaut movement');
    }
    await loc('.contract-study').scrollIntoViewIfNeeded();
    await p.waitForFunction(()=>getComputedStyle(document.querySelector('.cs-scan')).opacity==='1'&&document.querySelector('.cs-line')?.width>0);
    await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await inspect('home',true);
    for(const key of ['insights','limits','journal']){
      await loc('.recall-tab').filter({hasText:new RegExp(key,'i')}).first().click();
      await loc('.recall[data-view="'+key+'"]').waitFor();
      assert.equal(await loc('.recall').locator('a,button:not(.recall-tab),input,textarea').count(),0);
    }
    await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await header('Sign in');
    await auth('login');
    await loc('.public-nav .small-btn').first().click();
    await auth('signup');
    await header('Pricing');
    await loc('.price-page').waitFor();
    assert.match(await loc('.offer.pro .price').innerText(),/\$10/);
    assert.equal(await loc('.offers .offer').count(),2);
    assert.doesNotMatch(await loc('.offer.pro').innerText(),/Covee/i);
    assert.match(await loc('.price-page').innerText(),/Covee requires a separate invitation/);
    await inspect('pricing',true);
    await loc('.offer.pro button').click();await auth('pro');
    for(const detail of await loc('.pricing-qs details').all()){
      await detail.locator('summary').click();
      assert.ok(await detail.evaluate(x=>x.open));
    }
    await nav('covee');await inspect('covee',true);
    assert.match(await loc('main').innerText(),/available by invitation/i);
    assert.equal(await loc('main a[href="#ask-cova"]').count(),0);
    assert.equal(await loc('main input, main textarea, main [contenteditable]').count(),0);
    assert.ok(await loc('main a[href="#pricing"]').count()>0);

    await nav('features');await inspect('features',true);
    for(const chip of await loc('.feature-chip').all())await chip.click();
    for(const stat of await loc('.result-stat').all()){
      await stat.click();await loc('dialog[open]').waitFor();await closeSheet();
    }
    await loc('.linked-chip').click();await loc('dialog[open]').waitFor();await closeSheet();
    await p.getByRole('button',{name:'Second loss'}).click();
    await p.getByRole('button',{name:'Raise contract limit'}).click();
    await p.getByRole('button',{name:'Lower contract limit'}).click();
    await loc('.import-more button').click();await loc('dialog[open]').waitFor();await closeSheet();
    await nav('resources');await inspect("resources",true);
    const steps=await loc('.step-trigger').all();
    assert.ok(steps.length>=3);
    for(const step of steps){
      await step.click();
      assert.equal(await step.getAttribute('aria-pressed'),'true');
      await p.waitForTimeout(120);
    }
    await nav('community');await inspect('community',true);
    const links=await loc('main a[href^="https://"]').evaluateAll(arr=>arr.map(x=>x.hostname));
    assert.ok(links.some(link=>link.includes('discord')));
    for(const name of ['privacy','security','terms','disclosures']) {
      await nav(name);await inspect(name);
    }
    for(const name of ['dashboard','coach','journal','import','rules','ask-cova']){
      await nav(name);
      await loc('.workspace-gate').waitFor();
      assert.equal(await loc('.cm-workspace,.astra-dashboard,.workspace-sync-panel').count(),0);
    }
    await inspect('gate');
    await loc('.workspace-gate .btn.white').click();await auth('gate-login');
  }catch(error){
    console.log('failure at',width,new URL(p.url()).hash,(await p.locator('body').innerText()).slice(0,285));
    await p.screenshot({path:path.join(root,'failure-'+width+'.png')}).catch(()=>{});
    throw error;
  }finally{await ctx.close()}
  console.log(width,'px passed');
}
try{
  for(const width of sizes)await visit(width);
  assert.deepEqual(failures,[]);
  console.log('Checked',result.length,'page states without live logins, checkout or Covee calls.');
}finally{
  await browser.close();
  await server.close();
}
