// Builds the real app against a disposable local database and a fake Supabase session.
import {CURRENT_TERMS_VERSION as termsVersion,CURRENT_PRIVACY_VERSION as privacyVersion} from '../api/_lib/legal-policy.js'
import {spawn} from 'node:child_process'
import {chromium} from 'playwright'
import path from 'node:path'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const key=process.env.QA_SAVE?'stored':'local'
const port=Number(process.env.QA_PORT||'4567')
const origin='http://127.0.0.1:'+port
const output=path.join(process.cwd(),'tmp/preview18-workspace')
const tmp=path.join(process.cwd(),'tmp/qa')
fs.mkdirSync(tmp,{recursive:true});fs.mkdirSync(output,{recursive:true})
const proc=spawn(process.execPath,['scripts/workspace-browser-fixture.mjs'],{env:{...process.env,VITE_COVA_BILLING_ENABLED:'true',COVA_WORKSPACE_FIXTURE_PORT:String(port),TEMP:tmp,TMP:tmp,TMPDIR:tmp},stdio:['ignore','pipe','pipe'],windowsHide:true})
let log='',browser
proc.stdout.on('data',x=>log+=x);proc.stderr.on('data',x=>log+=x);
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const errs=[]
const synthetic=[
  ["09:34","09:43","Long",1,92,"Opening range",21480,"Waited for the break."],
  ["09:51","09:58","Short",1,-60,"Pullback",21531,"The pullback failed."],
  ["10:04","10:18","Long",3,270,"Opening range",21566,"Sized up outside my plan."],
  ["10:31","10:44","Short",1,42,"Pullback",21619,"Back to one."],
  ["10:58","11:09","Long",2,-96,"Pullback",21594,"Stayed inside the limit."],
  ["11:15","11:27","Short",1,50,"Opening range",21568,"Finished for the day."],
].map(([start,end,side,contracts,pnl,setup,entry,notes],i)=>({id:'manual-fixture-'+i,date:'2026-12-22',market:'MNQ',side,contracts,pnl,entry,exit:entry+(side==='Long'?1:-1)*pnl/contracts/2,setup,notes,risk:0,riskStatus:'missing',manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}}))
import loadSource from './helpers/load-ts.cjs'
const rules=loadSource('src/lib/risk.ts').defaultRules.map(r=>r.metric==='maxContracts'?{...r,limit:2}:r)
async function open(width,state='pro',scale=.63,previousOwner){
  const owner=previousOwner||crypto.randomUUID()
  const plan=state==='free'?'free':'pro'
  let posts=0
  const c=await browser.newContext({viewport:{width,height:width>=1200?1000:851},reducedMotion:'reduce',isMobile:width<=760,hasTouch:width<=760,deviceScaleFactor:width>1024?scale:width>550?.8:1})
  await c.route('**/*',r=>{
    const url=r.request().url()
    if(!url.startsWith(origin+'/')){errs.push('External request to '+new URL(url).host);return r.abort()}
    if(url.startsWith(origin+'/api/workspace')){if(r.request().method()==='POST')posts++;return r.continue()}
    if(url.startsWith(origin+'/api/billing')&&r.request().method()==='GET')return r.fulfill({json:{ownerId:owner,plan,accessSource:plan==='pro'?'included':'free',mode:'live',status:plan==='pro'?'active':'none',paidUntil:null,cancelAtPeriodEnd:false,hasSubscription:false,canManage:false,canCheckout:plan==='free',amount:1000,currency:'usd',interval:'month'}})
    if(url.startsWith(origin+'/api/auth/consent'))return r.fulfill({json:{accepted:true,termsVersion,privacyVersion}})
    if(url.startsWith(origin+'/api/')&&!url.startsWith(origin+'/api/_lib/'))return r.fulfill({status:404,json:{error:'Isolated fixture'}})
    return r.continue()
  })
  const trades=previousOwner||state==='empty'?[]:state==='wins'?synthetic.filter(t=>t.pnl>0):state==='many'?Array.from({length:42},(_,i)=>({...synthetic[i%6],id:'manual-fixture-'+i,date:'2026-12-'+String(16+Math.floor(i/6)).padStart(2,'0')})):synthetic
  await c.addInitScript(({owner,trades,plan,rules})=>{
    if(window.top!==window||location.origin==='null')return;
    window.__owner=owner;window.__qaSession={user:{id:owner,email:'desk-qa@example.invalid',app_metadata:{plan}},access_token:'qa-'+owner};
    window.__qaInstalledLogin=true;
    localStorage.setItem('cova-supabase-auth-v1',JSON.stringify({...window.__qaSession, expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:crypto.randomUUID()}));
    localStorage.setItem('cova-auth-session-v1',JSON.stringify({source:'supabase',userId:owner,providerSessionId:'qa-session',email:'desk-qa@example.invalid',signedInAt:new Date().toISOString()}));
    if(trades.length&&!localStorage.getItem('cova-react-risk-os-v2:'+owner))localStorage.setItem('cova-react-risk-os-v2:'+owner,JSON.stringify({trades,rules,tradeAccount:'local'}));
  },{owner,trades,plan,rules})
  const p=await c.newPage()
  p.setDefaultTimeout(6400)
  p.on('pageerror',e=>{errs.push(e.message);console.log("PAGEERROR",e.message.slice(0,120))})
  p.on('console',e=>{if(e.type()==='error'&&!e.text().includes('Failed to load'))console.log('console',e.text().slice(0,183))})
  await p.goto(origin+'/#dashboard',{waitUntil:'domcontentloaded'})
  const snap=async(name,full=false)=>{
   await p.evaluate(()=>document.fonts.ready)
   const label=key+'-'+state+'-'+name+'-'+width
   const info=await p.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.body.scrollHeight,h1:document.querySelector('h1')?.innerText,phase:document.querySelector('[data-storage-phase]')?.dataset.storagePhase,overflow:[...document.querySelectorAll("h1,h2,button,a,input,article,canvas")].filter(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.width>1&&(r.left<-3||r.right>innerWidth+3)}).map(el=>el.className).slice(0,4)}))
   if(name!=='failed') {assert.equal(info.w,width,label+' page width');assert.deepEqual(info.overflow,[],label+' controls outside viewport')}
   await p.screenshot({path:output+'/'+label+'.png',animations:'disabled',fullPage:full})
   await fs.promises.writeFile(output+'/'+label+'.txt',await p.locator('body').innerText())
  }
  try{
   await p.locator('[data-storage-phase="review"],[data-storage-phase="saved"],.astra-dashboard,[data-storage-phase="error"]').first().waitFor({state:'attached',timeout:26000})
   if(!previousOwner&&await p.locator('[data-storage-phase="review"]').count()){
     await snap('review')
     await p.getByRole('button',{name:process.env.QA_SAVE?'Back up and copy browser changes':'Keep browser only',exact:true}).click()
   }
   await p.locator('.astra-dashboard,.workspace-empty-start').first().waitFor({state:'visible'})
   return {c,p,snap,owner,posts:()=>posts}
  }catch(e){await snap('failed');throw e}
}

