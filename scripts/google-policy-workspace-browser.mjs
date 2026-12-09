// Run via google-sign-in-browser.mjs --policy-workspace-only with the shipped source root.
import { build } from 'vite';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';


export async function policyWorkspace({browser, old, root, fixture, desktop, app, previouslySignedIn, json, html, check}) {
  // Only this blank sibling runs the candidate policy writer. The reader runs the shipped App.
  const built = await build({root, configFile:false, envDir:false, envPrefix:'OFFLINE_'+randomUUID()+'_', logLevel:'silent',
    build:{write:false, lib:{entry:resolve(root,'src/lib/stopHistoryLogin.ts'),name:'policyWriter',formats:['iife']}}});
  const code = [built].flat().flatMap(out=>out.output).find(f=>f.type === 'chunk' && f.isEntry).code;
  await fixture(browser,old,desktop,'policy-workspace',async(writer,_calls,_who,member) => {
    await writer.route(app+'/receipt-fixture',r=>html(r,'<!doctype html><title>Receipt writer</title>'));
    await writer.goto(app+'/receipt-fixture'); await writer.addScriptTag({content:code});
    await writer.context().route(app+'/api/workspace?**',r => {
      const req=r.request(), u=new URL(req.url());
      if (req.method() !== 'GET' || u.searchParams.get('owner') !== member.user.id || req.headers().authorization !== 'Bearer '+member.access) return r.abort();
      return json(r,{owner:member.user.id,consent:true,revision:0,pendingWrite:null,chunk:'',next:null});
    });
    const reader=await previouslySignedIn(writer,member);
    const saved=reader.locator('[data-storage-phase="saved"]'); await saved.waitFor({timeout:10000});
    await reader.evaluate(() => {window.receiptEvents=[]; addEventListener('storage',e=>window.receiptEvents.push(e.key));});
    const login=JSON.stringify(['fixture-install',member.user.id+':fixture-session'])+':'+member.user.id;
    for (const [i,action] of ['requireLoginPolicy','acceptLoginPolicy'].entries()) {
      const key=await writer.evaluate(({action,login})=>{window.policyWriter[action](login);return window.policyWriter.loginPolicyKey(login);},{action,login});
      await reader.waitForFunction(({key,n})=>window.receiptEvents.filter(k=>k===key).length===n,{key,n:i+1});
      await reader.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      check(await saved.isVisible(),'same-owner '+action+' must not mark the shipped workspace as changed');
    }
    // A genuine same-owner ledger edit from the same tab must still trip the mounted listener.
    await writer.evaluate(id=>{const key='cova-react-risk-os-v2:'+id;const ledger=JSON.parse(localStorage.getItem(key));ledger.tradeAccount='local';localStorage.setItem(key,JSON.stringify(ledger));},member.user.id);
    await reader.locator('[data-storage-phase="error"]').getByText(/This account changed in another tab/).waitFor();
  });
  console.log('PASS shipped saved workspace: same-owner denial and acceptance leave it saved; a ledger edit triggers the conflict');
}
