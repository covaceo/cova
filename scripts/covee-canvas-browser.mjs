// Full App + canonical CSS + isolated account. Run: node scripts/covee-look-mounted.mjs --inbox-layout
import assert from 'node:assert/strict';
import path from 'node:path';
import {writeFileSync} from 'node:fs';

const cases = [[1440,900],[768,1024],[390,844],[320,568],[2492,1336]];
const midX = r => r.x + r.width / 2;
// The mascot and image both have clear space. Measure the painted mark and
// wordmark instead of the nominal renderer boxes, excluding the mobile menu.
async function brandInk(p) {
  const {clip,cut}=await p.locator('.cm-brand-block').evaluate(el=>{
    const mark=el.querySelector('[data-covee-dock]').getBoundingClientRect();
    const word=[...el.querySelectorAll('img')].find(img=>img.checkVisibility()).getBoundingClientRect();
    const r=el.getBoundingClientRect();
    return {clip:{x:mark.left,y:r.top,width:word.right-mark.left,height:r.height},
      cut:{start:Math.floor(word.left-mark.left),end:Math.ceil(word.right-mark.left)}};
  });
  const img=await p.screenshot({clip,scale:'css'});
  return p.evaluate(async ({b64,cut})=>{
    const image=new Image(); image.src='data:image/png;base64,'+b64; await image.decode();
    const c=document.createElement('canvas'); c.width=image.width;c.height=image.height;
    const g=c.getContext('2d');g.drawImage(image,0,0);const {data}=g.getImageData(0,0,c.width,c.height);
    const bounds=(x0,x1,ink)=>{let left=c.width,right=-1,top=c.height,bottom=-1;
      for(let y=1;y<c.height-2;y++) for(let x=Math.max(0,x0);x<Math.min(c.width,x1);x++){
        const i=(y*c.width+x)*4;if(ink(data[i],data[i+1],data[i+2])){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}}
      return {left,right,height:bottom-top+1,center:(top+bottom)/2};};
    const orb=bounds(0,cut.start,(r,g,b)=>Math.max(r,g,b)>63),word=bounds(cut.start,cut.end+1,(r,g,b)=>Math.min(r,g,b)>145);
    return {orb,word,ratio:orb.height/word.height,gap:word.left-orb.right-1};
  },{b64:img.toString('base64'),cut});
}
export async function runInboxLayoutChecks({run,out}) {
  for (const [width,height] of cases) await run(`inbox composition and typing at ${width}x${height}`, async open => {
    const s=await open('allowed',{width,answered:true}), p=s.page;
    const mobile=width<700, errors=[], data={width,height};
    const check=(ok,message)=>{if(!ok) errors.push(message);};
    const save=()=>writeFileSync(path.join(out,`layout-${width}.json`),JSON.stringify({...data,errors},null,2));
    const photo=stage=>p.screenshot({path:path.join(out,`${width}-${stage}.png`)});
    const measure=()=>p.evaluate(()=>{
      const rect=q=>document.querySelector(q)?.getBoundingClientRect().toJSON()??null;
      const size=q=>parseFloat(getComputedStyle(document.querySelector(q)).fontSize);
      return {root:rect('[data-ask-cova]'), pane:rect('.ask-inbox-main'), rail:rect('.ask-inbox-bar'), dock:rect('[data-covee-dock]'), home:rect('[data-orb-home]'), orb:rect('[data-orb-renderer]'), greeting:rect('.ask-cova-stage .ask-cova-state'), form:rect('.ask-cova-composer'),
        scroll:rect('.ask-cova-scroll'),question:rect('.ask-cova-question'),reply:rect('[data-cova-reply]'),typing:rect('[data-cova-processing]'),
        historySize:size('.ask-inbox-history h3'), recentSize:document.querySelector('.ask-inbox-history button')?size('.ask-inbox-history button'):null,
        greetingSize:document.querySelector('.ask-cova-stage .ask-cova-state')?size('.ask-cova-stage .ask-cova-state'):null, questionSize:document.querySelector('.ask-cova-question')?size('.ask-cova-question'):null,
        answer:rect('[data-cova-answer]'), privacy:rect('.ask-cova-privacy summary'), prompts:rect('.ask-cova-questions'), promptBoxes:[...document.querySelectorAll('.ask-cova-questions button')].map(el=>el.getBoundingClientRect().toJSON()),
        bodySize:document.querySelector('[data-cova-answer]')?size('[data-cova-answer]'):null,overflow:document.documentElement.scrollWidth-innerWidth,view:innerWidth};
    });
    await p.setViewportSize({width,height});
    const composer=p.getByRole('textbox',{name:'Message Covee',exact:true});
    await composer.waitFor(); await p.locator('[data-toast-kind="sign-in"]').waitFor({state:'hidden'});
    await p.emulateMedia({reducedMotion:'no-preference'}); await p.evaluate(()=>document.fonts.ready);
    await p.waitForFunction(()=>{const a=document.querySelector('[data-orb-home]')?.getBoundingClientRect(),b=document.querySelector('[data-orb-renderer]')?.getBoundingClientRect();return a&&b&&a.width>0&&Math.abs(a.left-b.left)<1&&Math.abs(a.top-b.top)<1;});
    const a=data.empty=await measure(); await photo('empty');
    check(await p.locator('.cm-top .cm-ask[aria-current="page"]').isVisible(),'Covee identified by the selected navigation item');
    const promptsFit=m=>m.promptBoxes.every(r=>r.left>=m.prompts.left-1 && r.right<=m.prompts.right+1);
    check(promptsFit(a),'all three suggested questions fit without horizontal clipping');
    const header=await p.locator('.cm-inner').boundingBox();
    check(Math.abs(a.rail.x-header.x)<=1 && Math.abs(a.rail.width-header.width)<=1,'chat title and tools use the header gutters');
    check(a.overflow===0 && a.view===width,'workspace must not overflow the viewport');
    check(a.root.bottom<=height+1 && a.root.bottom>height-(mobile?60:40),'inbox fills available height');
    check(Math.abs(midX(a.pane)-midX(a.form))<2 && Math.abs(midX(a.form)-midX(a.greeting))<2 && Math.abs(midX(a.form)-midX(a.orb))<2,'orb, greeting, composer centered in conversation pane');
    const centeredPrompts=m=>Math.abs((m.promptBoxes[0].left+m.promptBoxes.at(-1).right)/2-midX(m.form))<2 && m.prompts.bottom<=m.form.top && m.form.top-m.prompts.bottom<=12;
    check(a.greeting.bottom<=a.prompts.top && a.prompts.top-a.greeting.bottom<=27 && centeredPrompts(a),'centered starters directly above the empty composer');
    const hit=async el=>mobile ? el.tap() : el.click();
    await hit(composer);
    const inspectFocus=async el=>{
      const value=await el.evaluate(e=>{const s=getComputedStyle(e);return [e.matches(':focus-visible'),s.outlineStyle,s.outlineWidth,s.boxShadow,s.outlineColor,s.borderColor]});
      (data.focus??=[]).push([el.toString(),...value]);
      // Chromium may report the default medium width even when outline-style is none.
      return [value[0],value[1]==='none'?'0px':value[2],value[3],value[4]];
    };
    check((await inspectFocus(composer)).slice(1,3).join(',')==='0px,none','pointer editing has no inner halo');
    await composer.fill('Draft');
    const send=p.getByRole('button',{name:'Send message'});
    // The editable scope pickers can now sit between the message and Send.
    for(let i=0;i<3 && !await send.evaluate(el=>el===document.activeElement);i++) await p.keyboard.press('Tab');
    check((await inspectFocus(send)).join(',')==='true,2px,none,rgb(219, 221, 226)','send gets its own keyboard outline');
    await p.keyboard.press('Shift+Tab');
    if(await composer.evaluate(e=>e!==document.activeElement))await composer.focus();
    await p.waitForTimeout(200);const focus=await composer.evaluate(e=>{const s=getComputedStyle(e),f=getComputedStyle(e.form);return {focused:e.matches(':focus-visible'),width:s.outlineWidth,shadow:s.boxShadow,outer:f.borderColor,outerShadow:f.boxShadow};});
    check(focus.focused && focus.width==='0px' && focus.shadow==='none' && focus.outer==='rgb(163, 164, 172)' && focus.outerShadow==='none','single neutral outer editing edge');
    // Suggested questions moved from below to above the field. Their top is now
    // the original block's top; the field must follow by precisely one prompt row.
    check(a.prompts.top>height*.30 && a.prompts.top<height*(mobile?.68:.53),'empty composer group near vertical center, not docked');
    check(a.home.width>=56 && a.home.width<=184 && a.home.bottom<=a.greeting.top+1,'single restrained hero orb above greeting');
    check(a.greetingSize>=22 && a.greetingSize<=32,'greeting typography');
    check(await p.locator('.ask-inbox-bar').getByText('Covee',{exact:true}).evaluateAll(els=>els.every(e=>e.getBoundingClientRect().width<=1)),'no duplicate visible Covee heading');
    check(await p.locator('#cova-history .ask-recent-row').count()===0 && await p.locator('#cova-history .ask-recent-open').count()===0,'no seeded history');
    const style=await p.evaluate(()=>({starter: getComputedStyle(document.querySelector('.ask-cova-questions button')).font,send:getComputedStyle(document.querySelector('.ask-cova-composer button[type="submit"]')).borderRadius,chevron:getComputedStyle(document.querySelector('.ask-cova-privacy summary'),'::after').content}));
    check(style.starter.includes('Manrope') && parseFloat(style.starter.match(/[0-9.]+px/)[0])>=13 && style.send==='50%' && style.chevron==='none',`prompt and button cascade: ${JSON.stringify(style)}`);
    if(!mobile){
      check(a.form.width>=Math.min(760,width-88) && a.form.width<=800 && a.form.height>=120,'expanded composer');
      check(Math.abs(midX(a.form)-width/2)<=2,'centered on the full screen');
      check(await p.getByRole('button',{name:'Conversation history'}).isVisible() && !await p.locator('#cova-history').isVisible(),'history disclosed on demand');
    }else{check(a.form.width>=width-64 && a.form.width<width,'mobile composer spans available column');check(await p.getByRole('button',{name:'Conversation history'}).isVisible(),'collapsed recents on phone');}
    const menu=p.getByRole('button',{name:/^(Toggle menu|Open workspace menu)$/});
    for(const item of [menu,p.getByLabel('Review range'),p.locator('[data-account-switcher] button').first()]) check(await item.isVisible(),'global workspace controls remain visible');
    save();
    // Hold a real deliberate send at the fixture's context boundary. No timed screenshot race.
    s.holdContext=true; const held=p.waitForRequest(r=>r.method()==='POST' && r.postDataJSON()?.action==='ask_cova_context');
    await composer.fill('Review my results'); await composer.press('Enter'); await held;
    const status=p.locator('[data-cova-processing]'); await status.waitFor(); await photo('typing');
    const dots=status.locator('[aria-hidden="true"] > i');
    const readDots=()=>dots.evaluateAll(ns=>ns.map(n=>{const st=getComputedStyle(n),r=n.getBoundingClientRect();return {name:st.animationName,delay:st.animationDelay,animated:n.getAnimations().length,width:r.width,height:r.height};}));
    const t=data.pending=await measure(), marks=data.dots=await readDots();
    check(await status.count()===1 && await status.getAttribute('role')==='status' && await status.getAttribute('aria-live')==='polite' && /^Covee is typing\.?$/.test((await status.textContent()).trim()),'one politely announced incoming typing bubble');
    check(await status.locator('.sr-only').count()===1 && !/checking (your |the )?results/i.test(await p.locator('[data-ask-cova]').innerText()),'no visible processing copy');
    check(marks.length===3 && new Set(marks.map(d=>d.delay)).size===3 && marks.every(d=>d.name!=='none'&&d.animated>0&&d.width>=4&&d.height>=4),'exactly three painted and staggered animated dots');
    check(t.typing.width<82 && t.typing.height>=26 && t.typing.top>=t.question.bottom && Math.abs(t.typing.x-t.form.x)<4,'incoming bubble left-aligned beneath question');
    await p.emulateMedia({reducedMotion:'reduce'});
    const reduced=await readDots();check(reduced.length===3 && reduced.every(d=>d.name==='none'&&d.animated===0 && d.width>=4),'reduced motion: three static dots');
    data.waitingInk=await brandInk(p);
    s.releaseContext(); const reply=p.locator('[data-cova-answer]').first(); await reply.waitFor();const b=data.answered=await measure();await photo('answer');
    check(await status.count()===0,'typing clears after reply');
    check(promptsFit(b)&&centeredPrompts(b),'follow-up suggestions centered above composer without clipping');
    check(b.privacy.bottom<=b.root.bottom+1,'disclosure remains visible beneath docked composer');
    check(b.question.top>=b.scroll.top-1,`full short question at native scroll (${b.question.top}, ${b.scroll.top})`);
    check(b.answer.top>=b.scroll.top-1 && b.answer.bottom<=b.scroll.bottom+1,'first answer paragraph fully readable at native scroll position');
    check(b.form.bottom>=b.root.bottom-72 && b.form.bottom<=b.root.bottom,'composer docks after send');
    check(Math.abs(b.reply.left-b.form.left)<4 && Math.abs(b.question.right-b.form.right)<4 && b.form.width<=800,'thread aligns with bounded composer column');
    check(b.bodySize>=15 && b.bodySize<=17 && b.questionSize===b.bodySize,'body and recent row typography');
    check(await p.locator('[data-orb-renderer]').count()===1 && await p.locator('.ask-cova-exchange canvas,.ask-cova-exchange img').count()===0 && Math.abs(b.orb.x-b.dock.x)<1 && Math.abs(b.orb.width-b.dock.width)<1,'single settled header orb; no reply avatar');
    await p.evaluate(()=>document.fonts.ready.then(()=>true));
    const ink=data.ink=await brandInk(p);
    check(ink.word.height>=10 && ink.orb.height>=b.dock.height*.8 && ink.orb.height<=b.dock.height+1 && Math.abs(ink.orb.center-ink.word.center)<=1 && ink.gap>=5 && ink.gap<=18,`painted Covee and Cova wordmark: ${JSON.stringify(ink)}`);
    const session=await p.context().newCDPSession(p);await session.send('DOM.enable');await session.send('CSS.enable');
    try { const {root}=await session.send('DOM.getDocument');for(const [selector,expected] of [['.ask-thread-head h2','Manrope'],['[data-cova-answer]','Manrope']]){
      const {nodeId}=await session.send('DOM.querySelector',{nodeId:root.nodeId,selector});const {fonts}=await session.send('CSS.getPlatformFontsForNode',{nodeId});
      check(fonts.some(f=>f.isCustomFont&&f.glyphCount>0&&f.familyName.includes(expected)),`real glyphs in ${selector} must use ${expected}: ${JSON.stringify(fonts)}`);
    }}finally{await session.detach();}
    const h=p.getByRole('button',{name:'Conversation history'}); await hit(h); await p.locator('#cova-history').waitFor();await photo('history');
    check((await inspectFocus(h)).slice(1,3).join(',')==='0px,none','no pointer halo on history');
    await p.keyboard.press('Escape');check(!await p.locator('#cova-history').isVisible(),'Escape closes history');
    await hit(h);await hit(p.locator('.ask-recent-edit'));const input=p.getByRole('textbox',{name:'Conversation title'});
    check((await inspectFocus(input)).slice(1,3).join(',')==='0px,none','editing one neutral border');
    await input.press('Escape');await hit(p.locator('.ask-recent-open'));await p.locator('#cova-history').waitFor({state:'hidden'});
    await hit(p.getByRole('button',{name:'New conversation',exact:true}));
    await hit(h); await hit(p.locator('.ask-recent-open').first());
    await p.locator('[data-orb-docked=true], [data-thread-active=true]').first().waitFor();
    await photo('reopened');data.reopenedInk=await brandInk(p);
    for (const current of [data.waitingInk,data.reopenedInk]) check(Math.abs(current.orb.center-current.word.center)<=1 && current.gap===ink.gap,'steady through typing, reply and restoration');
    await p.emulateMedia({forcedColors:'active'});await hit(composer);
    check(await composer.evaluate(t=>getComputedStyle(t.form).outlineWidth==='2px'),'high contrast field');
    await p.emulateMedia({forcedColors:'none'});
        check(s.asks.length===1 && s.contexts.length===1,'only explicit question dispatched');save();assert.deepEqual(errors,[]);
  });
}
