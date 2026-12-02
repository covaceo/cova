// The mounted component and production query client; no live auth, data or generation.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
const root=fileURLToPath(new URL('../',import.meta.url)).replaceAll('\\','/');
const out=resolve(process.env.ASK_COVA_EVIDENCE_ROOT || root+'../ask-orb-evidence','component');
mkdirSync(out,{recursive:true});
const id=root+'__ask_orb_fixture__.tsx';
const styles=[...readFileSync(root+'src/main.tsx','utf8').matchAll(/^import ["']([^"']+\.css)["'];/gm)].map(m=>`import '${m[1].startsWith('.')?root+'src/'+m[1]:m[1]}';`).join('\n');
const entry=`${styles}
import React from 'react';import {createRoot} from 'react-dom/client';import {AskCova} from '${root}src/components/AskCova';import {installSyntheticQueryTransport} from '${root}scripts/helpers/ask-cova-query-fixture.mjs';
const rows=[100,-30,20].map((pnl,i)=>({id:'manual-'+i,date:'2026-10-2'+(i+1),market:'NQ',side:'Long',contracts:1,entry:100,exit:101,pnl,risk:50,riskStatus:'provided',setup:'',notes:'',manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}}));
installSyntheticQueryTransport(()=>rows);const host=createRoot(document.querySelector('#root'));window.show=(ready=true)=>host.render(<AskCova ready={ready} ownerId='11111111-1111-4111-8111-111111111111' account='local' accountLabel='Paper account' range='all' trades={rows} captureAuthority={window.captureAuthority} request={window.request} ownerCurrent={()=>window.current}/>);window.hide=()=>host.render(null);window.show();`;
const built=await build({root,envDir:false,configFile:false,define:{'process.env.NODE_ENV':'"production"'},logLevel:'error',plugins:[{name:'isolated-orb',resolveId:v=>v.endsWith('__ask_orb_fixture__.tsx')?id:null,load:v=>v===id?entry:null},react()],build:{write:false,copyPublicDir:false,lib:{entry:id,formats:['es'],fileName:'stage',cssFileName:'stage'}}});
const files=new Map((Array.isArray(built)?built.flatMap(r=>r.output):built.output).map(f=>['/'+f.fileName,f.type==='chunk'?f.code:f.source]));
const html='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/stage.css"><main id="root"></main><script type="module" src="/stage.js"></script>';
const browser=await chromium.launch({channel:'chrome',args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const report={checks:[],errors:[],unexpected:[]};
try {for(const [name,width,height,noGL] of [['desktop',1440,900,false],['phone',390,844,false],['fallback',390,844,true]]){
 const c=await browser.newContext({viewport:{width,height},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce',serviceWorkers:'block'});
 try {
 await c.route('**/*',r=>{const u=new URL(r.request().url());const body=u.origin==='https://orb.test'?(u.pathname==='/'?html:files.get(u.pathname)):undefined;if(body==null){report.unexpected.push(u.href);return r.abort();}return r.fulfill({body,contentType:u.pathname.endsWith('.css')?'text/css':u.pathname.endsWith('.js')?'text/javascript':'text/html'});});
 await c.addInitScript(disable=>{window.draws=0;window.deletes=0;document.addEventListener('webglcontextcreationerror',e=>window.glLog=e.statusMessage,true);const proto=WebGLRenderingContext.prototype,draw=proto.drawArrays,del=proto.deleteProgram;const compile=proto.compileShader;proto.compileShader=function(s){compile.call(this,s);if(!this.getShaderParameter(s,this.COMPILE_STATUS))window.glLog=this.getShaderInfoLog(s);};proto.drawArrays=function(...a){window.draws++;return draw.apply(this,a);};proto.deleteProgram=function(...a){window.deletes++;return del.apply(this,a);};if(disable){const get=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){return k.includes('webgl')?null:get.call(this,k,...a);};}},noGL);
 const p=await c.newPage();p.on('pageerror',e=>report.errors.push(e.message));p.setDefaultTimeout(5000);await p.goto('https://orb.test');await p.getByRole('textbox',{name:'Message Cova'}).waitFor();await p.evaluate(()=>document.fonts.ready);
 const state=async s=>assert.equal(await p.locator('[data-orb-state]').getAttribute('data-orb-state'),s);
 const capture=async s=>{await p.screenshot({path:`${out}/${name}-${s}.png`});if(name==='desktop' && s!=='before')await p.locator('[data-orb-state]').screenshot({path:`${out}/material-${s}.png`});};
 if(process.env.ASK_ORB_BEFORE)await capture('before');
 assert.equal(await p.locator('[data-orb-state]').count(),1,'show one real-state orb');await state('idle');
 if(!noGL)await p.waitForFunction(()=>window.draws>0).catch(async e=>{throw Error(`${e.message}; GL: ${await p.evaluate(()=>JSON.stringify({log:window.glLog,hidden:document.hidden,canvas:document.querySelector('canvas')?.getContext('webgl')?.getParameter(7938),box:document.querySelector('[data-orb-state]').getBoundingClientRect(),program:document.querySelector('canvas')?.getContext('webgl')?.getParameter(35725)}))}`);});else assert.equal(await p.evaluate(()=>window.draws),0);
 assert.equal(await p.evaluate(()=>window.calls.length),0);await capture('idle');
 const box=await p.getByRole('textbox',{name:'Message Cova'}).boundingBox();assert(box.y>=0&&box.y+box.height<=height,'composer in first viewport');
 if(!noGL){
  const stop=async()=>{await p.waitForTimeout(90);const a=await p.evaluate(()=>window.draws);await p.waitForTimeout(180);assert.equal(await p.evaluate(()=>window.draws),a);};
  await stop();await p.emulateMedia({reducedMotion:'no-preference'});const a=await p.evaluate(()=>window.draws);await p.waitForFunction(n=>window.draws>n+1,a);
  const orb=p.locator('[data-orb-state]');const first=await orb.screenshot();await p.waitForTimeout(450);assert(!first.equals(await orb.screenshot()),'visible fog actually changes pixels');
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});await stop();
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});const b=await p.evaluate(()=>window.draws);await p.waitForFunction(n=>window.draws>n,b);await p.emulateMedia({reducedMotion:'reduce'});
 }
 await p.evaluate(()=>window.mode='slow');const input=p.getByRole('textbox',{name:'Message Cova'});await input.fill('How did my results add up?');assert.equal(await p.evaluate(()=>window.calls.length),0);await input.press('Enter');await p.waitForFunction(()=>!!window.finish);await state('pending');assert.equal(await p.locator('.ask-cova-question').textContent(),'You: How did my results add up?');assert.equal(await p.evaluate(()=>window.calls[0].conversation.message),'How did my results add up?');await capture('pending');
 await p.evaluate(()=>window.finish());await p.locator('[data-cova-answer]').waitFor();await state('success');assert.equal(await p.evaluate(()=>window.calls.length),1);await capture('success');
 await p.getByRole('button',{name:'Tell me more',exact:true}).click();await p.locator('[data-cova-detail]').waitFor();assert.equal(await p.evaluate(()=>window.calls.length),1);
 await p.evaluate(()=>window.mode='error');await input.fill('Explain my drawdown');await input.press('Enter');await p.getByRole('button',{name:'Try again'}).waitFor();await state('error');await capture('error');assert.equal(await p.evaluate(()=>window.calls.length),2);
 await p.getByRole('button',{name:'Clear conversation'}).click();await state('idle');assert.equal(await p.evaluate(()=>window.calls.length),2);
 await input.fill('Question\u0001');await input.press('Enter');await p.getByText(/shorter message without special control characters/).waitFor();await state('needs-input');await capture('needs-input');assert.equal(await p.evaluate(()=>window.calls.length),2,'rejected local message never dispatches');
 if(!noGL){await p.evaluate(()=>{window.loss=document.querySelector('[data-orb-state] canvas').getContext('webgl').getExtension('WEBGL_lose_context');window.loss.loseContext();});await p.locator('[data-orb-renderer="fallback"]').waitFor();await p.waitForTimeout(150);await p.evaluate(()=>window.loss.restoreContext());await p.locator('[data-orb-renderer="webgl"]').waitFor();await p.evaluate(()=>window.hide());await p.waitForFunction(()=>window.deletes>0);}
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));report.checks.push(`${name}: five real states including locally invalid input, submitted message, local detail, guarded clear, no auto dispatch${noGL?', no-WebGL fallback':', reduced motion, visibility pause/resume, loss/restore and disposal'}`);
 }finally{await c.close();}
}assert.deepEqual(report.errors,[]);assert.deepEqual(report.unexpected,[]);console.log(report);}finally{await browser.close();writeFileSync(out+'/orb-report.json',JSON.stringify(report,null,2));}
