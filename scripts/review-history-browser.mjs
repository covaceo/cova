// Mount the actual hash router, App capture listener and review editor offline.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {build} from 'vite';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';
const app=readFileSync('src/App.tsx','utf8');
const start=app.indexOf('    const navigate = '),end=app.indexOf('  }, []);',start);
assert(start>0 && end>start && app.slice(start,end).includes('setReadOnly(next)'));
const entry=resolve('src/review-history-probe.tsx').replaceAll('\\','/');
const fixture=`
import React,{useLayoutEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {useHashSection} from './lib/appRoutes';
import {TradeJournalReview} from './components/TradeJournalReview';
import {MiniJournal} from './components/MiniJournal';
import {SessionEntry} from './components/SessionEntry';
const day='2026-01-07';
const daily={draftKey:JSON.stringify(['history-fixture','local']),read:()=>'',save:()=>true};
const trade={market:'MNQ',id:'a',side:'Long',entry:100,exit:101,date:'2026-01-07'};
const access={mode:'local',key:'a',current:()=>true,
 setups:{list:async()=>[]},assignSetup:async()=>{},
 read:async()=>({revision:0,review:{saw:'',did:'',change:'',images:[]}}),
 save:(_,review)=>new Promise(done=>{window.finish=()=>done({review,revision:1})})};
function Workspace(){
 const [route,go]=useHashSection();
 return <><output>{route}</output><button onClick={()=>go('journal')}>Journal</button>
 <button onClick={()=>go('rules')}>Rules</button>
 <button onClick={()=>go('dashboard')}>Risk Desk</button>
 {route==='dashboard'&&<MiniJournal initialDate={day} actions={daily} seamless/>}
 {route==='journal'&&<SessionEntry day={day} actions={daily} choices={[]} onSaved={()=>{}}/>}
 {route==='journal'&&<TradeJournalReview groups={[{rows:[trade]}]} reviewFor={()=>access} initialTrade="a"/>}</>;
}
function Shell(){
 const [readOnly,setReadOnly]=useState(false);
 const initialGoogleReturn=null, cancelGoogleSignIn=()=>{},googleProof={current:null};
 useLayoutEffect(()=>{${app.slice(start,end)}},[]);
 return readOnly?<output>stop-history</output>:<Workspace/>;
}
createRoot(document.querySelector('main')).render(<Shell/>);`;
const result=await build({configFile:false,envDir:false,publicDir:false,logLevel:'error',define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'review-history',resolveId:id=>id.endsWith('review-history-probe.tsx')?entry:null,load:id=>id===entry?fixture:null}],
 build:{write:false,lib:{entry,name:'historyProbe',formats:['iife']}}});
