import test from 'node:test';import assert from 'node:assert/strict';import{readFileSync}from'node:fs';
test('Ask Cova is mounted only on the protected Ask route with actual owner, scoped ledger, range and saved-workspace gate',()=>{
 const dashboard=readFileSync('src/components/DashboardView.tsx','utf8'),app=readFileSync('src/App.tsx','utf8');
 assert.doesNotMatch(dashboard,/<AskCova\b/);
 const shell=readFileSync('src/components/WorkspaceShell.tsx','utf8');
 assert.doesNotMatch(shell,/<AskCova\b/);
 assert.match(shell,/searchSource\?\.askCovaEnabled && <button[^\n]*className="cm-ask" onClick=\{\(\)=>go\('ask-cova'\)\}[^\n]*>Covee<\/button>/);
 for(const file of ['askCovaClient','askCovaQueryClient'])assert.doesNotMatch(readFileSync(`src/lib/${file}.ts`,'utf8'),/Ask Cova\b/);
 assert.match(app,/section === "ask-cova" && \(askCovaEnabled && authSession\?\.userId \? \(/);
 const mount=app.match(/<AskCova\s[^>]*\/>/g);assert.equal(mount?.length,1,'single chat mount');
 for(const prop of ['ownerId={authSession.userId}','account={tradeAccount}','range={reviewRange.value}','trades={analysis.trades}',"ready={workspaceSync.enabled && workspaceSync.phase === 'saved' && workspaceSync.allowEdit}"])assert.ok(mount[0].includes(prop),prop);
 assert.match(app,/VITE_ASK_COVA_ENABLED/);
 assert.match(app,/askCovaEnabled=\{askCovaEnabled\}/);
 assert.match(app,/const \{ enabled: askCovaEnabled, revoke: revokeAskCovaAccess \} = useAskCovaAccess\(/);
 assert.match(app,/authGenerationRef\.current === authority\.generation/);
 assert.match(app,/providerSessionRef\.current\?\.access_token === authority\.token/);
 assert.match(app,/activeProviderUserIdRef\.current === authority\.owner/);
 const hook=readFileSync('src/lib/useAskCovaAccess.ts','utf8');
 assert.match(hook,/useState<Authority \| null>\(null\)/);
 assert.match(hook,/enabled: grant !== null && valid\(grant\)/);
 assert.match(hook,/cancel\(\);\s*flushSync\(\(\) => setGrant\(null\)\)/);
 assert.match(app,/function advanceAuthGeneration\(\) \{[\s\S]*?revokeAskCovaAccess\(\);\s*authGenerationRef\.current \+= 1;/);
 // App teardown also invalidates the generation; its layout-effect cleanup cancels and unbinds the grant.
 const cleanup=/return \(\) => \{\s*window\.removeEventListener\("storage", sharedSessionChanged\);\s*mounted = false;\s*(?:\/\/[^\n]*\n\s*)*authGenerationRef\.current \+= 1;\s*identitySwitchGenerationRef\.current \+= 1;\s*historySelection\.current\.change\(\);\s*providerAuthAttemptIdRef\.current \+= 1;\s*providerSessionRef\.current = null;\s*data\.subscription\.unsubscribe\(\);\s*\};\s*\}, \[stagingGoogle\]\);/;
 assert.match(app,cleanup);assert.match(hook,/granted = false; controller\.abort\(\); unbind\(\);/);assert.match(hook,/cancelAccess\.current = cancel;\s*return cancel;/);
 assert.equal((app.replace(cleanup,'').match(/authGenerationRef\.current \+= 1/g)||[]).length,1,'all mounted generation advances use the synchronous beta boundary');
 assert.match(app,/function hideWorkspaceForAuthCheck\(\) \{\s*ledgerAccess\.current = null;\s*revokeAskCovaAccess\(\);/);
 assert.doesNotMatch(hook,/localStorage|sessionStorage|VITE_.*(?:USER|EMAIL|ALLOWLIST)/);
});
