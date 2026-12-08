// Same browser context and origin, two actual application bundles, synthetic transports only.
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
export async function mixedBuild({browser,on,old,before,asset,app,supabase,fixture,desktop,openLogin,button,handoff,passwordLogin,persistedOwner,check,json}) {
  let step = 'initialization';
  const slot = 'cova-supabase-auth-v1', receipt = 'cova-auth-session-v1', pointer = 'cova-active-storage-identity-v1';
  async function settingsOwner(page, member) {
    await page.locator('.workspace-shell').waitFor();
    await button(page,'Open workspace menu').click();
    await button(page.locator('.workspace-shell'),'Profile menu').click();
    await page.getByRole('menuitem',{name:'Settings'}).click();
    await page.getByRole('tab',{name:'Account',exact:true}).click();
    await page.getByRole('dialog').getByText(member.user.email,{exact:true}).waitFor();
    await page.keyboard.press('Escape');
  }
  async function signOut(page) {
    await page.goto(app+'/#dashboard'); await page.reload(); await page.locator('.workspace-shell').waitFor();
    await button(page,'Open workspace menu').click();
    await button(page.locator('.workspace-shell'),'Profile menu').click();
    await page.getByRole('menuitem',{name:'Sign out',exact:true}).click();
    step += ': signed-out header'; await button(page,'Sign in').filter({visible:true}).first().waitFor();
  }
  try { await fixture(browser,on,desktop,'mixed-build',async(page,calls,google,email,next) => {
    for (const [label, member] of [['google',google],['legacy',email],['next',next]]) member.user.email = label+'@rollout.invalid';
    // Start with a new tab that deliberately stayed signed out. No manufactured auth latch.
    await handoff(page,await openLogin(page),calls,false);
    await page.getByRole('link',{name:'Cancel fixture'}).click();
    await page.getByText(/Google sign-in was cancel[l]?ed/i).waitFor();
    const legacy=await page.context().newPage(); legacy.setDefaultTimeout(8000);
    await legacy.route(app+'/**',route=>{
      const u=new URL(route.request().url());
      return route.request().method()==='GET' && !u.pathname.startsWith('/api/') ? asset(route,u.pathname,old,before) : route.fallback();
    });
    await legacy.goto(app+'/?read-policy=terms');
    const ledgerOwners = [email.user.id,google.user.id];
    await legacy.evaluate(owners=>owners.forEach((id,i)=>{
      const trade={id:'fixture-trade-'+i,date:'2024-01-04',market:'MES',pnl:5+i,risk:10,setup:'Fixture '+i,notes:'Owner history '+i,side:'Long',contracts:1,entry:100,exit:101};
      localStorage.setItem('cova-react-risk-os-v2:'+id,JSON.stringify({trades:[trade],rules:[],tradeAccount:'all'}));
    }),ledgerOwners);
    const ledgersIntact=()=>legacy.evaluate(owners=>owners.every((id,i)=>{
      const {trades}=JSON.parse(localStorage.getItem('cova-react-risk-os-v2:'+id));
      return trades.length===1 && trades[0].id==='fixture-trade-'+i && trades[0].pnl===5+i;
    }),ledgerOwners);
    let passwordPosts=0;
    await legacy.route(supabase+'/auth/v1/token?grant_type=password',route=>{
      const member=++passwordPosts===1?email:next;
      check(route.request().method()==='POST' && route.request().postDataJSON().email===member.user.email,'legacy password login selects its intended member');
      return json(route,member.session);
    });
    const revocations=[], disconnects=[];
    await page.context().route('**/auth/v1/logout**',route=>{
      const member=route.request().frame().page()===legacy?email:google;
      check(route.request().method()==='POST' && route.request().headers().authorization==='Bearer '+member.access,'revoke only the initiating build’s member');
      revocations.push(member);return json(route,{});
    });
    await page.context().route(app+'/api/connectors/disconnect',route=>{
      const member=route.request().frame().page()===legacy?email:google;
      check(route.request().method()==='POST' && route.request().headers().authorization==='Bearer '+member.access,'disconnect belongs to initiating login');
      disconnects.push(member);return json(route,{});
    });
    step='old email login';const form=await openLogin(legacy);
    check(!await button(form,'Continue with Google').count(),'the old credential sheet has no Google option');
    await passwordLogin(form,email);await settingsOwner(legacy,email);
    const ordinary=await page.context().newPage();await ordinary.goto(app+'/#dashboard');await settingsOwner(ordinary,email);
    console.log('PASS mixed: actual previous build password login resumes in the new build');
    step='pending Google and legacy reload';await handoff(page,await openLogin(page),calls,false);
    await page.getByRole('link',{name:'Finish fixture'}).click();
    const terms=page.getByRole('dialog',{name:'Accept Cova terms'});await terms.waitFor();
    await legacy.reload();await settingsOwner(legacy,email);
    check(!calls.policyWrites && await page.evaluate(slot=>localStorage.getItem(slot+'-customer')===null,slot),'no customer slot before acceptance');
    console.log('PASS mixed: a legacy reload during Google policy still shows the email member');
    step='checked Google acceptance';await terms.getByRole('checkbox').check();await button(terms,'Accept and continue').click();await settingsOwner(page,google);
    await settingsOwner(ordinary,google);check(await ledgersIntact(),'both owner ledgers intact on mounted handoff');
    await ordinary.keyboard.press('Control+k');
    const search=ordinary.getByRole('combobox',{name:'Search workspace'});await search.fill('Owner history 1');
    await ordinary.getByRole('option').filter({hasText:'Owner history 1'}).waitFor();
    await ordinary.keyboard.press('Escape');
    await ordinary.reload();await settingsOwner(ordinary,google);
    await legacy.reload();await settingsOwner(legacy,email);
    check(calls.exchanges===1 && calls.policyWrites===1 && await persistedOwner(legacy,email) && await persistedOwner(page,google,true),'one exchange and one checked acceptance; each release has its own session and receipt');
    check(await page.evaluate(({pointer,a,b})=>localStorage.getItem(pointer)===a && localStorage.getItem(pointer+'-customer')===b,{pointer,a:email.user.id,b:google.user.id}),'each release retains its own active workspace pointer');
    check(await ledgersIntact(),'both distinct histories survive reload');
    console.log('PASS mixed: two new tabs show the accepted Google member; #178 still shows its email member');
    // Cross the normal expiry margin without editing a stored credential. Each
    // application's real SDK/reader must rotate only its own fixture session.
    step='both builds rotate their own sessions';
    const future=Math.min(email.session.expires_at,google.session.expires_at)*1000-45_000, rotations=[];
    const issued=new Map([[email.access,email],[google.access,google]]);
    // Rotation does not instantly invalidate an issued access JWT. An already
    // dispatched policy GET may legitimately finish with that still-valid JWT.
    // Bind every such read to the page's expected member, not a global allow.
    await page.context().route(app+'/api/auth/consent',route=>{
      const req=route.request(), token=(req.headers().authorization || '').replace(/^Bearer /,'');
      const member=issued.get(token), fromOld=req.frame().page()===legacy;
      const permitted=fromOld ? member===email || (passwordPosts===2 && member===next) : member===google;
      if(req.method()!=='GET' || !permitted || !calls.approved) {calls.unexpected=true;return json(route,{},401);}
      return json(route,{accepted:true,termsVersion,privacyVersion});
    });
    function issue(member) {
      const parts=member.access.split('.');const claims=JSON.parse(Buffer.from(parts[1],'base64url'));
      claims.iat=Math.floor(future/1000);claims.exp=claims.iat+3600;
      parts[1]=Buffer.from(JSON.stringify(claims)).toString('base64url');member.access=parts.join('.');issued.set(member.access,member);
      member.session={...member.session,access_token:member.access,refresh_token:crypto.randomUUID(),expires_in:3600,expires_at:claims.exp};
    }
    await page.context().route(supabase+'/auth/v1/token?grant_type=refresh_token',route=>{
      const member=route.request().frame().page()===legacy?email:google;
      const valid=route.request().method()==='POST' && route.request().postDataJSON().refresh_token===member.session.refresh_token && !rotations.includes(member);
      if (!valid) { calls.unexpected=true;return json(route,{},400); }
      rotations.push(member);issue(member);return json(route,member.session);
    });
    await page.clock.setFixedTime(new Date(future));issue(next);
    await Promise.all([legacy.reload(),page.reload()]);await settingsOwner(legacy,email);await settingsOwner(page,google);
    check(rotations.length===2 && rotations.includes(email) && rotations.includes(google),'each release makes precisely one owned refresh');
    check(await page.evaluate(({slot,oldAccess,newAccess})=>JSON.parse(localStorage.getItem(slot)).access_token===oldAccess && JSON.parse(localStorage.getItem(slot+'-customer')).access_token===newAccess,{slot,oldAccess:email.access,newAccess:google.access}),'both new revisions persisted only in their intended slots');
    console.log('PASS mixed: #178 and new build rotate distinct dummy sessions exactly once and retain their owners');
    step='legacy logout and subsequent login';await signOut(legacy); step='legacy next password'; await passwordLogin(await openLogin(legacy),next); step='legacy successor visible'; await settingsOwner(legacy,next);
    step='customer survives legacy operations'; await page.reload();await settingsOwner(page,google);
    step='legacy requests and durable owners (password='+passwordPosts+', logout='+revocations.length+')';
    check(passwordPosts===2 && disconnects.length===1 && disconnects[0]===email && revocations.every(member=>member===email) && await persistedOwner(legacy,next) && await persistedOwner(page,google,true),'old sign-out and sign-in leave the Google member intact');
    console.log('PASS mixed: old-build sign-out and new password login do not displace the Google login');
    step='new logout and reload';await signOut(page);await ordinary.goto(app+'/#dashboard');await ordinary.reload();
    await button(ordinary,'Sign in').filter({visible:true}).first().waitFor();
    check(await ordinary.evaluate(({slot,receipt,pointer})=>!document.querySelector('.workspace-shell') && localStorage.getItem(slot+'-customer')==='null' && !localStorage.getItem(receipt+'-customer') && !localStorage.getItem(pointer+'-customer'),{slot,receipt,pointer}),'signed-out new build does not fall back to the old session');
    await legacy.reload();await settingsOwner(legacy,next);
    check(disconnects.length===2 && disconnects[1]===google && revocations.filter(member=>member===google).length===1 && await persistedOwner(legacy,next),'new logout preserves the independent old email login');
    console.log('PASS mixed: new-build sign-out persists and the old email member can still reload');
  }); } catch { console.error('FAIL mixed: '+step); throw new Error('Mixed-build fixture failed'); }
}