const js=(Array.isArray(result)?result[0]:result).output.find(f=>f.isEntry).code;
const browser=await chromium.launch(workspaceBrowserOptions);
try {
 for(const scenario of ['repeat','fallback-repeat','fallback-desk-forward','journal-back','desk-back','fallback-journal-forward','journal-backed','desk-backed','both-editors','fallback-forward','back','forward','stop-history','saving','fallback','setup']){
  const fallback=scenario.startsWith('fallback'),forward=scenario==='forward'||scenario==='fallback-forward';
  const page=await browser.newPage({viewport:{width:scenario==='forward'?390:1440,height:900}});
  const origin='https://review.invalid/',errors=[],prompts=[];let allow=false;
  page.on('pageerror',err=>errors.push(err.message));page.setDefaultTimeout(5000);
  page.on('dialog',async d=>{prompts.push(d.message());if(allow || (scenario==='both-editors' && prompts.length===2))await d.accept();else await d.dismiss()});
  await page.route('**/*',route=>route.request().url()===origin?route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'}):(errors.push('external request'),route.abort()));
  await page.goto(origin+'#dashboard');
  if(fallback)await page.evaluate(()=>{
    Object.defineProperty(window,'navigation',{value:undefined});
    history.replaceState({fixture:{page:'dashboard'}},'');
  });
  const at=section=>page.waitForFunction(s=>location.hash==='#'+s && document.querySelector('output')?.textContent===s,section);
  // Inspect native entry identities from outside the page, even without window.navigation.
  const client=await page.context().newCDPSession(page);
  const stack=async()=>{
    const {currentIndex,entries}=await client.send('Page.getNavigationHistory');
    return {currentIndex,entries:entries.map(({id,url})=>({id,url}))};
  };
  await page.evaluate(()=>window.addEventListener('popstate',()=>{window.moved=true},true));
  await page.addScriptTag({content:js});
  await at('dashboard');
  await page.getByRole('button',{name:'Journal',exact:true}).click();
  await at('journal');
  const failBackup=()=>page.evaluate(()=>{
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith('cova-journal-draft-v1:'))throw new DOMException('Draft rejected','QuotaExceededError');
      return set.call(this,key,value);
    };
  });
  if(scenario==='both-editors'){
    await failBackup();await page.getByLabel('Your entry',{exact:true}).fill('Daily words');
    await page.getByText(/not backed up/i).first().waitFor();
  }
  if(scenario.includes('desk-')||scenario.includes('journal-')){
    const desk=scenario.includes('desk-'),ahead=scenario.endsWith('-forward'),backed=scenario.endsWith('-backed');
    const section=desk?'dashboard':'journal',other=desk?'journal':'dashboard';
    if(desk){await page.getByRole('button',{name:'Risk Desk'}).click();await at(section)}
    if(ahead){
      await page.getByRole('button',{name:'Rules'}).click();await at('rules');
      await page.evaluate(()=>history.back());await at(section);
    }
    const before=await stack(), field=page.getByLabel(desk?'Journal note':'Your entry',{exact:true});
    if(!backed)await failBackup();
    await field.fill('Keep these words');
    await page.getByText(backed?/draft kept/i:/not backed up/i).first().waitFor();
    const move=async()=>{
      await page.evaluate(next=>{window.moved=false;history.go(next?1:-1)},ahead);
      await page.waitForFunction(()=>window.moved);
    };
    await move();
    if(!backed){
      assert.equal(prompts.length,1,scenario+': unprotected daily draft');
      await at(section);assert.deepEqual(await stack(),before,scenario);
      assert.equal(await field.inputValue(),'Keep these words');
      allow=true;await move();
    }
    await at(ahead?'rules':other);
    assert.equal(prompts.length,backed?0:2,scenario);
    if(backed)assert.equal(await page.getByLabel(desk?'Your entry':'Journal note',{exact:true}).inputValue(),'Keep these words');
    if(ahead){await page.evaluate(()=>history.back());await at(section);assert.deepEqual(await stack(),before)}
    assert.deepEqual(errors,[]);await page.close();console.log('PASS',scenario,'daily draft navigation');continue;
  }
  if(forward){
    if(fallback){
      await page.getByRole('button',{name:'Rules',exact:true}).click();
      await at('rules');
    }else{
      // An unmarked destination still needs the browser's own index when available.
      await page.evaluate(()=>history.pushState(null,'','#rules'));
    }
    await page.evaluate(()=>history.back());
    await at('journal');
  }
  const repeated=scenario.endsWith('repeat');
  if(repeated){
    const first=await stack();
    await page.getByRole('button',{name:'Rules',exact:true}).click();await at('rules');
    await page.getByRole('button',{name:'Journal',exact:true}).click();await at('journal');
    const last=await stack();
    assert.equal(last.currentIndex,first.currentIndex+2);
    // Same hash, different entry: React need not remount the Journal route.
    await page.evaluate(()=>{window.moved=false;history.go(-2)});
    await page.waitForFunction(()=>window.moved);await at('journal');
    assert.deepEqual(await stack(),{...last,currentIndex:first.currentIndex});
  }
  const before=await stack();
  await page.locator('.tj-launch').click();
  const image=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=64;return c.toDataURL().split(',')[1]});
  await page.locator('input[type=file]').setInputFiles({name:'chart.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
  const thumb=page.locator('.tj-thumb img');await thumb.waitFor();const bytes=await thumb.getAttribute('src');
  assert.match(bytes,/^data:image\/jpeg;base64,.+/);
  const field=page.getByLabel('What I saw');await field.fill('Opening pullback');
  const saving=scenario==='saving';
  const setup=scenario==='setup';
  if(setup){await page.locator('.tj-setup-add').click();await page.getByLabel('Setup name').fill('Retest')}
  if(saving){await page.getByRole('button',{name:'Save review',exact:true}).click();await page.waitForFunction(()=>!!window.finish)}
  const move=()=>page.evaluate(type=>{
    window.moved=false;
    if(type==='stop-history')location.hash='#stop-history';else if(type==='forward')history.forward();else history.back();
  },forward?'forward':scenario);
  await move();
  await page.waitForFunction(()=>window.moved);
  if(scenario==='both-editors'){
    const dailyPrompt='Leave without keeping this draft?';
    assert.deepEqual(prompts,[dailyPrompt]);await at('journal');assert.deepEqual(await stack(),before);
    // Accept leaving the day but cancel leaving the trade. Both editors must survive.
    await move();await page.waitForFunction(()=>window.moved);await at('journal');
    assert.deepEqual(prompts,[dailyPrompt,dailyPrompt,'Discard unsaved changes to this trade review?']);
    assert.equal(await page.locator('.jw-entry textarea').inputValue(),'Daily words');
  }
  else if(saving)await page.getByText('Saving review…').waitFor();
  else assert.deepEqual(prompts,[setup?'Discard this new setup?':'Discard unsaved changes to this trade review?'],scenario);
  await page.waitForFunction(()=>location.hash==='#journal');
  assert.equal(await field.inputValue(),'Opening pullback');assert.equal(await thumb.getAttribute('src'),bytes);
  assert.equal(await page.locator('output').textContent(),'journal');
  if(scenario!=='stop-history')assert.deepEqual(await stack(),before,`${scenario}: cancel must restore the original history entry and stack`);
  if(setup)assert.equal(await page.getByLabel('Setup name').inputValue(),'Retest');
  if(saving){await page.evaluate(()=>window.finish());await page.getByText('Saved on this device').first().waitFor()}
  allow=true;await move();
  await at(forward?'rules':scenario==='stop-history'?'stop-history':'dashboard');
  if(repeated)assert.deepEqual(await stack(),{...before,currentIndex:before.currentIndex-1},`${scenario}: retry Back must reach the original Dashboard`);
  assert.equal(await page.locator('dialog[open]').count(),0);
  if(forward){
    await page.evaluate(()=>history.back());await at('journal');
    assert.deepEqual(await stack(),before,`${scenario}: Back must reach the same Journal entry`);
    await page.evaluate(()=>history.back());await at('dashboard');
  }
  if(fallback)assert.deepEqual(await page.evaluate(()=>history.state?.fixture),{page:'dashboard'});
  assert.equal(prompts.length,scenario==='both-editors'?5:saving?0:setup?3:2);assert.deepEqual(errors,[]);
  await page.close();console.log('PASS',scenario,'debrief and chart retained on cancel, navigation completed after release');
 }
}finally{await browser.close()}
