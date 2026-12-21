import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
let server,Panel;
before(async()=>{server=await createServer({server:{middlewareMode:true,hmr:false},cacheDir:'node_modules/.vite-workspace-entry-ssr',appType:'custom',logLevel:'error'});Panel=(await server.ssrLoadModule('/src/components/WorkspaceSync.tsx')).WorkspaceSyncPanel;});
after(async()=>{await server?.close();});
const render=(phase,extra={})=>renderToStaticMarkup(React.createElement(Panel,{sync:{enabled:true,hasWorkspace:false,phase,error:'',issues:[],deletions:[],preview:{added:[],conflicts:[],cloudOnly:0},choose:()=>{},browserOnly:()=>{},reload:()=>{},...extra}}));
test('loading is a single truthful handoff, not a storage-choice page',()=>{const html=render('loading');assert.match(html,/>Opening Risk Desk<\/h1>/);assert.match(html,/workspace-entry/);assert.doesNotMatch(html,/Choose where|Open your workspace|type="button"/);assert.equal((html.match(/<h1/g)||[]).length,1);});
test('review keeps every explicit choice and the full transfer disclosure',()=>{const html=render('review');assert.match(html,/>Review account storage<\/h1>/);for(const text of ['Back up and copy browser changes','Back up and use account copy','Keep browser only','Fee confirmations and CSV verification history stay','Custom pictures and GIFs are not','Deleted account'])assert(html.includes(text),text);assert.equal((html.match(/type="button"/g)||[]).length,3);assert.match(html,/>What moves to your account<\/summary>/);});
test('storage review distinguishes the initial copy from explicitly saving a trade screenshot',()=>{for(const hasWorkspace of [false,true]){const html=render('review',{hasWorkspace}).replace(/\s+/g,' ');assert.ok(html.includes('Custom pictures and GIFs are not copied when you turn on account storage.'),'explain which pictures the initial copy skips');assert.ok(html.includes('With account storage on, saving a trade review uploads its attached screenshots to your account.'),'disclose the screenshot upload before storage consent');}});
test('storage errors preserve the exact cause and both recovery paths without promising a backup',()=>{
  const html=render('error',{error:'The account request failed.'});
  assert.match(html, /<p role="alert">The account request failed\.<\/p>/);
  assert.doesNotMatch(html, /Your browser copy and backups are retained/);
  for(const text of ['Reload account and review','Keep browser only'])assert(html.includes(text));
});
test('existing workspace storage disclosure remains compact and unchanged',()=>{const html=render('saved',{hasWorkspace:true});assert.match(html,/workspace-sync-compact/);assert.doesNotMatch(html,/workspace-entry/);assert(html.includes('Data storage'));assert(html.includes('Saved to your account'));});
test('saving shows the actual operation, without fake progress or premature choices',()=>{const html=render('saving');assert.match(html,/>Saving your workspace<\/h1>/);assert.doesNotMatch(html,/type="button"|%/);});
test('freeze sync ownership, recovery and explicit account removal independently of storage copy',()=>{
  // The screen-only reference predates Ask invalidation and the account removal lifecycle.
  const source=readFileSync('src/components/WorkspaceSync.tsx','utf8').replaceAll('\r\n','\n');
  const parts=source.split('function reviewText(');
  assert.equal(parts.length,2);
  assert.equal(createHash('sha256').update(parts[0]).digest('hex'),'a629e045bc6eaaec6d6d84a82ece32fd4a40ecef354b37e6745f310116829136');
});
