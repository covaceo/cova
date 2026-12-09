// Same browser context and origin, two actual application bundles, synthetic transports only.
import { CURRENT_TERMS_VERSION as termsVersion, CURRENT_PRIVACY_VERSION as privacyVersion } from '../api/_lib/legal-policy.js';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// Archive the unpatched #180 control or shipped #181 receiver. Never build a
// nearby working tree, whose dirty bytes may not match its HEAD.
const original180 = 'c01e0743991a849e3884e898542694ce31faad52';
const receiver181 = 'ab58ad4560554573cd8b83436441f04fbecb4188';
export async function withMixedReference(root, compat, run) {
  const reference = compat ? receiver181 : original180;
  console.log(`Building ${compat ? '#181 receiver' : '#180 original control'} from ${reference}`);
  const dir = await mkdtemp(resolve(process.env.TMPDIR || tmpdir(), 'cova-mixed-'));
  const modules = resolve(dir,'node_modules');
  let linked = false;
  try {
    execFileSync('git',['archive','--format=tar','--output='+resolve(dir,'reference.tar'),reference,'--','src','public','assets','api','index.html','package.json','package-lock.json','vite.config.ts','tsconfig.app.json','tsconfig.node.json','tsconfig.json','postcss.config.js','tailwind.config.ts'],{cwd:root});
    execFileSync('tar',['-xf','reference.tar'],{cwd:dir});
    const lock = async path => (await readFile(resolve(path,'package-lock.json'),'utf8')).replaceAll('\r\n','\n');
    if (await lock(dir) !== await lock(root)) throw Error('The shipped build requires its own locked dependencies');
    await symlink(resolve(root,'node_modules'),modules,process.platform === 'win32' ? 'junction' : 'dir'); linked = true;
    return await run(dir);
  } finally {
    if (linked) await unlink(modules);
    await rm(dir,{recursive:true,force:true});
  }
}

