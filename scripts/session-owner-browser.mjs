// Extra offline scenarios for the same real-App fixture, with synthetic transports only.
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
export async function ownerJourneys({browser,files,fixture,desktop,identity,app,supabase,entry,button,check,exactSession,waitUntil}) {
  const slot='cova-supabase-auth-v1',receipt='cova-auth-session-v1';
  async function seed(page,member,expired=true) {
    await page.goto(app+'/?read-policy=terms');
    await page.evaluate(({session,slot,receipt,expired})=>{
      const sid=JSON.parse(atob(session.access_token.split('.')[1])).session_id;
      if(expired) session.expires_at=Math.floor(Date.now()/1000)-1;
      localStorage.setItem(slot,JSON.stringify(session));
      localStorage.setItem(receipt,JSON.stringify({source:'supabase',userId:session.user.id,providerSessionId:sid,email:session.user.email,mode:'login',signedInAt:new Date().toISOString(),plan:'free'}));
    },{session:member.session,slot,receipt,expired});
  }
  const send=(route,body,status=200)=>route.fulfill({json:body,status,headers:{'access-control-allow-origin':app,'x-supabase-api-version':'2024-01-01','access-control-expose-headers':'x-supabase-api-version'}});
  for (const mode of ['rotate','rotate-idb','periodic','legacy-renewal','temporary','recovery-natural','stop-latch','stop-no-receipt','stop-recheck','stop-foreground-refresh','delete-no-receipt']) {
    let stage='setup';
    try {await fixture(browser,files,desktop,mode==='recovery-natural'?'recovery-complete':mode,async(page,calls,who,previous)=>{
      const ctx=page.context();
      if(mode==='rotate-idb') await ctx.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:undefined}));
      await seed(page,previous,!['delete-no-receipt','periodic','legacy-renewal','stop-recheck','stop-foreground-refresh'].includes(mode));
      // Establish current consent through the ordinary App before using a protected bookmark.
      if (mode === 'stop-recheck' || mode === 'stop-foreground-refresh') {
        await page.goto(app+'/#dashboard');await page.locator('.workspace-shell').waitFor();
        await page.goto(app+'/?read-policy=terms');
        if (mode === 'stop-foreground-refresh') await page.evaluate(slot=>{const s=JSON.parse(localStorage.getItem(slot));s.expires_at=Math.floor(Date.now()/1000)-1;localStorage.setItem(slot,JSON.stringify(s));},slot);
      }
      const original=previous.session.refresh_token;
      let refreshes=0,release,deleted=0,revoked=0,status=0,profile=0,wrong=false;
      const rotated=structuredClone(previous.session),parts=rotated.access_token.split('.');
      parts[1]=Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(parts[1],'base64url')),rotation:'fixture'})).toString('base64url');
      rotated.access_token=parts.join('.');rotated.refresh_token='rotated-synthetic';
      await ctx.route(supabase+'/auth/v1/token?grant_type=refresh_token',async route=>{
        const req=route.request();if(req.method()!=='POST'||req.postDataJSON().refresh_token!==original)wrong=true;
        refreshes++;
        if(mode==='stop-foreground-refresh'){previous.access=rotated.access_token;return send(route,rotated);}
        if(mode==='temporary')return send(route,{message:'Offline retry later'},429);
        if(mode==='recovery-natural'){await new Promise(r=>release=r);return send(route,{code:'session_expired',message:'Offline expiry'},400);}
        if(!mode.startsWith('rotate') && mode!=='periodic')wrong=true;
        await new Promise(r=>release=r);previous.access=rotated.access_token;return send(route,rotated);
      });
      if(mode.startsWith('rotate')){
        await ctx.route(supabase+'/rest/v1/user_profiles**',route=>{if(route.request().headers().authorization!=='Bearer '+rotated.access_token)wrong=true;profile++;return send(route,[]);});
        const a=await ctx.newPage(),b=await ctx.newPage();stage='two readers enter';
        await Promise.all([a.goto(app+'/#dashboard'),b.goto(app+'/#dashboard')]);await waitUntil(()=>release);release();
        stage='both rotated workspaces';await Promise.all([a.locator('.workspace-shell').waitFor(),b.locator('.workspace-shell').waitFor()]);await waitUntil(()=>profile>0);
        check(refreshes===1&&!wrong,'exactly one SDK rotation and rotated data bearer');
        check(await a.evaluate(({slot,token})=>{const s=JSON.parse(localStorage.getItem(slot));return s.access_token===token&&s.covaOwner.revision===1;},{slot,token:rotated.access_token}),'one committed rotation');
      }else if(mode==='legacy-renewal'){
        stage='ordinary foreground login';await page.goto(app+'/#dashboard');await page.locator('.workspace-shell').waitFor();
        const before=await page.evaluate(key=>localStorage.getItem(key),receipt);
        const peer=await ctx.newPage();await peer.goto(app+'/?read-policy=terms');
        // Synthetic plain Session written by the previous SDK; no Cova event is emitted.
        await peer.evaluate(({slot,rotated})=>localStorage.setItem(slot,JSON.stringify(rotated)),{slot,rotated});
        let disconnects=0;const owned=req=>req.method()==='POST' && req.headers().authorization==='Bearer '+rotated.access_token;
        await ctx.route(app+'/api/connectors/disconnect',route=>{disconnects++;if(!owned(route.request()))wrong=true;return send(route,{});});
        await ctx.route(supabase+'/auth/v1/logout**',route=>{revoked++;if(!owned(route.request()))wrong=true;return send(route,{});});
        await button(page,'Open workspace menu').click();await button(page.locator('.workspace-shell'),'Profile menu').click();
        check(await page.evaluate(({key,before})=>localStorage.getItem(key)===before,{key:receipt,before}), 'ordinary renewal did not replace the login receipt');
        await page.getByRole('menuitem',{name:'Sign out',exact:true}).click();await waitUntil(()=>revoked>0);
        check(!wrong && !refreshes && disconnects===1 && revoked===1,'foreground sign-out uses only renewed credentials');
      }else if(mode==='periodic'){
        stage='visible tab before refresh margin';await page.clock.install();
        await page.evaluate(slot=>{const s=JSON.parse(localStorage.getItem(slot));s.expires_at=Math.floor(Date.now()/1000)+113;localStorage.setItem(slot,JSON.stringify(s));},slot);
        await page.goto(app+'/#dashboard');await page.locator('.workspace-shell').waitFor();
        const accepted=await page.evaluate(receipt=>localStorage.getItem(receipt),receipt);check(!refreshes,'no premature exchange');
        stage='scheduled refresh without another getSession call';await page.clock.fastForward(31_000);await waitUntil(()=>release);release();
        await page.waitForFunction(slot=>JSON.parse(localStorage.getItem(slot))?.covaOwner?.revision===1,slot);
        check(refreshes===1&&!wrong&&await page.evaluate(({receipt,accepted})=>localStorage.getItem(receipt)===accepted&&!!document.querySelector('.workspace-shell'),{receipt,accepted}),'one timer rotation; login receipt not replayed');
      }else if(mode==='temporary'){
        stage='temporary offline service response';await page.goto(app+'/#dashboard');await page.getByText(/Account verification is temporarily unavailable/).waitFor();
        check(refreshes===1&&!wrong&&await exactSession(page,previous,'legacy'),'temporary result keeps the accepted login');
        check(await page.evaluate(slot=>!window.__seenWorkspace && !JSON.parse(localStorage.getItem(slot)).covaOwner && !localStorage.getItem(slot+'-retired'),slot),'expired credential not returned or retired');
      }else if(mode==='recovery-natural'){
        stage='private recovery and ordinary predecessor retirement';calls.approved=true;
        await page.goto(app+'/#'+who.fragment);const reset=page.getByRole('dialog',{name:'Reset Cova password'});stage='show reset sheet';await reset.waitFor();stage='see refresh request';await waitUntil(()=>release);release();stage='observe durable natural retirement';
        await page.waitForFunction(slot=>!localStorage.getItem(slot)&&!!JSON.parse(localStorage.getItem(slot+'-retired'))?.natural,slot);
        const value=crypto.randomUUID();await reset.getByLabel('New password',{exact:true}).fill(value);await reset.getByLabel('Confirm new password',{exact:true}).fill(value);
        stage='complete recovery after retirement';await button(reset,'Update password').click();await page.locator('.workspace-shell').waitFor();
        check(!wrong&&calls.passwordUpdates===1&&refreshes===1&&await exactSession(page,who,'customer'),'natural predecessor retirement preserves true recovery');
      }else if(mode==='stop-foreground-refresh'){
        stage='authorized on-demand rotation and status';
        await ctx.route(app+'/api/tradovate/status',route=>{status++;
          if(route.request().headers().authorization!=='Bearer '+rotated.access_token)wrong=true;
          return send(route,{provider:'Tradovate',available:true,linked:false,connected:false,status:'not-connected'});
        });
        await page.goto(app+'/#stop-history');await page.getByText(/No Tradovate account is connected/).waitFor();
        check(refreshes===1 && status===1 && !wrong && await exactSession(page,previous,'legacy'),'one granted rotation and status with the rotated bearer');
      }else if(mode==='stop-recheck'){
        stage='accepted status then tab proof withdrawn';let releaseStatus;
        await page.addInitScript(()=>{const get=Storage.prototype.getItem;window.ledgerReads=0;Storage.prototype.getItem=function(k){if(k.startsWith('cova-react-risk-os-v2:'))window.ledgerReads++;return get.call(this,k);};});
        await ctx.route(app+'/api/tradovate/status',async route=>{status++;if(route.request().headers().authorization!=='Bearer '+previous.access)wrong=true;await new Promise(r=>releaseStatus=r);return send(route,{provider:'Tradovate',available:true,linked:true,connected:true,status:'connected',connectionId:'fixture'});});
        await page.goto(app+'/#stop-history');await waitUntil(()=>releaseStatus);await page.evaluate(()=>sessionStorage.setItem('cova-google-require-sign-in-v1','1'));
        const answered=page.waitForResponse(r=>r.url()===app+'/api/tradovate/status');releaseStatus();await (await answered).finished();await page.getByText('Sign in to Cova before opening this read-only check.').waitFor();
        check(!wrong&&status>0&&!refreshes&&await page.evaluate(()=>!window.ledgerReads&&!document.querySelector('[aria-label="Closed Tradovate trade"]')),'receipt and tab latch rechecked before local ledger');
      }else if(mode.startsWith('stop-')){
        stage='stop-history proof before mounting observer';await page.evaluate(({mode,receipt})=>{if(mode==='stop-latch')sessionStorage.setItem('cova-google-require-sign-in-v1','1');else localStorage.removeItem(receipt);},{mode,receipt});
        await ctx.route(app+'/api/tradovate/**',route=>{status++;return send(route,{});});
        await page.addInitScript(()=>{if(window!==window.top)return;const read=Storage.prototype.getItem;window.ownerLedgerReads=0;Storage.prototype.getItem=function(k){if(k.startsWith('cova-react-risk-os-v2:'))window.ownerLedgerReads++;return read.call(this,k);};});
        await page.goto(app+'/#stop-history');await page.getByText('Sign in to Cova before opening this read-only check.').waitFor();
        check(!refreshes&&!status&&!wrong&&await page.evaluate(()=>!window.ownerLedgerReads&&!window.__seenWorkspace),'denied before refresh, broker or ledger');
      }else{
        stage='open account settings';await page.goto(app+'/#dashboard');await page.locator('.workspace-shell').waitFor();
        stage='open workspace profile menu';await button(page,'Open workspace menu').click();await page.locator('.workspace-shell').getByRole('button',{name:'Profile menu',exact:true}).click();stage='choose settings';await page.getByRole('menuitem',{name:'Settings'}).click();stage='choose account';await page.getByRole('tab',{name:'Account',exact:true}).click();stage='open deletion details';await page.locator('dialog:modal .cova-settings-danger summary').click();
        const owner=previous.user.id;
        await page.evaluate(({receipt,owner})=>{localStorage.removeItem(receipt);for(const s of [localStorage,sessionStorage]){s.setItem('cova-owner-fixture:'+owner,'old');s.setItem('cova-owner-fixture:other','keep');}localStorage.setItem('cova-active-storage-identity-v1','other');localStorage.setItem('cova-dashboard-focus-v1','keep');},{receipt,owner});
        await ctx.route(app+'/api/account/delete',route=>{if(route.request().method()!=='DELETE'||route.request().headers().authorization!=='Bearer '+previous.access)wrong=true;deleted++;return send(route,{deleted:true});});
        await ctx.route(supabase+'/auth/v1/logout**',route=>{if(route.request().method()!=='POST'||route.request().headers().authorization!=='Bearer '+previous.access)wrong=true;revoked++;return send(route,{});});
        stage='missing workspace receipt leaves accounts untouched';const settings=page.getByRole('dialog',{name:'Settings',exact:true});
        const installed=await page.evaluate(key=>localStorage.getItem(key),slot);check(Boolean(installed),'fixture has an installed session');
        await button(settings,'Delete account').click();await settings.getByRole('alert').filter({hasText:/browser account changed/i}).waitFor();
        check(!await page.getByRole('alertdialog').count() && deleted===0 && revoked===0 && !wrong && await page.evaluate(({slot,owner,installed})=>localStorage.getItem(slot)===installed && [sessionStorage,localStorage].every(s=>s.getItem('cova-owner-fixture:'+owner)==='old'&&s.getItem('cova-owner-fixture:other')==='keep')&&localStorage.getItem('cova-active-storage-identity-v1')==='other'&&localStorage.getItem('cova-dashboard-focus-v1')==='keep',{slot,owner,installed}),'unverified settings cannot authorize removal; both owners and shared preferences survive');
      }
    }); console.log('PASS owner '+mode);}catch{console.error('FAIL owner '+mode+': '+stage);process.exitCode=1;}
  }

  let step='fixture setup';
  try {await fixture(browser,files,desktop,'policy-and-passive-lifecycle',async(page,calls,who,previous,later)=>{
    const ctx=page.context();let reads=0,writes=0,status=0,history=0,rotations=0,wrong=false,remoteAccepted=false,signedOut=0;
    const tradeId='tradovate-71:501:502';
    await page.clock.install();await seed(page,previous,false);
    await page.evaluate(slot=>{const s=JSON.parse(localStorage.getItem(slot));s.expires_at=Math.floor(Date.now()/1000)+150;localStorage.setItem(slot,JSON.stringify(s));},slot);
    await page.addInitScript(()=>{
      if(window!==top)return;
      const get=Storage.prototype.getItem;window.specialReads={ledger:0,slot:0,statusCache:0};
      Storage.prototype.getItem=function(k){
        if(this===localStorage && k.startsWith('cova-tradovate-status-v1:'))window.specialReads.statusCache++;
        if(this===localStorage && location.hash==='#stop-history'){
        if(k.startsWith('cova-react-risk-os-v2:'))window.specialReads.ledger++;
        if(k==='cova-supabase-auth-v1' || k==='cova-supabase-auth-v1-customer')window.specialReads.slot++;
      }return get.call(this,k);};
    });
    await ctx.route(app+'/api/auth/consent',route=>{
      const req=route.request(),owned=req.headers().authorization==='Bearer '+previous.access;
      if(!owned && req.headers().authorization!=='Bearer '+later.access)wrong=true;
      if(req.method()==='GET'){reads++;return send(route,{accepted:owned?remoteAccepted:true,termsVersion,privacyVersion});}
      if(req.method()!=='POST'||!owned)wrong=true;
      writes++;return send(route,{accepted:writes>1,termsVersion,privacyVersion});
    });
    await ctx.route(supabase+'/auth/v1/token?grant_type=refresh_token',route=>{
      rotations++;if(route.request().postDataJSON().refresh_token!==previous.session.refresh_token)wrong=true;
      return send(route,{...previous.session,refresh_token:'synthetic-rotated'});
    });
    await ctx.route(app+'/api/tradovate/**',route=>{
      const req=route.request(), u=new URL(req.url());
      if(req.frame().url().split('#')[1]!=='stop-history')return route.fallback();
      if(req.method()!=='GET'||req.headers().authorization!=='Bearer '+previous.access)wrong=true;
      if(u.pathname==='/api/tradovate/status'){
        status++;return send(route,{provider:'Tradovate',available:true,linked:true,connected:true,status:'connected',connectionId:'fixture'});
      }
      if(u.pathname!=='/api/tradovate/sync'||u.searchParams.get('diagnostic')!=='stop-history'||u.searchParams.get('tradeId')!==tradeId)wrong=true;
      history++;return send(route,{diagnostic:'tradovate-stop-history-v1',status:'unavailable',reason:'empty_response',plannedRisk:'unavailable'});
    });
    step='resumed login needs current policy';await page.goto(app+'/#dashboard');
    const terms=page.getByRole('dialog',{name:'Accept Cova terms'}),agree=terms.getByRole('checkbox'),accept=button(terms,'Accept and continue');
    await terms.waitFor();check(reads>0 && await accept.isDisabled() && !writes,'unaccepted updated policy');
    const [doc]=await Promise.all([ctx.waitForEvent('page'),terms.getByRole('link',{name:'Terms of Service'}).click()]);
    await doc.getByRole('heading',{level:1,name:'Terms of Service',exact:true}).waitFor();await doc.close();
    check(!writes && !await agree.isChecked() && await accept.isDisabled(),'review alone is not consent');
    step='unconfirmed acceptance stays pending';await agree.check();await accept.click();
    await terms.getByText('Cova could not record policy acceptance.').waitFor();await agree.uncheck();
    const denied=page.getByText('Sign in to Cova before opening this read-only check.',{exact:true});
    check(await page.evaluate(()=>window.specialReads.statusCache===0),'no protected broker cache read before current acceptance');
    step='bookmark while pending then reload';await page.goto(app+'/#stop-history');await denied.waitFor();
    await page.clock.fastForward(70_000);check(!rotations&&!status&&!history&&await page.evaluate(()=>window.specialReads.ledger===0),'waiting bookmark is inactive');
    await page.reload();await denied.waitFor();check(!rotations&&!status&&!history&&await page.evaluate(()=>window.specialReads.ledger===0),'reloaded bookmark is inactive');
    step='return to policy and complete checked acceptance';remoteAccepted=true;
    await page.getByRole('link',{name:'Return to Dashboard'}).click();await terms.waitFor();
    check(rotations===1 && writes===1 && !await agree.isChecked() && await accept.isDisabled(),'ordinary login rotates and retains the decision');
    await agree.check();await accept.click();await page.locator('.workspace-shell').waitFor();
    check(writes===2 && await exactSession(page,previous,'legacy'),'checked acceptance completes the same login');
    check(await page.evaluate(()=>window.specialReads.statusCache>0),'ordinary accepted workspace resumes reading its own broker cache');
    step='accepted read-only status and deliberately selected history';
    await page.evaluate(({owner,tradeId})=>{
      const key='cova-react-risk-os-v2:'+encodeURIComponent(owner);const ledger=JSON.parse(localStorage.getItem(key)||'{}');
      ledger.trades=[{id:tradeId,date:'2024-01-04T14:05:00.000Z',market:'MES',pnl:5,risk:0,setup:'Imported',notes:'',side:'Long',contracts:1,entry:100,exit:101,source:{provider:'Tradovate',accountId:'71',openedAt:'2024-01-04T14:00:00.000Z',closedAt:'2024-01-04T14:05:00.000Z',timeZone:'UTC',pnlBasis:'gross_before_fees'}}];
      localStorage.setItem(key,JSON.stringify(ledger));location.hash='stop-history';
    },{owner:previous.user.id,tradeId});
    const closed=page.getByLabel('Closed Tradovate trade');await closed.waitFor();
    check(status>0&&!history&&await page.evaluate(()=>window.specialReads.ledger>0),'only approved status/ledger on entry');
    await closed.selectOption(tradeId);await button(page,'Check selected trade').click();
    await page.getByText('Evidence unavailable: empty_response. Saved trades are unchanged.').waitFor();
    check(history===1 && !wrong,'one deliberate projected history read');
    console.log('PASS current policy: review, nonacceptance, bookmark/reload, checked acceptance and selected fixture history');
    step='ordinary sibling signs out and signs in again';
    await ctx.route(app+'/api/connectors/disconnect',route=>send(route,{}));
    await ctx.route(supabase+'/auth/v1/logout**',route=>{signedOut++;return send(route,{});});
    const peer=await ctx.newPage();peer.setDefaultTimeout(10000);step='sibling ordinary resume';await peer.goto(app+'/#dashboard');await peer.locator('.workspace-shell').waitFor();
    step='sibling ordinary sign-out';await peer.evaluate(()=>{location.hash='overview';});await button(peer,'Sign out').filter({visible:true}).first().click();await waitUntil(()=>signedOut===1);
    step='open sibling sign-in after cleanup';await closed.waitFor({state:'detached'});await button(peer,'Sign in').filter({visible:true}).first().click();
    const sheet=peer.getByRole('dialog',{name:'Sign in to Cova'});
    await ctx.route(supabase+'/auth/v1/token?grant_type=password',async route=>send(route,{...later.session,expires_at:Math.floor(await peer.evaluate(()=>Date.now())/1000)+120}));
    await sheet.getByLabel('Email',{exact:true}).fill(later.user.email);await sheet.getByLabel('Password',{exact:true}).fill(crypto.randomUUID());await button(sheet.locator('form'),'Sign in').click();
    step='successor reaches workspace';await peer.locator('.workspace-shell').waitFor();check(await exactSession(peer,later,'customer'),'ordinary successor login');await peer.close();
    step='inactive page through refresh margin, timer and visibility';
    await page.getByRole('heading',{name:'Read-only stop-history',exact:true}).waitFor();
    await page.evaluate(()=>{window.lifecycleTicks=0;setTimeout(()=>window.lifecycleTicks++,30_000);});
    const before=await page.evaluate(()=>({...window.specialReads})),beforeStatus=status;
    await page.clock.fastForward(40_000);await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const after=await page.evaluate(()=>({...window.specialReads}));
    check(await page.evaluate(slot=>window.lifecycleTicks===1 && document.visibilityState==='visible' && JSON.parse(localStorage.getItem(slot)).expires_at*1000<=Date.now()+90_000,slot+'-customer'),'visible lifecycle crossed the refresh margin');
    check(before.slot===after.slot && before.ledger===after.ledger && status===beforeStatus && history===1 && rotations===1 && !wrong,'inactive page performs no slot, ledger, status, history or refresh work');
    console.log('PASS passive observer: sibling sign-out/new sign-in; zero reads or dispatch on later tick and visibility');
    console.log('Lifecycle counts '+JSON.stringify({policyReads:reads,policyPosts:writes,successfulPolicyPosts:writes-1,
      ordinaryRotations:rotations,selectedHistoryReads:history,scopedStatusReads:status,
      inactiveSlotReads:after.slot-before.slot,inactiveLedgerReads:after.ledger-before.ledger,inactiveStatusReads:status-beforeStatus}));
  });}catch{console.error('FAIL policy/passive lifecycle: '+step);process.exitCode=1;}
}
