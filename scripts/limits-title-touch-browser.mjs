// Full #rules route, real edit/sync lifecycle, isolated auth and workspace transport.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { build, preview } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium, webkit } from 'playwright';
import load from './helpers/load-ts.cjs';
import { workspaceBrowserOptions, workspaceEvidence } from './workspace-browser-support.mjs';

const { defaultRules } = load('src/lib/risk.ts');
const base = workspaceEvidence('limits-title');
await mkdir(base, { recursive: true });
const out = await mkdtemp(path.join(base, 'run-'));
const site = path.join(out, 'site');
const results = [], errors = [];
const engines = { chromium, webkit };
const targets = process.env.LIMITS_TEST_ENGINES?.split(',') ?? ['chromium'];
const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const stamp = '2026-10-30T16:00:00.000Z';
const ruleRow = '[data-rule-id="daily-loss"]';
const save = () => writeFile(path.join(out, 'results.json'), JSON.stringify({results, errors}, null, 2));
let server, browser;
try {
  const config = {configFile: false, envDir: false, logLevel: 'error', build: {outDir: site}};
  await build({...config, plugins: [react(), {name:'limits-test-boundaries', enforce:'pre', transform(code,id) {
    if (id.endsWith('/src/lib/supabaseClient.ts')) {
      const marker = 'export function getSupabaseClient() {';
      assert(code.includes(marker));
      return code.replace(marker, `${marker} return {auth:{getSession:async()=>({data:{session:window.__limitsSession}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}} as any;`);
    }
    if (id.endsWith('/src/lib/profileRepository.ts')) return `export const createProfileRepository=()=>({load:async(user_id)=>({user_id,username:'limits_fixture',avatar_data:null}),save:async()=>{throw Error('unexpected write')}});`;
  }}], define: {'import.meta.env.VITE_WORKSPACE_SYNC_ENABLED':'"true"'}});
  server = await preview({...config, preview:{host:'127.0.0.1',port:0}});
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  for (const engine of targets) {
    browser = await engines[engine].launch({...(engine === 'chromium' ? workspaceBrowserOptions : {}),headless:true});
    for (const [name,width,height] of [['tablet',820,1180],['phone',390,844]]) {
      const context = await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'no-preference'});
      let record = {kind:'rules',recordId:'current',accountId:'all',schemaVersion:1,payload:{rules:structuredClone(defaultRules)},revision:1,createdAt:stamp,updatedAt:stamp,deletedAt:null};
      let releaseWrite, pending;
      const writes=[];
      await context.addInitScript(({owner,stamp})=>{
        if (location.origin==='null') return;
        const email='limits@example.invalid', session='limits-fixture';
        window.__limitsSession={access_token:'fixture.'+btoa(JSON.stringify({session_id:session}))+'.fixture',user:{id:owner,email,app_metadata:{plan:'pro'}}};
        localStorage.setItem('cova-auth-session-v1', JSON.stringify({source:'supabase',userId:owner,providerSessionId:session,email,plan:'pro',signedInAt:stamp}));
      },{owner,stamp});
      await context.route('**/*', async route=>{
        const req=route.request(), url=new URL(req.url());
        if (url.origin!==origin) { errors.push(`external request ${url.origin}`); return route.abort(); }
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname==='/api/workspace' && req.method()==='GET' && url.searchParams.get('owner')===owner)
          return route.fulfill({json:{owner, consent:true, revision:record.revision, pendingWrite:null, next:null, chunk:Buffer.from(JSON.stringify(record)+'\n').toString('base64')}});
        if (url.pathname==='/api/workspace' && req.method()==='POST') {
          const body=req.postDataJSON(); writes.push(body);
          if (!pending || body.owner!==owner || body.action!=='apply' || body.records.length!==1 || body.records[0].kind!=='rules') {
            errors.push('unexpected workspace write');return route.fulfill({status:409,json:{error:'unexpected write'}});
          }
          await pending;
          record={...record,revision:record.revision+1,payload:body.records[0].payload};
          return route.fulfill({json:{owner,operationId:body.operationId,records:[record]}});
        }
        if (url.pathname==='/api/auth/consent') return route.fulfill({json:{accepted:true}});
        return route.fulfill({json:{available:false,connected:false,accounts:[],status:'disconnected'}});
      });
      const page=await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror',e=>errors.push(e.message));
      const saved=page.locator('[data-storage-phase="saved"]');
      const row=page.locator(ruleRow), toggle=row.locator('[role=switch]');
      const checkState=async enabled=>{
        assert.equal(await toggle.getAttribute('aria-checked'),String(enabled));
        assert.equal(await row.getAttribute('data-rule-state'),enabled?'enabled':'off');
        assert.equal(await row.locator('.limits-rule-status').innerText(),enabled?'Enabled':'Off');
        assert.equal(await page.evaluate(owner=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+encodeURIComponent(owner))).rules.find(r=>r.id==='daily-loss').enabled,owner),enabled);
      };
      try {
        await page.goto(origin+'/#rules'); await saved.waitFor(); await toggle.waitFor(); await checkState(true);
        for (const enabled of [false,true]) {
          await page.evaluate(()=>document.fonts.ready);
          await page.locator('[data-toast-kind="sign-in"]').waitFor({state:'hidden'});
          await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
          await page.waitForFunction(()=>{
            const rect=document.querySelector('.limits-preview h1').getBoundingClientRect();
            const transform=getComputedStyle(document.querySelector('.workspace-content')).transform;
            return (!window.scrollY && rect.y>=0 && (transform==='none'||new DOMMatrix(transform).m42===0));
          });
          const point=await toggle.evaluate(el=>{
            const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
            if (!el.contains(document.elementFromPoint(x,y))) throw Error('Switch is not a visible touch target');
            return {x,y};
          });
          await page.evaluate(()=>{
            const heading=document.querySelector('.limits-preview h1'), shell=heading.closest('.workspace-content');
            const initial=heading.getBoundingClientRect(), problems=new Set(), phases=new Set(), touches=[], geometry={};
            let frames=0, frame;
            const sample=()=>{
              frames++;
              const phase=document.querySelector('[data-storage-phase]')?.dataset.storagePhase;
              if(!phases.has(phase)) geometry[phase]=Object.fromEntries(['.workspace-top-header','.header-layout-row','.workspace-page-title','.workspace-mobile-menu-host','.operator-mobile-menu-toggle'].map(sel=>{const e=document.querySelector(sel);const {x,y,width,height}=e.getBoundingClientRect();const s=getComputedStyle(e);return [sel,{x,y,width,height,margin:s.margin,padding:s.padding}]}));
              phases.add(phase);
              const h=document.querySelector('.limits-preview h1'), r=h?.getBoundingClientRect();
              if(h!==heading||!shell.isConnected) problems.add('remount');
              if(h?.textContent!=='Limits'||!r?.height||!h.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})) problems.add('hidden or changed title');
              if(r && ['x','y','width','height'].some(k=>Math.abs(r[k]-initial[k])>1)) problems.add(`${phase}: ${initial.x},${initial.y} → ${r.x},${r.y}`);
              frame=requestAnimationFrame(sample);
            };
            const touch=e=>touches.push([e.pointerType,e.isTrusted]);
            document.addEventListener('pointerdown',touch,true);sample();
            window.finishLimitsTrace=()=>{cancelAnimationFrame(frame);document.removeEventListener('pointerdown',touch,true);return {frames,geometry,phases:[...phases],problems:[...problems],touches}};
          });
          pending=new Promise(resolve=>{releaseWrite=resolve});
          const posted=page.waitForRequest(r=>r.url()===origin+'/api/workspace'&&r.method()==='POST');
          await page.touchscreen.tap(point.x,point.y); const body=(await posted).postDataJSON();
          const rules=defaultRules.map(r=>r.id==='daily-loss'?{...r,enabled}:r);
          assert.deepEqual(body.records[0].payload.rules,rules);
          await page.locator('[data-storage-phase="saving"]').waitFor(); await checkState(enabled);
          assert(await toggle.evaluate(e=>!!e.closest('[inert]')),'Editors must stay locked during save');
          const menu=page.getByRole('button',{name:'Toggle menu',exact:true});
          assert(await menu.evaluate(e=>!e.closest('[inert]')&&document.elementFromPoint(e.getBoundingClientRect().x+e.clientWidth/2,e.getBoundingClientRect().y+e.clientHeight/2)?.closest('button')===e),'Fallback navigation must remain usable');
          await page.screenshot({path:path.join(out,`${engine}-${name}-${enabled?'on':'off'}-saving.png`)});
          releaseWrite(); await saved.waitFor(); pending=null;
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          const trace=await page.evaluate(()=>window.finishLimitsTrace());
          assert.deepEqual(trace.touches,[['touch',true]]);assert(trace.phases.includes('saving')&&trace.phases.includes('saved'));
          assert.deepEqual(record.payload.rules,rules); await checkState(enabled);
          await page.reload();await saved.waitFor();await checkState(enabled);
          results.push({engine,version:browser.version(),name,width,height,enabled,trace,persistedAfterReload:true});await save();
        }
        assert.equal(writes.length,2,'Exactly one rules save per tap');
      } finally { releaseWrite?.(); await context.close(); }
    }
    await browser.close();browser=null;
  }
  assert.deepEqual(errors,[]);assert.deepEqual(results.flatMap(r=>r.trace.problems.map(reason=>`${r.engine} ${r.name}: ${reason}`)),[], 'Limits title must stay fixed throughout the rule save');
  console.log(`PASS: ${results.length} touch/save/reload cases. ${out}`);
} catch(error) {console.error(out);throw error;}
finally {await save();await browser?.close();if(server) await new Promise(resolve=>server.httpServer.close(resolve));await rm(site,{recursive:true,force:true});}
