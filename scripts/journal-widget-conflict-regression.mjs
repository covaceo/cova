// Both daily editors, real browser storage and the workspace cache. No server or sign-in.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';
import { workspaceBrowserOptions } from './workspace-browser-support.mjs';

const entry = resolve('journal-widget-fixture.jsx').replaceAll('\\', '/');
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {MiniJournal} from './src/components/MiniJournal';
import {SessionEntry} from './src/components/SessionEntry';
import {readDailyJournalEntry, saveDailyJournal} from './src/lib/dailyJournal';
import {readJournalDraft, saveJournalDraft} from './src/lib/journalDrafts';
import {saveWorkspaceAux} from './src/lib/workspaceAux';
const root = createRoot(document.querySelector('main'));
const day = '2026-11-02', account = 'local', owner = 'synthetic-widget';
const draftKey = JSON.stringify([owner, account]);
const scope = JSON.stringify(['daily', draftKey, day]);
const readEntry = date => readDailyJournalEntry(owner, account, date);
window.write = (note, id = null) => saveDailyJournal(owner, account, day, note, id);
window.cache = () => saveWorkspaceAux(owner, {version:1, names:{}, cash:{}, notes:{}});
window.calls = [];
window.state = () => ({saved:readEntry(day), draft:readJournalDraft(scope), calls:window.calls});
window.legacy = () => saveJournalDraft(scope, {note:'unversioned draft',tradeId:null});
window.mount = (view, accountStorage = false) => {
  const actions = {draftKey, accountStorage, readEntry, read: date => readEntry(date).note,
    save: (...args) => {window.calls.push(args); return saveDailyJournal(owner, account, ...args)}};
  flushSync(() => root.render(view === 'journal'
    ? <SessionEntry actions={actions} day={day} choices={[]} onSaved={()=>{}}/>
    : <MiniJournal actions={actions} initialDate={day} seamless={view === 'desk'}/>));
};`;
const built = await build({
  configFile: false, envDir: false, publicDir: false, logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'journal-widget-fixture', enforce: 'pre',
    resolveId(id) { if (id.endsWith('journal-widget-fixture.jsx')) return entry; }, load(id) { if (id.endsWith('journal-widget-fixture.jsx')) return fixture; } }],
  build: { write: false, lib: { entry, name: 'fixture', formats: ['iife'] } },
});
const script = (Array.isArray(built) ? built[0] : built).output.find(item => item.type === 'chunk').code;
const browser = await chromium.launch({ ...workspaceBrowserOptions, args: [...workspaceBrowserOptions.args,
  '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server'] });
const origin = 'https://widget.invalid/', errors = [];
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  await context.route('**/*', r => r.request().url() === origin
    ? r.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' })
    : (errors.push(r.request().url()), r.abort()));
  const page = await context.newPage(), peer = await context.newPage();
  for (const p of [page, peer]) {
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(origin);
    await p.addScriptTag({ content: script });
  }
  const button = name => page.getByRole('button', { name, exact: true });
  assert.equal(await peer.evaluate(() => write('original')), true);
  await page.evaluate(() => mount('journal'));
  await button('Edit entry').click();
  await page.getByLabel('Your entry').fill('my unfinished draft');
  assert.equal(await peer.evaluate(() => write('newer saved note')), true);
  await button('Save entry').click();
  assert.match(await page.getByRole('status').innerText(), /changed elsewhere/);
  const rejected = await page.evaluate(() => state());
  assert.deepEqual(rejected, {saved:{note:'newer saved note',tradeId:null}, calls:[],
    draft:{note:'my unfinished draft',tradeId:null,base:'original',baseLink:null}});
  await page.evaluate(() => mount('desk'));
  assert.equal(await page.getByLabel('Journal note').inputValue(), rejected.draft.note);
  const warning = await page.locator('.mini-journal').innerText();
  await button('Save note').click();
  assert.deepEqual(await page.evaluate(() => state()), rejected,
    'Risk Desk must not save or clear the draft rejected by Journal');
  assert.match(warning, /changed elsewhere/, 'show the conflict immediately on restore');
  await page.getByLabel('Journal note').fill('continued after conflict');
  await button('Save note').click();
  assert.deepEqual(await page.evaluate(() => state()), {
    ...rejected, draft: { ...rejected.draft, note: 'continued after conflict' },
  }, 'typing after rejection must not rebase the draft');
  page.once('dialog', dialog => dialog.dismiss());
  await button('Cancel').click();
  assert.equal(await page.getByLabel('Journal note').inputValue(), 'continued after conflict');
  page.once('dialog', dialog => dialog.accept());
  await button('Cancel').click();
  assert.equal(await page.locator('.qd-note-text').innerText(), rejected.saved.note);
  assert.deepEqual(await page.evaluate(() => state()), { ...rejected, draft: null });
  console.log('PASS Journal → Risk Desk: stale note rejected; draft retained until confirmed discard');

  // A peer changes only the link after the widget has rendered. No React refresh before Save.
  await peer.evaluate(() => cache());
  assert.equal(await peer.evaluate(() => write('same text', 'old-trade')), true);
  await page.evaluate(() => mount('desk', true));
  await button('Edit note').click();
  await button('Remove attached trade').click();
  const draft = { note: 'same text', tradeId: null, base: 'same text', baseLink: 'old-trade' };
  assert.deepEqual((await page.evaluate(() => state())).draft, draft);
  assert.equal(await peer.evaluate(() => write('same text', 'new-trade')), true);
  assert.equal(await page.getByRole('alert').count(), 0);
  await button('Save note').click();
  const conflict = { saved: { note: 'same text', tradeId: 'new-trade' }, draft, calls: [] };
  assert.deepEqual(await page.evaluate(() => state()), conflict, 'recheck the link at Save');
  assert.match(await page.getByRole('alert').innerText(), /changed elsewhere/);
  // This tab has no sessionStorage draft. Journal must adopt the same base from local recovery.
  await peer.evaluate(() => mount('journal', true));
  assert.deepEqual(await peer.evaluate(() => state()), conflict);
  assert.equal(await peer.getByRole('combobox').inputValue(), '');
  assert.match(await peer.getByRole('status').innerText(), /changed elsewhere/, 'Journal restore warns too');
  await peer.getByRole('button', { name: 'Save entry' }).click();
  assert.deepEqual(await peer.evaluate(() => state()), conflict);
  console.log('PASS Risk Desk → Journal: link-only conflict blocked in the workspace cache, including new-tab recovery');

  // Reopen in a clean document with an empty day. Phone date changes must keep the original base.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const cloud of [false, true]) {
    await page.reload();
    await page.addScriptTag({ content: script });
    await page.evaluate(cloud => {
      localStorage.clear(); sessionStorage.clear();
      if (cloud) cache();
      mount(cloud ? 'desk' : 'plain', cloud);
    }, cloud);
    await page.getByLabel('Journal note').fill('rest day');
    const date = page.locator(cloud ? '.qd-note-date' : '.journal-mobile-date input');
    await date.fill('2026-11-03');
    assert.equal(await page.getByLabel('Journal note').inputValue(), '');
    await date.fill('2026-11-02');
    assert.equal(await page.getByLabel('Journal note').inputValue(), 'rest day');
    const clean = { note: 'rest day', tradeId: null, base: '', baseLink: null };
    assert.deepEqual((await page.evaluate(() => state())).draft, clean);
    assert.equal(await page.getByRole('alert').count(), 0);
    await button('Save note').click();
    const saved = { saved: { note: 'rest day', tradeId: null }, calls: [['2026-11-02', 'rest day', null]], draft: null };
    assert.deepEqual(await page.evaluate(() => state()), saved);
    await page.evaluate(cloud => mount('journal', cloud), cloud);
    assert.equal(await page.locator('.jw-entry-text').innerText(), 'rest day');

    // A shipped widget draft has no proof it was based on the current saved text.
    assert.equal(await page.evaluate(() => legacy()), true);
    await page.evaluate(cloud => mount('desk', cloud), cloud);
    assert.equal(await page.getByLabel('Journal note').inputValue(), 'unversioned draft');
    await button('Save note').click();
    assert.deepEqual(await page.evaluate(() => state()), {
      ...saved, draft: { note: 'unversioned draft', tradeId: null },
    }, 'do not silently rebase legacy recovery onto newer writing');
    console.log('PASS phone: no-trade save, date and legacy recovery in', cloud ? 'workspace cache' : 'local storage');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
