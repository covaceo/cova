import assert from 'node:assert/strict';

// Shared with offline QA: inspect the computed, composited glyph and actual button hit surfaces,
// not source selectors or Playwright's visibility predicate (which treats opacity:0 as visible).
export async function probeRecentActions(page,{touch=false}={}) {
  const rows=page.locator('#cova-history .ask-recent-row');assert.equal(await rows.count(),2);
  const state=()=>rows.evaluateAll(nodes=>nodes.map(row=>[...row.querySelectorAll('.ask-recent-open,.ask-recent-delete,.ask-recent-edit')].map(button=>{
    const svg=button.querySelector('svg'), s=getComputedStyle(svg), b=button.getBoundingClientRect();
    // Composite translucent hover/focus fills over the dark history popover.
    const rgba=v=>(v.match(/[\d.]+/g)||[]).map(Number);
    let opacity=1, layers=[];
    for(let el=svg;el;el=el.parentElement){const style=getComputedStyle(el);opacity*=Number(style.opacity);layers.push(rgba(style.backgroundColor));}
    const fore=rgba(s.stroke).slice(0,3);
    const back=layers.reverse().reduce((bg,[r,g,b,a=1])=>[r,g,b].map((v,i)=>a*v+(1-a)*bg[i]),[255,255,255]);
    const lum=a=>a.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
    const blended=fore.map((x,i)=>x*opacity+back[i]*(1-opacity));
    const hit=[[.5,.5],[.1,.5],[.9,.5],[.5,.1],[.5,.9]].every(([x,y])=>button.contains(document.elementFromPoint(b.x+x*b.width,b.y+y*b.height)));
    return {rect:[b.x,b.y,b.width,b.height],opacity,stroke:fore,contrast:(lum(blended)+.05)/(lum(back)+.05),hit};
  })));
  const bounds=s=>s.map(r=>r.map(b=>b.rect));
  const expectShown=(s,expected)=>s.forEach((r,i)=>{
    assert.equal(r.length,3);for(const icon of r.slice(1)) {
      if(!expected.includes(i)){assert.equal(icon.opacity,0,`idle row ${i} must hide its actions`);continue;}
      assert.ok(icon.opacity>=.5&&icon.opacity<=.8,`muted glyph opacity: ${icon.opacity}`);
      assert.ok(icon.contrast>=3,`glyph contrast: ${icon.contrast}`);assert.ok(icon.hit,'action intercepts its center and four edges');
      assert.ok(icon.rect[2]>=(touch?44:24)&&icon.rect[3]>=(touch?44:24),'usable action area');
    }
    if(expected.includes(i)){const [red,green,blue]=r[1].stroke;assert.ok(red>green+24&&red>blue+24,'trash glyph itself is red');}
  });
  if(touch){assert.equal(await page.evaluate(()=>matchMedia('(hover:none)').matches),true);const s=await state();expectShown(s,[0,1]);return s;}
  assert.equal(await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches),true);
  await page.locator('.ask-thread-head h2').hover();await page.getByRole('button',{name:'Close history',exact:true}).focus();
  const idle=await state();expectShown(idle,[]);
  await rows.nth(1).locator('.ask-recent-open').hover();const hover=await state();expectShown(hover,[1]);assert.deepEqual(bounds(hover),bounds(idle),'row hover cannot move or resize any target');
  await page.keyboard.press('Tab');assert.equal(await rows.nth(0).locator('.ask-recent-open').evaluate(e=>e===document.activeElement),true);
  expectShown(await state(),[0]);await page.keyboard.press('Tab');await page.keyboard.press('Tab');
  assert.equal(await rows.nth(0).locator('.ask-recent-edit').evaluate(e=>e===document.activeElement),true);expectShown(await state(),[0]);
  await page.keyboard.press('Enter');const field=page.getByRole('textbox',{name:'Conversation title',exact:true});assert.equal(await field.evaluate(e=>e===document.activeElement),true);await field.press('Escape');
  await rows.nth(1).locator('.ask-recent-delete').hover();expectShown(await state(),[1]);
  console.log('PASS: stable row targets, exclusive mouse and keyboard reveal, real focus/Enter/Escape, muted glyph opacity and contrast',JSON.stringify(hover[1].slice(1)));
  return hover;
}