export async function mixedBuild({browser,on,old,before,asset,app,supabase,fixture,desktop,openLogin,button,handoff,passwordLogin,persistedOwner,exactSession,check,json,compat}) {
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
  async function observeLegacyLogout(page) {
    await page.evaluate(slot=>{
      window.qaLegacyLogout=0; window.qaRetirement=0;
      const observer=new BroadcastChannel(slot);
      observer.onmessage=({data})=>{if(data?.event==='SIGNED_OUT') window.qaLegacyLogout++;};
      const hint = new BroadcastChannel('cova.legacy-retirement.v1');
      hint.onmessage=({data})=>{
        if(data!=='check') throw Error('Unexpected retirement message shape');
        window.qaRetirement++; window.qaRepeatNotice=()=>hint.postMessage(data);
      };
    },slot);
  }
  async function monitorReceiverWrites(page) {
    await page.evaluate(()=>{
      window.qaReceiverWrites=0;
      for (const method of ['setItem','removeItem','clear']) {
        const orig=Storage.prototype[method];
        Storage.prototype[method]=function(...args){if(this===localStorage) window.qaReceiverWrites++; return orig.apply(this,args);};
      }
    });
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
    console.log('PASS mixed: two new tabs show the accepted Google member; the legacy build still shows its email member');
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
    console.log('PASS mixed: legacy and new builds rotate distinct dummy sessions exactly once and retain their owners');
    step='legacy logout and subsequent login';await signOut(legacy); step='legacy next password'; await passwordLogin(await openLogin(legacy),next); step='legacy successor visible'; await settingsOwner(legacy,next);
    step='customer survives legacy operations'; await page.reload();await settingsOwner(page,google);
    step='legacy requests and durable owners (password='+passwordPosts+', logout='+revocations.length+')';
    check(passwordPosts===2 && disconnects.length===1 && disconnects[0]===email && revocations.every(member=>member===email) && await persistedOwner(legacy,next) && await persistedOwner(page,google,true),'old sign-out and sign-in leave the Google member intact');
    console.log('PASS mixed: old-build sign-out and new password login do not displace the Google login');
    await observeLegacyLogout(legacy);
    step='new logout and reload';await signOut(page);await ordinary.goto(app+'/#dashboard');await ordinary.reload();
    await button(ordinary,'Sign in').filter({visible:true}).first().waitFor();
    check(await ordinary.evaluate(({slot,receipt,pointer})=>!document.querySelector('.workspace-shell') && localStorage.getItem(slot+'-customer')==='null' && !localStorage.getItem(receipt+'-customer') && !localStorage.getItem(pointer+'-customer'),{slot,receipt,pointer}),'signed-out new build does not fall back to the old session');
    step='independent legacy workspace stays mounted';
    check(await legacy.evaluate(()=>window.qaLegacyLogout===0 && window.qaRetirement===0 && !!document.querySelector('.workspace-shell')) && await persistedOwner(legacy,next), 'customer retirement does not notify or lock the shipped workspace');
    await legacy.reload();await settingsOwner(legacy,next);
    check(disconnects.length===2 && disconnects[1]===google && revocations.filter(member=>member===google).length===1 && await persistedOwner(legacy,next),'new logout preserves the independent old email login');
    console.log('PASS mixed: new-build sign-out persists and the old email member can still reload');
  });
    step='retire the resumed legacy login';
    await fixture(browser,on,desktop,'legacy-retirement',async(page,calls,peerSuccessor,member,successor)=>{
      const legacy=await page.context().newPage();
      await legacy.route(app+'/**',route=>{
        const u=new URL(route.request().url());
        return route.request().method()==='GET' && !u.pathname.startsWith('/api/') ? asset(route,u.pathname,old,before) : route.fallback();
      });
      let loginCount=0;
      await legacy.route(supabase+'/auth/v1/token?grant_type=password',route=>{
        const target=++loginCount===1 ? member : successor;
        check(route.request().method()==='POST' && route.request().postDataJSON().email===target.user.email,'explicit receiver password login');
        return json(route,target.session);
      });
      await passwordLogin(await openLogin(legacy),member); await settingsOwner(legacy,member);
      await page.goto(app+'/#dashboard'); await settingsOwner(page,member);
      await observeLegacyLogout(legacy);
      const peer = compat ? await page.context().newPage() : null;
      if (peer) {
        await peer.goto(app+'/#dashboard'); await settingsOwner(peer,member);
        await monitorReceiverWrites(peer);
        await peer.evaluate(()=>{
          const observer = new BroadcastChannel('cova-session-changes-v1');
          observer.onmessage = ({data}) => {
            if (data?.event === 'SIGNED_OUT' && data.owner === null) window.qaRepeatNotice = () => observer.postMessage(data);
          };
        });
      }
      for(const url of [supabase+'/auth/v1/logout**',app+'/api/connectors/disconnect']) await page.route(url,route=>{
        check(route.request().headers().authorization==='Bearer '+member.access,'resumed logout uses the verified member');
        return json(route,{});
      });
      await monitorReceiverWrites(legacy);
      await page.addInitScript(slot=>{
        if (window !== window.top) return;
        window.qaSDKPosts=0;
        const post=BroadcastChannel.prototype.postMessage;
        BroadcastChannel.prototype.postMessage=function(message){if(this.name===slot) window.qaSDKPosts++;return post.call(this,message);};
      },slot);
      step='candidate emits one app-owned retirement hint, no SDK logout';
      await signOut(page);
      step='receive one fixed, credential-free app-channel hint';
      await legacy.waitForFunction(()=>window.qaRetirement===1,null,{timeout:8000});
      check(await page.evaluate(()=>window.qaSDKPosts===0 && localStorage.getItem('cova.legacy-retirement.v1')===null) && await legacy.evaluate(({slot,receipt,pointer})=>window.qaLegacyLogout===0 && [slot,receipt,pointer].every(k=>localStorage.getItem(k)===null),{slot,receipt,pointer}),'initiator retired the legacy records without an SDK post or extra shared hint write');
      if (!compat) {
        const mounted = await legacy.locator('.workspace-shell').count();
        console.log('PASS original #180: observer saw the fixed app hint; no SDK logout. Original workspace still mounted at delivery: '+Boolean(mounted)+'. No receiver asserted.');
        return;
      }
      step='compat receiver dismisses only its retired workspace';
      await legacy.waitForFunction(()=>!document.querySelector('.workspace-shell'),null,{timeout:8000});
      check(await legacy.evaluate(()=>window.qaReceiverWrites===0),'receiver must not mutate shared storage when dismissing its workspace');
      await peer.waitForFunction(()=>!document.querySelector('.workspace-shell') && typeof window.qaRepeatNotice === 'function');
      check(await peer.evaluate(()=>window.qaReceiverWrites===0),'the later sender as a receiver also dismisses without shared writes');
      // Stay in this very same document. A delayed duplicate from the earlier
      // ordinary logout cannot dismiss a new login, even for the same user.
      await button(legacy,'Sign in').filter({visible:true}).first().click();
      await passwordLogin(legacy.getByRole('dialog',{name:'Sign in to Cova',exact:true}),successor);
      await settingsOwner(legacy,successor);
      check(member.user.id===successor.user.id && member.access!==successor.access && loginCount===2 && await exactSession(legacy,successor,'legacy'),'same user, distinct provider login installed');
      const delayedHintRereads = (tab,key) => tab.evaluate(async slot=>{
        window.qaReceiverWrites=0;
        const get=Storage.prototype.getItem;
        let finish;
        const read = new Promise(resolve=>{finish=resolve;});
        Storage.prototype.getItem=function(key){if(this===localStorage && key===slot) finish(true);return get.call(this,key);};
        const timeout=setTimeout(()=>finish(false),2000);
        try {
          window.qaRepeatNotice(); const observed=await read;
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          return observed;
        } finally {clearTimeout(timeout);Storage.prototype.getItem=get;}
      },key);
      check(await delayedHintRereads(legacy,slot),'delivery of the app-owned hint rereads the installed legacy login');
      check(await legacy.evaluate(()=>window.qaReceiverWrites===0 && !!document.querySelector('.workspace-shell')) && await persistedOwner(legacy,successor) && await exactSession(legacy,successor,'legacy'),'late hint preserves mounted successor and all shared records');
      console.log('PASS shipped #181 receiver: mounted retired view dismissed without shared writes; same-user successor survives delayed hint without shared writes.');
      step='later sender as receiver: same-user successor survives its own delayed coordinator hint';
      check(peerSuccessor.user.id===member.user.id && new Set([member.access,successor.access,peerSuccessor.access]).size===3,'three distinct logins belong to the same synthetic member');
      calls.approved=true;
      await peer.route(supabase+'/auth/v1/token?grant_type=password',route=>{
        check(route.request().method()==='POST' && route.request().postDataJSON().email===peerSuccessor.user.email,'explicit later sender password login');
        return json(route,peerSuccessor.session);
      });
      await button(peer,'Sign in').filter({visible:true}).first().click();
      await passwordLogin(peer.getByRole('dialog',{name:'Sign in to Cova',exact:true}),peerSuccessor);
      await settingsOwner(peer,peerSuccessor);
      check(await delayedHintRereads(peer,slot+'-customer'),'later sender rereads the selected customer slot');
      check(await peer.evaluate(()=>window.qaReceiverWrites===0 && !!document.querySelector('.workspace-shell')) && await persistedOwner(peer,peerSuccessor,true) && await exactSession(peer,peerSuccessor,'customer'),'coordinator hint leaves the successor and its records intact');
      step='later sender restored with no preceding storage or channel notification';
      // Same-document fixture write emits no local storage event. Isolate the
      // pageshow fallback; this does not claim a native BFCache traversal.
      await peer.evaluate(key=>{
        localStorage.setItem(key,'null'); window.qaReceiverWrites=0;
        window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      },slot+'-customer');
      await peer.locator('.workspace-shell').waitFor({state:'detached',timeout:2000});
      check(await peer.evaluate(()=>window.qaReceiverWrites===0) && await exactSession(legacy,successor,'legacy'),'restored sender dismisses only its view, not the independent legacy login');
      console.log('PASS later sender receiver: real retirement dismissed without shared writes; delayed coordinator notice preserved same-user successor; persisted-pageshow signal dismissed a retired selected slot without shared writes.');
    });
  } catch { console.error('FAIL mixed: '+step); throw new Error('Mixed-build fixture failed'); }
}
