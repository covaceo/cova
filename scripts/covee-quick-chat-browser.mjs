// Full workspace, real query validation and a synthetic signed-in account.
// Run alone with node scripts/covee-look-mounted.mjs --quick-chat.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chooseAccount } from './helpers/account-picker.mjs';

const full = '[data-ask-cova]';
const quick = '[data-covee-quick]';
const toggle = '[data-covee-quick-toggle]';
const active = '[data-covee-dock] [data-covee-active]';
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const openFull = async p => {
  await button(p.locator('.cm-top'),'Covee').click();
  await p.locator(full).waitFor();
};
async function riskDesk(p) {
  const desktop = p.locator('.cm-top nav');
  if (await desktop.isVisible()) {
    await button(desktop,'Risk Desk').click();
  } else {
    await button(p,'Toggle menu').tap();
    await button(p.locator('#operator-mobile-menu'),'Risk Desk').tap();
  }
  await p.locator('.astra-dashboard').waitFor();
}
async function openQuick(p) {
  await p.locator(toggle).click();
  const chat=p.locator(quick);
  await chat.waitFor();
  assert.equal(await p.locator(toggle).getAttribute('aria-expanded'),'true');
  assert.equal(await chat.locator('select,.ask-inbox-history,.ask-new-chat').count(),0);
  assert(await chat.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.top>=0 && r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1
      && el.scrollWidth<=el.clientWidth+1;
  }),'quick chat fits without clipping');
  return chat;
}
async function settled(p) {
  await p.locator('[data-toast-kind="sign-in"]').waitFor({state:'hidden',timeout:12000});
  await p.evaluate(()=>document.fonts.ready);
}
async function headerGeometry(p) {
  const info=await p.locator('.cm-top').evaluate(el=>{
    const rect=s=>el.querySelector(s).getBoundingClientRect();
    const start=rect('.cm-brand-block'), end=rect('.cm-utilities');
    const left=rect('nav button:first-child'), right=rect('nav button:last-child');
    const dock=rect('[data-covee-dock]');
    const word=[...el.querySelectorAll('.cm-brand-block img')].find(img=>img.checkVisibility()).getBoundingClientRect();
    return {width:innerWidth,offset:left.width?(left.left+right.right-innerWidth)/2:null,
      gap:left.width?Math.min(left.left-start.right,end.left-right.right):end.left-start.right,
      mark:dock.x,word:word.x,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert(info.gap>=-1 && info.overflow<=1,JSON.stringify(info));
  if (info.width>850) assert(info.offset!==null && Math.abs(info.offset)<=1,JSON.stringify(info));
  return info;
}

export async function runQuickChatChecks({run,owner,out}) {
  await run('centered tabs, responsive header and no quick chat before opening Covee',async open=>{
    const {page:p,asks,contexts}=await open('allowed',{entry:'dashboard',answered:true});
    await p.locator('.cm-top .cm-ask').waitFor();
    await settled(p);
    for (const width of [1907,1440,1201,1200,1051,1050,1024,930,851,850,768,390,320]) {
      await p.setViewportSize({width,height:900});
      await headerGeometry(p);
      assert.equal(await p.locator([toggle,quick,active,full].join(',')).count(),0);
    }
    assert.deepEqual([asks,contexts],[[],[]]);
  });

  for (const width of [1440,390,320]) await run('one conversation across sections at '+width,async open=>{
    const s=await open('allowed',{width,height:width===1440?900:width===320?568:844,entry:'dashboard',answered:true,briefReply:true});
    const p=s.page;
    const photo=stage=>p.screenshot({path:path.join(out,stage+'-'+width+'.png'),animations:'disabled'});
    await p.locator('.astra-dashboard').waitFor();
    await settled(p);
    await photo('risk-desk');
    await openFull(p);
    const input=p.locator(full+' textarea');
    await input.waitFor();
    assert.equal(await p.locator(active).count(),0);
    assert.equal(await p.locator('.ask-inbox-bar [data-storage-phase="saved"]').count(),0);
    if(width>=768) assert(await p.locator('.ask-cova-scope .cova-account-menu-selection')
      .evaluate(el=>el.scrollWidth<=el.clientWidth+1),'short account name stays visible');
    const geometry=await headerGeometry(p);
    await photo('welcome');
    await button(p,'Review my results').click();
    await p.locator('[data-cova-answer]').first().waitFor();
    await p.locator(active).waitFor({state:'attached'});
    const dockedFace=await p.locator('[data-orb-renderer] svg').boundingBox();
    assert(await p.locator('.ask-thread-head [data-storage-phase="saved"]').isVisible());
    assert.deepEqual(await headerGeometry(p),geometry,'wordmark and navigation stay fixed while docking');
    await photo('docked');
    const storage=p.locator('.ask-thread-head details');
    await storage.locator('summary').click();
    assert(await storage.evaluate(el=>{
      const r=el.getBoundingClientRect(), page=el.closest('[data-ask-cova]').getBoundingClientRect();
      return el.open && r.left>=page.left-1 && r.right<=page.right+1 && r.top>=page.top-1;
    }),'saved trading data disclosure stays inside the page');
    await storage.locator('summary').click();
    const draft='What was my win rate?';
    await input.fill(draft);
    await riskDesk(p);
    assert.equal(await p.locator(quick).count(),0);
    const quickFace=await p.locator(toggle+' svg').boundingBox();
    assert(Math.abs(quickFace.width-dockedFace.width)<1 && Math.abs(quickFace.x-dockedFace.x)<1,
      'Covee keeps the same size and position across pages');
    const chat=await openQuick(p);
    assert.equal(await chat.locator('textarea').inputValue(),draft);
    assert((await chat.innerText()).includes(s.reply.answer));
    await photo('quick');
    await p.keyboard.press('Escape');
    await chat.waitFor({state:'hidden'});
    assert(await p.locator(toggle).evaluate(el=>document.activeElement===el),'Escape returns focus');
    await openQuick(p);
    await p.locator('.cm-top').click({position:{x:2,y:2}});
    await chat.waitFor({state:'hidden'});
    await openQuick(p);
    await button(chat,'Open full chat').click();
    await input.waitFor();
    assert.equal(await input.inputValue(),draft);
    assert.equal(await p.locator('[data-cova-answer]').count(),1);
    await riskDesk(p);
    await openQuick(p);
    // Hold after dispatch, then change the presentation while a reply is in flight.
    const gate=Promise.withResolvers();
    s.beforeAnswer=()=>gate.promise;
    try {
      await Promise.all([
        p.waitForRequest(r=>r.method()==='POST' && r.postDataJSON()?.action==='ask_cova'),
        button(chat,'Send message').click(),
      ]);
      await button(chat,'Open full chat').click();
      await p.locator(full).waitFor();
    } finally { gate.resolve(); }
    await p.locator('[data-cova-answer]').nth(1).waitFor();
    assert.deepEqual(s.asks.map(q=>q.conversation.message),['Review my results',draft]);
    assert.equal(s.asks[1].conversation.history[0].content,'Review my results');
    assert(s.asks.every(q=>q.account==='local' && q.range==='all' && q.owner===owner));
    await riskDesk(p);
    await openQuick(p);
    const visible=await chat.innerText();
    assert(visible.includes(draft) && !visible.includes('Review my results'),'quick view shows only the latest exchange');
    await button(chat,'Open full chat').click();
    await button(p,'New conversation').click();
    await p.locator('[data-orb-home]').waitFor();
    assert.equal(await p.locator(active).count(),0);
    assert.equal(await p.locator('[data-cova-answer]').count(),0);
    assert.deepEqual([s.contexts.length,s.asks.length],[2,2]);
  });

  await run('a dispatched answer follows the trader to Journal without opening the dropdown',async open=>{
    const s=await open('allowed',{answered:true,briefReply:true,height:900}),p=s.page;
    await p.locator(full).waitFor();
    await settled(p);
    await p.emulateMedia({reducedMotion:'no-preference'});
    const gate=Promise.withResolvers();
    s.beforeAnswer=()=>gate.promise;
    try {
      await Promise.all([
        p.waitForRequest(r=>r.method()==='POST' && r.postDataJSON()?.action==='ask_cova'),
        button(p,'Review my results').click(),
      ]);
      await button(p.locator('.cm-top nav'),'Journal').click();
      await p.locator('.jw-month').waitFor();
      await p.locator(toggle).waitFor();
    } finally { gate.resolve(); }
    await p.locator(toggle+' [data-orb-state="success"]').waitFor();
    assert.equal(await p.locator(quick).count(),0);
    const chat=await openQuick(p);
    assert((await chat.innerText()).includes(s.reply.answer));
    await p.screenshot({path:path.join(out,'journal-quick-1440.png'),animations:'disabled'});
    await button(p.locator('.cm-top nav'),'Insights').click();
    await p.waitForURL(/#coach$/);
    await chat.waitFor({state:'detached'});
    await p.locator(toggle).waitFor();
    assert.deepEqual([s.contexts.length,s.asks.length],[1,1]);
  });

  await run('opening full chat alone unlocks quick chat, changing accounts locks it',async open=>{
    const s=await open('allowed',{answered:true,briefReply:true}),p=s.page;
    await p.locator(full).waitFor();
    await riskDesk(p);
    const chat=await openQuick(p);
    await chat.locator('textarea').fill('How did I finish?');
    await button(chat,'Send message').click();
    await chat.getByText(/Your sample trade/).first().waitFor();
    await p.keyboard.press('Escape');
    await chooseAccount(p,'all');
    await p.locator(toggle).waitFor({state:'detached'});
    assert.equal(await p.locator([quick,active].join(',')).count(),0);
    await openFull(p);
    assert.equal(await p.locator('[data-cova-answer]').count(),0);
    assert.equal(await p.locator(full+' textarea').inputValue(),'');
    assert.deepEqual([s.contexts.length,s.asks.length],[1,1]);
  });

  await run('a longer question stays intact in full chat without dispatch',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;
    await p.locator(full).waitFor();
    await riskDesk(p);
    const chat=await openQuick(p);
    const draft='Which trades did I take after my first loss? '.repeat(5);
    await chat.locator('textarea').fill(draft);
    assert(await button(chat,'Send message').isDisabled());
    await p.keyboard.press('Enter');
    await button(chat,'Open full chat').click();
    await p.locator(full+' textarea').waitFor();
    assert.equal(await p.locator(full+' textarea').inputValue(),draft);
    assert.deepEqual([s.contexts,s.asks],[[],[]]);
  });

  await run('signing out revokes an open quick chat synchronously',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;
    await p.locator(full).waitFor();
    await riskDesk(p);
    const chat=await openQuick(p);
    await chat.locator('textarea').fill('Draft on the old account');
    const disconnected=await chat.evaluate(el=>{
      const form=el.querySelector('form');
      window.__qaChange(null,'');
      form.requestSubmit();
      return !el.isConnected;
    });
    assert(disconnected);
    await p.locator(toggle).waitFor({state:'detached'});
    assert.deepEqual([s.contexts,s.asks],[[],[]]);
  });
}
