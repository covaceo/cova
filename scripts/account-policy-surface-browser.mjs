// Browser-level proof of the policy UI only; no server, account, credentials or provider calls.
// Run at repo root: node scripts/account-policy-surface-browser.mjs (optional POLICY_EVIDENCE, CHROME_PATH).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';

const evidence = process.env.POLICY_EVIDENCE;
if (evidence) await mkdir(evidence, { recursive: true });
const main = await readFile('src/main.tsx', 'utf8');
const styles = [...main.matchAll(/^import ["']([^"']+)["'];/gm)].map(m => m[1]).filter(s => s.startsWith('@fontsource') || s.endsWith('.css'));
const sheet = './styles/accountPolicySurface.css';
// The integration owns the import; allow standalone checks of this surface before integration.
if (existsSync('src/styles/accountPolicySurface.css') && !styles.includes(sheet)) styles.push(sheet);
const entry = resolve('src/__policy_gate_fixture.tsx').replaceAll('\\', '/');
const source = `import React, { useState } from 'react'; import { createRoot } from 'react-dom/client';
import {AuthSheet} from './components/AuthPanels';
${styles.map(s => 'import '+JSON.stringify(s)+';').join('\n')}
window.calls=[];
const forbidden=()=>{throw Error('Unexpected auth action');};
function Fixture() { const [mode,setMode]=useState(null); return <main><button onClick={()=>setMode('login')}>Open policy review</button>
<AuthSheet authIntentKey='unused' mode={mode} setMode={setMode} passwordRecovery={false} pendingPolicyConfirmation={true}
close={()=>{window.calls.push('close');setMode(null);}} onAuthenticated={forbidden} onAuthAttemptAborted={forbidden}
onAuthSessionIsCurrent={forbidden} onAuthAttemptStarted={forbidden} onDevPreview={forbidden}
onSignOutRestricted={async()=>{window.calls.push('signout');setMode(null);}}
onPasswordRecovered={forbidden} onUpdatePassword={forbidden} onPolicyAccepted={()=>{window.calls.push('accept');return new Promise(r=>window.finishSave=r);}}
onInspectProviders={async()=>{window.calls.push('inspect');throw Error('Fixture inspection notice.');}}
onDisconnectProviders={async()=>{window.calls.push('disconnect');}} onDeleteRestrictedAccount={async()=>{window.calls.push('delete');}}/></main> }
createRoot(document.getElementById('root')).render(<Fixture/>);`;
const bundle = await build({ configFile:false, envDir:false, envPrefix:'POLICY_FIXTURE_UNUSED_', publicDir:false, logLevel:'error',
  plugins:[{name:'in-memory-policy-test',resolveId(id){ if(id===entry)return entry; },load(id){ if(id===entry)return source; }}],
  build:{write:false,cssMinify:false,rollupOptions:{input:entry}} });