export async function recentTitleCases({browser,site,isolate,send,waitReply,history,open,reveal}) {
  const c=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce',serviceWorkers:'block'});
  try {
    await isolate(c);
    const p=await c.newPage();p.setDefaultTimeout(4500);await p.goto(site);
    const original='How did the morning go?',label='Morning review';
    await send(p,original);await waitReply(p);
    const store=()=>p.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.includes('ask-transcripts')))));
    const before=await store();
    assert.equal(Object.hasOwn(before.threads[0],'title'),false,'legacy untitled entry');
    await reveal(p);const row=history(p).locator('.ask-recent-row');await row.hover();
    const edit=history(p).getByRole('button',{name:'Rename conversation: '+original,exact:true});
    assert.equal(await edit.count(),1,'a recent has its own rename action');
    await edit.click();const input=history(p).getByRole('textbox',{name:'Conversation title',exact:true});
    assert.equal(await input.inputValue(),original);await input.fill(label);await input.press('Enter');
    await history(p).getByRole('button',{name:'Open conversation: '+label,exact:true}).waitFor();
    assert.equal(await p.locator('.ask-thread-head h2').innerText(),label);
    assert.match(await p.locator('.ask-cova-question').innerText(),/How did the morning go\?/);
    assert.deepEqual(await store(),{...before,threads:[{...before.threads[0],title:label}]},'rename only writes title metadata');
    assert.equal(await p.evaluate(()=>window.calls.length),1,'rename never dispatches');
    await p.reload();await open(p,label);
    assert.equal(await p.locator('[data-cova-restored]').count(),1);assert.equal(await p.locator('[data-cova-evidence],[data-cova-reply]').count(),0);
    await send(p,'Fresh question');await waitReply(p);
    const args=await p.evaluate(()=>window.calls[0]);assert.deepEqual(args.conversation,{message:'Fresh question',history:[{role:'user',content:original},{role:'assistant',content:'MODEL-ONLY-1'}]});
    assert.equal(args.previousSnapshotDigest,undefined);assert.ok(!JSON.stringify(args).includes(label));
    console.log('PASS: active rename survives reload without rewriting first exchange, dispatching, supplying the title as history or providing evidence.');

    const action=(page,title,verb)=>history(page).getByRole('button',{name:`${verb} conversation: ${title}`,exact:true});
    const begin=async(page,title)=>{await reveal(page);await action(page,title,'Open').hover();await action(page,title,'Rename').click();return history(page).getByRole('textbox',{name:'Conversation title',exact:true});};
    const second='A separate question';await p.getByRole('button',{name:'New conversation',exact:true}).click();await send(p,second);await waitReply(p);
    const composer=p.getByRole('textbox',{name:'Message Covee',exact:true});await composer.fill('Unsent draft');
    const beforeInactive=await store();const renamed='Early session';const field=await begin(p,label);
    for(const invalid of ['  ','api_key=PrivateSyntheticSentinel','wrong\u202etext']) {
      await field.fill(invalid);await field.press('Enter');await history(p).getByRole('alert').waitFor();assert.deepEqual(await store(),beforeInactive);
    }
    await field.fill(renamed);await field.press('Escape');assert.deepEqual(await store(),beforeInactive);assert.equal(await action(p,label,'Rename').evaluate(e=>e===document.activeElement),true);
    await (await begin(p,label)).fill(renamed);await history(p).getByRole('button',{name:'Save title',exact:true}).click();await action(p,renamed,'Open').waitFor();
    assert.equal(await composer.inputValue(),'Unsent draft');assert.equal(await p.locator('.ask-thread-head h2').innerText(),second);
    assert.deepEqual((await store()).threads,beforeInactive.threads.map(t=>t.title===label?{...t,title:renamed}:t));
    const other=await c.newPage();other.setDefaultTimeout(4500);await other.goto(site);await open(other,second);
    // Browser notifications can lag behind persistence. The stale tab must check disk on both
    // its pending reply and its already-open editor's explicit Save, not just on storage events.
    await p.evaluate(()=>{window.hold=true;});await send(p,'A held follow-up');await p.waitForFunction(()=>!!window.release);
    await p.evaluate(()=>{window.blockEvents=e=>e.stopImmediatePropagation();window.addEventListener('storage',window.blockEvents,true);window.addEventListener('focus',window.blockEvents,true);});
    await reveal(p);await action(p,second,'Open').hover();await action(p,second,'Rename').click();await input.fill('Obsolete edit');
    const winner='Synchronized title';await (await begin(other,second)).fill(winner);await history(other).getByRole('button',{name:'Save title',exact:true}).click();await action(other,winner,'Open').waitFor();
    await p.evaluate(()=>{window.hold=false;window.release();});await p.waitForFunction(()=>document.querySelectorAll('[data-cova-answer]').length===2);
    assert.equal((await store()).threads[0].title,winner,'stale turn writer preserves title even before notification');
    await input.press('Enter');assert.equal((await store()).threads[0].title,winner,'stale explicit edit must not overwrite a newer title');
    await p.evaluate(()=>{window.removeEventListener('storage',window.blockEvents,true);window.removeEventListener('focus',window.blockEvents,true);window.dispatchEvent(new Event('focus'));});
    await action(p,winner,'Open').waitFor();assert.equal(await p.locator('.ask-thread-head h2').innerText(),winner);
    await action(p,winner,'Rename').click();await input.press('Enter');
    assert.equal((await store()).threads[0].title,winner,'pressing the pencil twice must not re-arm the unchanged stale draft');
    if(await input.isVisible())await input.press('Escape');
    await (await begin(other,winner)).fill('Another title');await history(other).getByRole('button',{name:'Save title',exact:true}).click();
    await action(p,'Another title','Open').waitFor();assert.equal(await p.locator('.ask-thread-head h2').innerText(),'Another title');
    assert.deepEqual(await p.evaluate(()=>window.calls.at(-1).conversation.history),[{role:'user',content:second},{role:'assistant',content:'MODEL-ONLY-2'}]);
    await other.close();console.log('PASS: inactive rename preserves selection/draft/order, sensitive and blank titles rejected, stale saves and stale turn writes preserve sibling rename, live header synchronizes.');
    await probeRecentActions(p);

    // A retained submit callback (not a detached .click()) exercises the same-task identity guard.
    const retain=async()=>p.locator('.ask-recent-editor').evaluate(form=>{
      const onSubmit=form[Object.keys(form).find(k=>k.startsWith('__reactProps$'))].onSubmit;
      window.submitRetained=()=>onSubmit({preventDefault(){},currentTarget:form});
    });
    const snapshot=()=>p.evaluate(()=>({...localStorage}));
    await (await begin(p,renamed)).fill('Saved by deliberate submit');await retain();await p.evaluate(()=>window.submitRetained());
    const alternate='Saved by deliberate submit';await action(p,alternate,'Open').waitFor();
    const safe=await snapshot();
    for(const revoke of ['cancel','deletePrompt','range','account','owner','saved']) {
      await (await begin(p,alternate)).fill('Must not be applied');await retain();
      await p.evaluate(revoke=>{
        if(revoke==='cancel')document.querySelector('.ask-recent-editor button[type=button]').click();
        if(revoke==='deletePrompt')document.querySelector('.ask-recent-delete').click();
        if(revoke==='range')window.show({range:'today'});
        if(revoke==='account')window.show({account:'another-account'});
        if(revoke==='owner'){window.liveOwner='22222222-2222-4222-8222-222222222222';window.show({ownerId:window.liveOwner});}
        if(revoke==='saved')window.saved=false;
        window.submitRetained();
      },revoke);
      assert.deepEqual(await snapshot(),safe,`old editor cannot write on ${revoke}`);
      if(['range','account','owner','saved'].includes(revoke))assert.equal(await p.locator('#cova-history .ask-recent-open').count(),0,`no title leaks on ${revoke}`);
      await p.evaluate(()=>{window.leave();window.saved=true;window.liveOwner='11111111-1111-4111-8111-111111111111';window.show({range:'all',account:'local',ownerId:window.liveOwner});});
      await reveal(p);await action(p,alternate,'Open').waitFor();
    }
    // Rejected and failed writes never convert unrelated existing rows into a clean slate.
    const key=Object.keys(safe).find(k=>k.includes('ask-transcripts'));const saved=JSON.parse(safe[key]);
    await (await begin(p,alternate)).fill('A writing failure');
    await p.evaluate(()=>{window.put=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('synthetic quota');};});
    await input.press('Enter');await history(p).getByRole('alert').waitFor();assert.deepEqual(await snapshot(),safe);
    await p.evaluate(()=>{Storage.prototype.setItem=window.put;});await input.press('Escape');
    for(const invalid of ['api_key=PrivateSyntheticSentinel','x'.repeat(81),'bad\u202etext',null,{}]) {
      const invalidRaw=JSON.stringify({...saved,threads:saved.threads.map((t,i)=>i?t:{...t,title:invalid})});
      await p.evaluate(([key,value])=>{window.leave();localStorage.setItem(key,value);window.show();},[key,invalidRaw]);
      await p.evaluate(()=>new Promise(r=>setTimeout(r,0)));
      assert.equal(await p.locator('#cova-history .ask-recent-open').count(),0,'malformed titled envelope fails closed');assert.equal((await snapshot())[key],invalidRaw);
    }
    console.log('PASS: retained form positive control and same-task Cancel/delete/scope/authority revocation, failed write, invalid cache title bounds/shape/filter.');
  } finally {await c.close();}

  const phone=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
  try {
    await isolate(phone);const p=await phone.newPage();p.setDefaultTimeout(4500);await p.goto(site);
    await send(p,'First phone question');await waitReply(p);await p.getByRole('button',{name:'New conversation',exact:true}).tap();
    await send(p,'Second phone question');await waitReply(p);const draft=p.getByRole('textbox',{name:'Message Covee',exact:true});await draft.fill('Phone draft');
    await p.getByRole('button',{name:'Conversation history',exact:true}).tap();await probeRecentActions(p,{touch:true});
    const current=history(p).locator('.ask-recent-row').filter({has:p.locator('.ask-recent-open[aria-current]')});
    const inactive=history(p).locator('.ask-recent-row').filter({has:p.locator('.ask-recent-open:not([aria-current])')});
    const label='<b>Session review</b>';
    for(const row of [inactive,current]) {
      await row.locator('.ask-recent-edit').tap();await row.getByRole('textbox',{name:'Conversation title',exact:true}).fill(label);
      await row.getByRole('button',{name:'Save title',exact:true}).tap();await row.locator('.ask-recent-editor').waitFor({state:'detached'});assert.equal(await row.locator('.ask-recent-open').innerText(),label);
      assert.equal(await row.locator('.ask-recent-open b').count(),0,'a title is plain text');
    }
    const store=()=>p.evaluate(()=>{const key=Object.keys(localStorage).find(k=>k.includes('ask-transcripts'));return key?JSON.parse(localStorage.getItem(key)).threads:[];});
    const before=await store();assert.equal(before.length,2);assert.deepEqual(before.map(t=>[t.title,t.turns[0].question]),[[label,'Second phone question'],[label,'First phone question']]);
    for(const row of [inactive,current]){
      await row.locator('.ask-recent-delete').tap();await row.getByRole('button',{name:'Cancel',exact:true}).tap();assert.equal(await row.locator('.ask-recent-open').innerText(),label);
      await row.locator('.ask-recent-delete').tap();await row.getByRole('button',{name:'Confirm delete',exact:true}).tap();await row.waitFor({state:'detached'});
      if(row===inactive){assert.deepEqual(await store(),[before[0]]);assert.equal(await draft.inputValue(),'Phone draft');assert.match(await p.locator('.ask-cova-question').innerText(),/Second phone question/);}
    }
    assert.deepEqual(await store(),[]);await p.reload();await p.getByRole('button',{name:'Conversation history',exact:true}).tap();assert.equal(await history(p).locator('.ask-recent-row').count(),0);
    console.log('PASS: touch-discoverable 44px actions, literal duplicate titles, independent active/inactive rename, Cancel and confirmed delete by ID, reload.');
  } finally {await phone.close();}
}
