import assert from 'node:assert/strict';
import path from 'node:path';
// Browser fixture for member metadata. All non-fixture origins remain blocked.
// This exercises the product account repository over fetch, not the demo adapter.
export function fixture(first,second) {
 const members=new Map([[first,{untouched:17}],[second,{untouched:23,cova_covee_color:'rose'}]]);
 const log=[];
 async function request(route,state){
   const req=route.request(),headers=req.headers();const id=({'Bearer synthetic-initial':first,'Bearer synthetic-second':second})[headers.authorization];
   const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type,apikey','access-control-allow-methods':'PUT,GET,OPTIONS','cache-control':'no-store'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
   if(!id||headers.apikey!=='synthetic-only')return route.fulfill({status:401,headers:cors});
   log.push([id,req.method()]);const row=members.get(id);
   if(req.method()==='PUT'){
    const patch=req.postDataJSON();assert.deepEqual(Object.keys(patch),['data']);assert.deepEqual(Object.keys(patch.data),['cova_covee_color']);
    if(state.failWrite)return route.fulfill({status:503,headers:cors});
    if(state.holdWrite)await new Promise(resolve=>state.held.push(async()=>resolve()));
    Object.assign(row,patch.data);
   } else {assert.equal(req.method(),'GET');if(state.failLoad)return route.fulfill({status:503,headers:cors})}
   return route.fulfill({headers:cors,json:{id,user_metadata:row}}).catch(()=>{});
 }
 const color=(p)=>p.locator('.covee-face svg > path').first().evaluate(el=>getComputedStyle(el).fill);
 const ready=(p)=>p.waitForFunction(()=>document.querySelector('[aria-label="Change Covee color"]')?.getAttribute('data-status')==='ready');
 const fill=(p,target)=>p.waitForFunction(target=>{const e=document.querySelector('.covee-face svg > path');return e&&getComputedStyle(e).fill===target},target);
 const btn=(p,name)=>p.getByRole('button',{name,exact:true});const openPicker=p=>btn(p,'Change Covee color').click();
 const sky='rgb(112, 217, 255)',mint='rgb(112, 230, 184)',rose='rgb(255, 162, 197)';
 return {request,async run({run,out,change}){
   await run('choose a color through full signed-in route',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;await ready(p);assert.equal(await color(p),sky);await p.locator('textarea[aria-label="Message Covee"]').fill('Keep my draft');await openPicker(p);await btn(p,'Mint').click();await p.getByText('Saved',{exact:true}).waitFor();await fill(p,mint);assert.equal(members.get(first).untouched,17);assert.equal(members.get(first).cova_covee_color,'mint');assert.deepEqual(log.slice(-2),[[first,'PUT'],[first,'GET']]);assert.equal(s.asks.length,0);assert.equal(await p.locator('.ask-cova-composer textarea').inputValue(),'Keep my draft');await p.screenshot({path:path.join(out,'desktop-picker.png')});await p.keyboard.press('Escape');await p.getByLabel('Review range').selectOption('week');await fill(p,mint);await p.reload();await ready(p);await fill(p,mint);assert.equal(s.asks.length,0);
   });
   await run('same customer in new phone context',async open=>{const s=await open('allowed',{answered:true,width:390}),p=s.page;await ready(p);await fill(p,mint);await btn(p,'Change Covee color').tap();await p.screenshot({path:path.join(out,'phone-picker.png')});await btn(p,'Review my results').tap();await p.locator('[data-cova-answer]').first().waitFor();await fill(p,mint);await btn(p,'Change Covee color').tap();await btn(p,'Peach').tap();await p.getByText('Saved',{exact:true}).waitFor();assert.equal(members.get(first).cova_covee_color,'peach');assert.equal(s.asks.length,1);await p.screenshot({path:path.join(out,'phone-chat.png')});});
   await run('unrelated customer and rejected save',async open=>{const s=await open('allowed',{member:second,answered:true}),p=s.page;await ready(p);await fill(p,rose);s.failWrite=true;await openPicker(p);await btn(p,'Mint').click();await p.locator('.covee-colors [role=alert]').waitFor();await fill(p,rose);assert.equal(members.get(second).cova_covee_color,'rose');assert.equal(members.get(first).cova_covee_color,'peach');assert.equal(await p.getByText('Saved',{exact:true}).count(),0);await p.screenshot({path:path.join(out,'rejected.png')});s.failWrite=false;await btn(p,'Mint').click();await p.getByText('Saved',{exact:true}).waitFor();await fill(p,mint);assert.equal(members.get(first).cova_covee_color,'peach');});
   await run('read failure recoverable, no auto-write',async open=>{const s=await open('allowed',{answered:true}),p=s.page;await ready(p);const count=log.filter(v=>v[1]==='PUT').length;s.failLoad=true;await p.reload();await openPicker(p);await btn(p,'Retry').waitFor();s.failLoad=false;await btn(p,'Retry').click();await ready(p);assert.equal(log.filter(v=>v[1]==='PUT').length,count);await fill(p,'rgb(255, 156, 114)')});
   await run('mounted narrow phone, all six swatches and disclosure clearance',async open=>{
    const s=await open('allowed',{answered:true,width:320}),p=s.page;await ready(p);await p.setViewportSize({width:320,height:568});await p.waitForTimeout(280);
    await btn(p,'Change Covee color').tap();await btn(p,'Sky').waitFor();await p.waitForTimeout(200);
    const check=await p.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),face=r('.covee-face svg'),menu=r('.covee-colors');const taps=[...document.querySelectorAll('.covee-swatches button')];return {good:taps.every(el=>{const b=el.getBoundingClientRect();return b.width>=44&&b.height>=44&&el.contains(document.elementFromPoint(b.x+22,b.y+22))}),count:taps.length,clear:face.bottom<menu.top||menu.bottom<face.top,fit:menu.bottom<=innerHeight&&menu.left>=0&&menu.right<=innerWidth}});assert.deepEqual(check,{good:true,count:6,clear:true,fit:true});
    await p.screenshot({path:path.join(out,'small-phone.png')});await btn(p,'Pearl').tap();await p.getByText('Saved',{exact:true}).waitFor();await fill(p,'rgb(235, 239, 245)');assert.deepEqual(log.slice(-2),[[first,'PUT'],[first,'GET']]);await btn(p,'Peach').tap();await p.getByText('Saved',{exact:true}).waitFor();await fill(p,'rgb(255, 156, 114)');assert.equal(s.asks.length,0);
   });
   await run('mounted focus, preview never writes, normal motion in the corner',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;await ready(p);const before=log.length;
    await p.emulateMedia({reducedMotion:'no-preference'});await openPicker(p);const paint=btn(p,'Change Covee color');
    const outline=el=>el.evaluate(e=>{const g=getComputedStyle(e);return [g.outlineStyle==='none'?'none':g.outlineWidth,g.boxShadow,g.borderTopWidth]});assert.deepEqual(await outline(paint),['none','none','0px']);await btn(p,'Rose').hover();await fill(p,rose);assert.equal(log.length,before);await p.keyboard.press('Escape');await fill(p,'rgb(255, 156, 114)');
    await p.keyboard.press('Tab');await p.keyboard.press('Shift+Tab');assert(await paint.evaluate(e=>e===document.activeElement));assert.deepEqual(await outline(paint),['2px','none','0px']);await p.keyboard.press('Enter');await p.keyboard.press('ArrowRight');assert.deepEqual(await outline(btn(p,'Rose')),['2px','none','0px']);await p.keyboard.press('Escape');assert.equal(log.length,before);
    await btn(p,'Review my results').click();await p.waitForSelector('[data-cova-answer]');await p.waitForTimeout(920);const look=async(x,y)=>{await p.mouse.move(x,y,{steps:5});await p.waitForTimeout(275);return p.locator('.covee-gaze').evaluate(e=>{const m=new DOMMatrixReadOnly(getComputedStyle(e).transform);return [m.e,m.f]})};
    // The dock now sits in the toolbar. Aim above and just left of its center
    // so the upward gaze still has enough vertical travel near the top edge.
    const dock=await p.locator('[data-covee-dock]').boundingBox();
    const left=await look(dock.x+dock.width/2-20,1),right=await look(1400,960);
    assert(left[0]<-1&&left[1]<-3&&right[0]>4&&right[1]>2,JSON.stringify({dock,left,right}));
    await p.screenshot({path:path.join(out,'corner.png')});await openPicker(p);await btn(p,'Honey').hover();await fill(p,'rgb(255, 218, 117)');await p.keyboard.press('Escape');await fill(p,'rgb(255, 156, 114)');assert.equal(log.length,before);assert.equal(s.asks.length,1);
   });
   await run('logout resets the face and same-owner replacement restores the account choice',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;await ready(p);await fill(p,'rgb(255, 156, 114)');await openPicker(p);
    await change(s,first,'synthetic-initial');await ready(p);await fill(p,'rgb(255, 156, 114)');await change(s,null,'');await p.locator('.covee-face').waitFor({state:'detached'});assert.equal(await p.locator('.covee-colors').count(),0);assert.equal(s.asks.length,0);
   });
   await run('unadopted session cannot write, even with same user id',async open=>{
    const s=await open('allowed',{answered:true}),p=s.page;await ready(p);await openPicker(p);
    const start=log.length;await p.evaluate(()=>{ window.__qaSession={...window.__qaSession,access_token:'synthetic-second'}; });
    await btn(p,'Honey').click();await p.locator('.covee-colors [role=alert]').waitFor();assert.deepEqual(log.slice(start),[]);assert.equal(members.get(second).cova_covee_color,'mint');
   });
   await run('no retained action after login switch',async open=>{const s=await open('allowed',{answered:true}),p=s.page;await ready(p);await openPicker(p);const count=log.length;s.current=second;s.mode='denied';await p.evaluate(id=>{const target=document.querySelector('.covee-colors button[aria-label="Sky"]');if(!target||target.disabled)throw Error('missing retained target');window.__qaChange(id,'synthetic-second');target.click()},second);await p.waitForTimeout(300);assert(!log.slice(count).some(x=>x[1]==='PUT'));assert.equal(await p.locator('.covee-colors').count(),0)});
   await run('late write cannot target a successor',async open=>{const s=await open('allowed',{answered:true}),p=s.page;await ready(p);await openPicker(p);s.holdWrite=true;const previous=members.get(second).cova_covee_color;await btn(p,'Sky').click();for(let i=0;i<40&&!s.held.length;i++)await p.waitForTimeout(25);assert.equal(s.held.length,1);assert.equal(await btn(p,'Mint').isEnabled(),false);await btn(p,'Mint').evaluate(b=>b.click());assert.equal(s.held.length,1);s.mode='denied';await change(s,second,'synthetic-second');await s.held.shift()();await p.waitForTimeout(250);assert.equal(members.get(second).cova_covee_color,previous);assert.equal(await p.locator('.covee-colors').count(),0);assert.equal(s.asks.length,0)});
 }};
}
