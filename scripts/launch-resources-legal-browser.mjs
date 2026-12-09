import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'vite';
import {chromium, webkit} from 'playwright';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';
const output=process.env.COVA_QA_DIR, phase=process.env.COVA_QA_PHASE||'after';
const failures=[];
const server=await createServer({logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false}});let browser;
try{
 await server.listen(); const base=server.resolvedUrls.local[0];
 const useWebKit=process.env.COVA_QA_ENGINE==='webkit';
 browser=useWebKit?await webkit.launch():await chromium.launch(workspaceBrowserOptions);
 for(const width of [1280,820,390]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(base).origin?r.continue():r.abort());
  await page.goto(base+'#resources');
  const group=page.locator('.resources-oa-utility');await group.waitFor();await group.scrollIntoViewIfNeeded();
  await page.evaluate(()=>document.fonts.ready);
  if(output){await mkdir(output,{recursive:true});await group.screenshot({path:path.join(output,`resources-${phase}-${width}.png`)});}
  const borders=await group.evaluate(e=>{const s=getComputedStyle(e);return [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth,s.borderTopLeftRadius,s.overflow]});
  if(JSON.stringify(borders)!==JSON.stringify(['1px','0px','0px','0px','0px','visible'])) failures.push(`${width}: utility section must have one flat top divider and unclipped links; actual ${borders}`);
  assert.deepEqual(await group.locator(':scope > div > span').allTextContents(),['Account connections','Need help?','Ask other traders']);
  assert.equal(await group.getByRole('link').getAttribute('href'),'mailto:support@covadesk.com');
  const footer=page.getByRole('navigation',{name:'Legal and support'});const risk=footer.locator('[href="#disclosures"]');
  if(await risk.innerText()!=='Risk Disclosure')failures.push(`${width}: ordinary footer shows ${await risk.innerText()}`);
  if(await footer.getByRole('link',{name:'Terms',exact:true}).getAttribute('href')!=='#terms')failures.push(`${width}: Terms label and public route`);
  await risk.click();await page.locator('.cova-disclosures-page h1').waitFor();
  const legal=page.getByRole('navigation',{name:'Risk, legal and support'});
  if(await page.locator('.cova-disclosures-page h1').innerText()!=='Risk Disclosure'||await legal.locator('[href="#disclosures"]').innerText()!=='Risk Disclosure')failures.push(`${width}: dedicated disclosure heading or footer casing`);
  await legal.getByRole('link',{name:'Terms',exact:true}).click();await page.getByRole('heading',{name:'Terms of Service',exact:true}).first().waitFor();
  await page.close();
 }
 assert.deepEqual(failures,[]);console.log('PASS: three help sections, border geometry and linked legal labels/routes at 1280, 820, 390');
}finally{await browser?.close();await server.close();}