async function views(width,state) {
  const {p,c,snap,owner,posts}=await open(width,state)
  const q=s=>p.locator(s)
  const button=(name)=>p.getByRole('button',{name,exact:true})
  const view=async (id,selector)=>{
    await p.evaluate(x=>{window.location.hash=x},id)
    await q(selector).first().waitFor()
    await p.waitForTimeout(215)
  }
  const desk=async ()=>view('dashboard','.astra-dashboard')
  const rulesPage=async ()=>view('rules','.le-page')
  const mark=async name=>{await p.waitForTimeout(120);await snap(name)}
  try{
    await mark('dashboard')
    // Sample P&L on the public pages must never fill a new or private account.
    assert.doesNotMatch(await q('body').innerText(),/\$285\b|\$29\b|\$30\b/)
    if(state==='csv'){
      await q('button.cova-profile-trigger:visible').first().click()
      await p.getByRole('menuitem',{name:'Settings'}).click()
      await q('.cova-settings-dialog[open]').waitFor()
      for(const name of ['profile','account','connections','billing']){
        const tab=q('#cova-settings-tab-'+name)
        assert.equal(await tab.count(),1)
        await tab.click()
        await mark('settings-'+name)
        if(name==='billing') {
          await q('.cova-billing-price').getByText('$10',{exact:true}).waitFor()
          assert.doesNotMatch(await q('.cova-billing').innerText(),/\$29\b|\$30\b/)
        }
      }
      await p.keyboard.press('Escape')
      await view('import','.ac-file')
      await q('.ac-file button').click()
      await q('.accounts-csv-dialog[open]').waitFor()
      await mark('csv')
      const valid='date,market,side,contracts,entry,exit,pnl,risk,setup,notes\n2026-12-22,ES,Long,1,4500,4502,100,50,Retest,Good entry'
      const file=q('input[aria-label="Choose CSV file"]')
      const review=async(content)=>{
        await file.setInputFiles({name:'afternoon-trades.csv',mimeType:'text/csv',buffer:Buffer.from(content)})
        await button('Review trades').click()
        await q('.file-review').waitFor()
      }
      await review(valid+'\n,ES,Long,1,4500,4502,NaN,50,Test,Invalid')
      await q('.fr-problems').waitFor()
      assert.match(await q('.file-review').innerText(),/1 trade ready/)
      await mark('csv-errors')
      await button('Back to file').click()
      await q('[aria-label="CSV import mode"]').selectOption('replace')
      const many=valid+Array.from({length:6},(_,i)=>'\n2026-12-22,MNQ,Short,1,21000,20999,2,1,Test,Position '+i).join('')
      await review(many)
      assert.ok(await button('Replace trade history').isDisabled())
      await button('Next trades').click()
      assert.equal(await q('.file-review aside h4').innerText(),'Trade 7')
      await button('Previous trades').click()
      await q('.fr-trade').nth(1).click()
      assert.equal(await q('.file-review aside h4').innerText(),'Trade 2')
      await mark('csv-replace')
      await q('.fr-replace input').check()
      assert.ok(await button('Replace trade history').isEnabled())
      await button('Back to file').click()
      await q('[aria-label="CSV import mode"]').selectOption('append')
      await review(valid)
      await mark('csv-one')
      await p.keyboard.press('Escape')
      await q('.accounts-csv-dialog').waitFor({state:'hidden'})
      await q('.ac-actions button').click()
      await q('.astra-dashboard').waitFor()
      assert.match(await q('.astra-stat-strip').innerText(),/\+\$298\.00/)
      await view('import','.ac-file')
      await q('.ac-file button').click()
      await review(valid)
      await button('Import 1 trade').click()
      await q('.astra-dashboard').waitFor()
      assert.match(await q('.astra-stat-strip').innerText(),/Unavailable/)
      assert.match(await q('#recent-trades').innerText(),/7 trades/)
      assert.match(await q('#recent-trades').innerText(),/ES/)
      const ledger = q('#recent-trades .ledger-scroll')
      assert.ok(await ledger.evaluate(e=>e.scrollWidth<=e.clientWidth+1))
      await mark('after-import')
    }else if(state==='empty'){
      await q('.fs-options .dashboard-empty-action').click()
      await q('.ac-file').waitFor()
      await mark('accounts')
      assert.equal(await q('.ac-highlight h4').innerText(),'Your first account')
      await button('Add manual account').click()
      await q('.manual-account-dialog[open]').waitFor()
      await p.keyboard.press('Escape')
      await desk();await q('.fs-options button:last-child').click()
      await q('dialog[open]').waitFor()
      await p.keyboard.press('Escape')
      await q('dialog[open]').waitFor({state:'hidden'})
      await q('.fs-paths button').last().click()
      await q('.jw-entry').waitFor();await mark('empty-journal')
      await view('coach','.ip-empty');await mark('empty-insights')
      await rulesPage();await mark('empty-rules')
    }else if(state==='wins'||state==='many'){
      if(state==='wins'){
        assert.match(await q('.astra-stat-strip').innerText(),/No losing trades/i)
        assert.doesNotMatch(await q('.astra-stat-strip').innerText(),/∞|Infinity|NaN/)
      }
      await view('journal','.jw-entry');await mark('journal')
      await view('coach','.ip-questions');await mark('insights')
      await rulesPage();await mark('limits')
    }else{
      const chart=q('#equity-curve .astra-chart-svg'),trade=q('.curve-trade')
      assert.match(await q('.astra-stat-strip').innerText(),/\+\$298\.00/)
      assert.match(await trade.innerText(),/\+\$270\.00/)
      await chart.focus()
      await chart.press('End')
      assert.match(await trade.innerText(),/\+\$50\.00/)
      await trade.click()
      await q('.astra-trade-dialog[open]').waitFor()
      assert.equal(await q('#astra-trade-note').inputValue(),'Finished for the day.')
      await p.keyboard.press('Escape')
      await q('.astra-trade-dialog[open]').waitFor({state:'hidden'})
      await view('journal','.jw-entry')
      await mark('journal')
      const day=q('input[aria-label="Session date"]')
      assert.equal(await day.inputValue(),'2026-12-22')
      assert.match(await q('body').innerText(),/\+\$298\.00/)
      assert.equal(await q('[data-journal-id][aria-pressed=true]').count(),0)
      await q('.jw-size-alert').click()
      await p.getByText('Sized up outside my plan.',{exact:true}).first().waitFor()
      await q('[data-journal-id="manual-fixture-1"]').click()
      await p.getByText('The pullback failed.',{exact:true}).first().waitFor()
      const note='I changed size after the pullback.'
      await q('textarea[aria-label="Your entry"]').fill(note)
      await q('.jw-entry-link select').selectOption({index:3})
      await button('Save entry').click()
      await p.getByText(note,{exact:true}).first().waitFor()
      await mark('entry-saved')
      await view('coach','.ip-questions')
      await mark('insights')
      if(state==='pro'){
        assert.equal(await q('.si-row').count(),6)
        assert.match(await q('body').innerText(),/largest size was 3 contracts/)
        assert.doesNotMatch(await q('body').innerText(),/minutes? (after|later)/)
        await q('.si-row').last().click()
        assert.equal(await q('.si-row').last().getAttribute('aria-pressed'),'true')
        for(const topic of await q('.ip-questions button').all()){
          await topic.click()
          if((await topic.innerText()).includes('By setup')){
            assert.equal(await q('[data-setup-row]').count(),2)
            assert.equal(await q('[data-r-eligible=true]').count(),0)
          }
        }
      }else assert.equal(await q('.si-row').count(),0)
      await rulesPage();await mark('limits')
      if(state==='pro'){
        const limit=q('.le-page input[type=number]')
        assert.equal(await limit.inputValue(),'2')
        await button('Increase Position size').click()
        assert.equal(await limit.inputValue(),'3')
        assert.match(await q('.le-page').innerText(),/Saved limit · 2 contracts/)
        await button('Save limit').click()
        await p.getByText('Saved limit · 3 contracts',{exact:true}).first().waitFor()
        await mark('limit-saved')
        await desk()
        assert.equal(await trade.getAttribute('data-over'),null)
        assert.match(await trade.innerText(),/\+\$50\.00/)
        await rulesPage()
        assert.equal(await limit.inputValue(),'3')
      }
      await q('.le-page summary').first().click()
      await q('.le-choice').last().click()
      assert.equal(await q('.le-page input[type=number]').isDisabled(),state==='free')
      await view('import','.ac-file')
      await mark('accounts')
      await q('.ac-file button').click()
      await q('.accounts-csv-dialog[open]').waitFor()
      await mark('csv')
      await p.keyboard.press('Escape')
      await q('.accounts-csv-dialog[open]').waitFor({state:'hidden'})
      await q('.ac-actions button').click()
      await q('.astra-dashboard').waitFor()
      await view('journal','.jw-entry')
      await p.getByText(note,{exact:true}).first().waitFor()
      if(process.env.QA_SAVE){
        assert(posts()>0)
        await q('[data-storage-phase="saved"]').first().waitFor({state:'attached'})
        // Same disposable account on a second browser with no previous storage.
        const remote=await open(width,state,.63,owner)
        try{
          assert.match(await remote.p.locator('.astra-stat-strip').innerText(),/\+\$298\.00/)
          await remote.p.evaluate(()=>{location.hash='journal'})
          await remote.p.locator('.jw-entry').waitFor()
          const scope=remote.p.locator('.cova-account-dropdown')
          if(await scope.getAttribute('data-account-value')==='all'){
            assert.equal(await remote.p.getByText(note,{exact:true}).count(),0,'account notes should stay scoped to that account')
            await scope.locator('button').first().click()
            await remote.p.locator('[data-account-key=local]').click()
          }
          await remote.p.getByText(note,{exact:true}).first().waitFor()
          await remote.p.evaluate(()=>{location.hash='rules'})
          const limit=remote.p.locator('.le-page input[type=number]')
          assert.equal(await limit.inputValue(),state==='pro'?'3':'2')
        }finally{await remote.c.close()}
      }
      // Read the isolated browser store only. This login is unique to the test.
      if(!process.env.QA_SAVE&&state==='pro'){
        const value=await p.evaluate(o=>JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+o)).rules.find(r=>r.id==='size')?.limit,owner)
        assert.equal(value,3)
      }
    }
    console.log(state,width,'passed',process.env.QA_SAVE?'disposable database':'disposable browser')
  }catch(error){
    console.log('Failed:',state,width,new URL(p.url()).hash)
    await snap('failed').catch(()=>{})
    throw error
  }finally{await c.close()}
}
try{
 for(let i=0;i<400&&!log.includes('LOCAL_WORKSPACE_FIXTURE')&&proc.exitCode===null;i++)await wait(100)
 assert(log.includes(origin+'/__workspace'),log.slice(-530))
 browser=await chromium.launch({channel:'chrome',headless:true})
 for(let state of (process.env.DESK_STATES||'pro,free,empty,wins,many,csv').split(','))for(let width of (process.env.DESK_WIDTHS||'1440,390,320').split(','))await views(Number(width),state)
 assert.deepEqual(errs,[])
}finally{await browser?.close();proc.kill()}
