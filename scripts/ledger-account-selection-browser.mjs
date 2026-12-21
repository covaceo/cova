// Local mounted regression: different accounts can reuse the same trade ID.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {build} from 'vite';
import {workspaceBrowserOptions} from './workspace-browser-support.mjs';

const entry = resolve('ledger-account-fixture.jsx').replaceAll('\\','/');
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {RecentTradesLedger} from './src/components/RecentTradesLedger';
const root = createRoot(document.querySelector('main'));
const trade = (accountKey, market, pnl) => ({id:'shared', market, pnl, date:'2026-01-02',
  manual:{accountKey, currency:'USD', pnlBasis:'reported_net'}, side:'Long', contracts:1,
  risk:0, riskStatus:'missing', entry:100, exit:101, setup:'Breakout', notes:'private note'});
const a = trade('private-one','NQ',20), b = trade('private-two','ES',50);
window.showRows = mode => root.render(<RecentTradesLedger trades={mode==='one'?[a]:mode==='two'?[b]:[a,b]}
  range="all" money={{status:'available', totalCents:mode==='one'?2000n:mode==='two'?5000n:7000n}}
  countRows={false} exportSlot={document.querySelector('footer')} importLabel="Import trades"/>);
window.showRows('both');`;
const bundle = await build({configFile:false, envDir:false, publicDir:false, logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'ledger-account-selection',
    resolveId(id){if(id.endsWith('ledger-account-fixture.jsx'))return entry},
    load(id){if(id.endsWith('ledger-account-fixture.jsx'))return fixture},
  }],
  build:{write:false,lib:{entry,name:'ledgerSelection',formats:['iife']}}});
const code=(Array.isArray(bundle)?bundle[0]:bundle).output.find(x=>x.type==='chunk'&&x.isEntry).code;
const browser=await chromium.launch(workspaceBrowserOptions);
try {
  for (const width of [1440,390]) {
    const context=await browser.newContext({viewport:{width,height:860},hasTouch:width<500});
    const errors=[];
    await context.route('**/*',route=>{errors.push('unplanned request');return route.abort()});
    const p=await context.newPage();p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(6000);
    await p.setContent('<main></main><footer></footer>');await p.addScriptTag({content:code});
    await p.locator('.cm-fields').waitFor().catch(err=>{assert.deepEqual(errors,[]);throw err});
    await p.locator('.cm-fields').click();
    const box=market=>p.getByRole('checkbox',{name:`Select ${market} trade for 2026-01-02`});
    const all=p.getByRole('checkbox',{name:'Select all trades in this range'});
    const button=p.locator('footer .qd-export');
    async function csv(expected) {
      const [download]=await Promise.all([p.waitForEvent('download'),button.click()]);
      assert.equal(download.suggestedFilename(),'cova-trades.csv');
      const contents=await readFile(await download.path(),'utf8');
      assert(!contents.includes('private')&&!contents.includes('shared'));
      const rows=contents.trimEnd().split('\r\n').slice(1);
      assert.deepEqual(rows.map(line=>line.split(',')[0]),expected.map(symbol=>`"${symbol}"`));
    }
    await box('NQ').check();await csv(['NQ']);
    assert.equal(await box('ES').isChecked(),false);
    assert.equal(await all.evaluate(el=>el.indeterminate),true);
    assert.equal(await button.getAttribute('aria-label'),'Export 1 selected trades as CSV');
    await p.getByRole('button',{name:'Market',exact:true}).click();await csv(['NQ']);
    await all.check();await csv(['ES','NQ']);await box('NQ').uncheck();await csv(['ES']);
    await p.evaluate(()=>window.showRows('one'));await box('ES').waitFor({state:'detached'});
    assert.equal(await box('NQ').isChecked(),false);
    await p.evaluate(()=>window.showRows('both'));await box('ES').waitFor();
    assert.equal(await box('ES').isChecked(),false,'removed selection cannot return');
    await csv(['ES','NQ']);await all.check();await all.uncheck();assert.equal(await box('NQ').isChecked(),false);
    assert.deepEqual(errors,[]);await context.close();
    console.log(`PASS ${width}px: account-specific selection, downloaded CSV, sort, select all and stale selection cleanup`);
  }
} finally {await browser.close()}