const files = new Map(bundle.output.map(f => [f.fileName,f]));
const css = bundle.output.filter(f=>f.fileName.endsWith('.css')).map(f=>`<link rel="stylesheet" href="/${f.fileName}">`).join('');
const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,">${css}</head><body><div id="root"></div><script type="module" src="/${bundle.output.find(f=>f.isEntry).fileName}"></script></body></html>`;
const origin = 'https://policy.test';
const mark = await readFile('public/cova-logo-minimal-white.svg');
const chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({ executablePath:process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined), args:['--disable-background-networking'] });
const errors = [];
try {
  for (const [width,height] of [[1440,900],[768,900],[390,844],[320,520]]) {
    const context = await browser.newContext({ viewport:{width,height}, isMobile:width<500, hasTouch:width<500, reducedMotion:'reduce', serviceWorkers:'block' });
    await context.route('**/*', async route=>{
      const u=new URL(route.request().url());
      const f=files.get(u.pathname.slice(1));
      if(u.origin!==origin || (!f && !['/','/cova-logo-minimal-white.svg'].includes(u.pathname))) {errors.push('Unexpected request: '+u.pathname);return route.abort();}
      if(u.pathname==='/') return route.fulfill({contentType:'text/html',body:html});
      if(u.pathname==='/cova-logo-minimal-white.svg') return route.fulfill({contentType:'image/svg+xml',body:mark});
      return route.fulfill({contentType:f.type==='chunk'?'text/javascript':f.fileName.endsWith('.css')?'text/css':'font/woff2',body:f.type==='chunk'?f.code:Buffer.from(f.source)});
    });
    const page=await context.newPage(); page.on('pageerror',e=>errors.push(e.message)); page.setDefaultTimeout(5000);
    await page.goto(origin); const opener=page.getByRole('button',{name:'Open policy review'});
    await opener.click(); const dialog=page.getByRole('dialog',{name:'Accept Cova terms'}); await dialog.waitFor();
    const check=dialog.getByRole('checkbox'); const submit=dialog.getByRole('button',{name:'Accept and continue'});
    const signout=dialog.getByRole('button',{name:'Sign out'}); const summary=dialog.locator('summary').filter({hasText:/^Account options$/});
    assert.equal(await check.isChecked(),false); assert.equal(await submit.isDisabled(),true);
    assert.equal(await summary.count(),1,'Account tools must be grouped under the Account options disclosure');
    const inspect=dialog.getByRole('button',{name:'Check saved providers'});
    assert.equal(await inspect.isVisible(),false); assert.equal(await signout.isEnabled(),true);
    const stylesOf = loc => loc.evaluate(el=>({fill:getComputedStyle(el).backgroundColor,ink:getComputedStyle(el).color,rect:el.getBoundingClientRect().toJSON()}));
    const capture = async name => { if(evidence) await page.screenshot({path:join(evidence,`${width}-${name}.png`)}); };
    const measure = () => dialog.evaluate(el=>({extra:el.scrollWidth-el.clientWidth,documentExtra:document.documentElement.scrollWidth-window.innerWidth}));
    await page.evaluate(()=>document.fonts.ready);
    assert.equal((await stylesOf(dialog)).fill,'rgb(12, 18, 27)','Policy sheet uses the Risk Desk panel');
    if (width===320) assert.ok((await stylesOf(dialog)).rect.bottom<=height-8,'Closed policy review fits the short phone before scrolling');
    assert.notEqual((await stylesOf(submit)).fill,'rgb(40, 100, 218)','No cobalt submit until agreement');
    await check.evaluate(el=>el.blur());
    assert.equal(await check.evaluate(el=>getComputedStyle(el).borderTopColor),'rgb(137, 155, 177)','Unchecked checkbox stays distinguishable from the navy row');
    const opts=await stylesOf(summary), out=await stylesOf(signout);
    assert.ok(Math.abs(opts.rect.y-out.rect.y)<2 && opts.rect.right<=out.rect.left,'Account options and Sign out share one non-overlapping footer row');
    assert.deepEqual(await measure(),{extra:0,documentExtra:0});
    await capture('unchecked');
    for(const [name,path] of [['Terms of Service','/?read-policy=terms'],['Privacy Policy','/?read-policy=privacy']]) {
      const link=dialog.getByRole('link',{name,exact:true}); assert.equal(await link.getAttribute('href'),path);
      assert.ok((await stylesOf(link)).rect.height>=44,'Document row is an independent touch target');
      assert.equal(await link.getAttribute('target'),'_blank'); assert.match(await link.getAttribute('rel'),/noopener/);
      const popup=context.waitForEvent('page'); await link.click(); const doc=await popup;
      await doc.waitForURL(origin+path); assert.equal(await doc.evaluate(()=>window.opener===null),true); await doc.close();
      assert.equal(await check.isChecked(),false,'Reading the documents must not imply agreement');
    }
    await summary.focus(); await page.keyboard.press('Enter'); await inspect.waitFor();
    assert.deepEqual(await measure(),{extra:0,documentExtra:0}); await capture('options'); await inspect.click();
    await dialog.getByRole('status').filter({hasText:'Fixture inspection notice.'}).waitFor();
    await dialog.getByRole('button',{name:'Disconnect saved providers'}).click(); await dialog.getByRole('button',{name:'Delete account'}).click();
    assert.deepEqual(await page.evaluate(()=>window.calls),['inspect','disconnect','delete']); assert.equal(await check.isChecked(),false);
    await signout.click(); await dialog.waitFor({state:'hidden'}); await opener.click(); await dialog.waitFor();
    assert.equal(await inspect.isVisible(),false); assert.equal(await check.isChecked(),false);
    await check.focus(); await page.keyboard.press('Space'); assert.equal(await submit.isEnabled(),true);
    assert.equal((await stylesOf(submit)).fill,'rgb(40, 100, 218)','Explicit agreement enables the cobalt primary');
    await capture('checked');
    await submit.click(); const saving=dialog.getByRole('button',{name:'Saving...'}); assert.equal(await saving.isDisabled(),true);
    await page.evaluate(()=>window.finishSave()); await submit.waitFor();
    assert.deepEqual(await page.evaluate(()=>window.calls),['inspect','disconnect','delete','signout','accept']);
    await page.keyboard.press('Escape'); await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await page.evaluate(()=>window.calls),['inspect','disconnect','delete','signout','accept','close']);
    assert.deepEqual(errors,[]); await context.close(); console.log(`PASS ${width}x${height}: legal links, unchecked gate, Account options, notices, callbacks, sign out, submit and Escape.`);
  }
} finally { await browser.close(); }
