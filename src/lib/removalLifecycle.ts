import {accountDraftEpoch,draftRemovalEntries,draftEpochKey} from './journalDrafts';
import {commitAccountRemoval, prepareAccountRemoval, recoverAccountRemoval, type AccountRemovalPreview} from './accountRemoval';
import {workspaceHash} from './workspaceLocal';
import {uuid} from './workspaceValidation';
import {cleanDeviceReviews,deviceReviewCut} from './tradeReviewStore';
import {cleanDeviceSetups,deviceSetupCut} from './tradeSetupLibrary';
import {tradeAccountKey} from './tradovateHistory';
import type {Trade,RiskRule} from './risk';
import type {createWorkspaceClient} from './workspaceClient';

// A receipt is evidence, not authority. Recovery requires the same live login,
// the same storage mode and the workspace lock. No tokens, note text or images.
type Base = {id:string; owner:string; login:string; reviewCut:number; phase:'prepared'|'received'|'committed'|'preserved'};
type Account = Base & {kind:'account'; account:string; fingerprint:string; epoch:string; setupCut:number; revision:number|null};
type Replacement = Base & {kind:'replacement'; pairs:[string,string][]};
export type PendingCleanup = Account | Replacement;
export const cleanupKey = (owner:string) => 'cova-journal-cleanup-v1:'+encodeURIComponent(owner.trim().toLowerCase());
export const accountCleanupFailed = 'The account history was removed, but some device reviews or setups may remain. Reload this page to finish cleanup.';
export const cleanupFailed = 'Device review cleanup failed. Reload this page to finish removing old screenshots and debriefs.';
export function pendingCleanup(owner:string):PendingCleanup|null {
  const raw=localStorage.getItem(cleanupKey(owner)); if(raw===null) return null;
  const p=JSON.parse(raw), n=(x:unknown)=>Number.isSafeInteger(x) && Number(x)>=0;
  const id=(x:unknown)=>typeof x==='string' && x.length>0 && x.length<=320;
  if (!p || p.owner!==owner || !uuid(p.id) || !id(p.login) || !n(p.reviewCut) || !['prepared','received','committed','preserved'].includes(p.phase) ||
      !(p.kind==='replacement' && Array.isArray(p.pairs) && p.pairs.every((v:unknown)=>Array.isArray(v)&&v.length===2&&v.every(id)) ||
        p.kind==='account' && id(p.account) && p.account!=='all' && /^[a-f0-9]{64}$/.test(p.fingerprint) && /^(|[1-9]\d*)$/.test(p.epoch) && n(p.setupCut) && (p.revision===null || n(p.revision))))
    throw Error('The unfinished cleanup needs review. No device data was removed.');
  return p;
}
function put(p:PendingCleanup) {
  const raw=JSON.stringify(p),k=cleanupKey(p.owner);try{localStorage.setItem(k,raw);}catch{throw Error('The cleanup receipt could not be saved. Free browser storage and reload.');}
  if(localStorage.getItem(k)!==raw) throw Error('Could not save the cleanup receipt.');
}
export const earlierLogin = 'This cleanup belongs to an earlier sign-in. Review it before continuing.';
// Only called after a fresh, explicit decision while holding the owner's lock.
export function adoptCleanup(owner:string,id:string,login:string) {
  const p=pendingCleanup(owner);if(!p || p.id!==id)throw Error('The unfinished cleanup changed.');
  put({...p,login});
}
export function forgetCleanup(p:PendingCleanup){
  if(pendingCleanup(p.owner)?.id!==p.id)throw Error('The cleanup changed in another tab.');
  localStorage.removeItem(cleanupKey(p.owner));
}
export function advanceCleanup(p:PendingCleanup,phase:Base['phase']) {
  if(pendingCleanup(p.owner)?.id!==p.id)throw Error('The cleanup changed in another tab.');
  put({...p,phase});p.phase=phase;
}
export const changedDeviceData='Browser data changed after removal. Review the newer browser copy before continuing.';
// Include the shared backups the existing removal would invalidate, not unrelated drafts.
// Raw snapshots never leave this call stack; only their digest goes in the receipt.
function accountState(preview:AccountRemovalPreview,key:string){
  const {owner,account}=preview, rows:Trade[]=JSON.parse(localStorage.getItem(key)||'{"trades":[]}').trades;
  const removed=new Set(rows.filter(t=>tradeAccountKey(t)===account).map(t=>t.id));
  for(const row of rows)if(tradeAccountKey(row)!==account)removed.delete(row.id);
  const backups=draftRemovalEntries(owner,account,removed).filter(e=>e.key!==draftEpochKey(owner)).sort((a,b)=>a.key<b.key?-1:1);
  return JSON.stringify([preview.fingerprint,backups.map(e=>[e.key,e.before])]);
}
export async function matchesAccountCut(p:Account,preview:AccountRemovalPreview,key:string){
  const state=accountState(preview,key);
  return await workspaceHash(state)===p.fingerprint && accountState(preview,key)===state;
}
export async function stageAccount(preview:AccountRemovalPreview,login:string,key:string,current:()=>boolean) {
  const {owner,account}=preview;
  const state=accountState(preview,key);
  const [fingerprint,reviewCut,setupCut]=await Promise.all([workspaceHash(state),deviceReviewCut(owner,current),deviceSetupCut(owner,account,current)]);
  if(!current() || pendingCleanup(owner))throw Error('Reload to finish the previous cleanup first.');
  if(state!==accountState(preview,key))throw Error('Browser drafts changed. Review removal again.');
  const p:Account={id:crypto.randomUUID(),owner,login,kind:'account',account,phase:'prepared',fingerprint,epoch:accountDraftEpoch(owner,account),revision:preview.cloud?.revision??null,reviewCut,setupCut};
  put(p);return p;
}
export async function stageReplacement(owner:string,login:string,before:Trade[],after:Trade[],current:()=>boolean){
  const pair=(t:Trade):[string,string]=>[tradeAccountKey(t),t.id];
  const kept=new Set(after.map(t=>JSON.stringify(pair(t))));const pairs=before.map(pair).filter(p=>!kept.has(JSON.stringify(p)));
  if(!pairs.length)return null;
  const reviewCut=await deviceReviewCut(owner,current);
  if(!current() || pendingCleanup(owner))throw Error('Reload to finish the previous cleanup first.');
  const p:Replacement={id:crypto.randomUUID(),owner,login,kind:'replacement',pairs,phase:'prepared',reviewCut};put(p);return p;
}
export async function finishCleanup(p:PendingCleanup,current:()=>boolean){
  const valid=()=>current() && pendingCleanup(p.owner)?.id===p.id;
  if(!valid() || !['committed','preserved'].includes(p.phase))throw Error('Reopen the original workspace.');
  try {
    await cleanDeviceReviews(p.owner,p.kind==='account'?p.account:p.pairs,p.reviewCut,valid);
    if(p.kind==='account')await cleanDeviceSetups(p.owner,p.account,p.setupCut,valid);
  } catch {throw Error(p.kind==='account'?accountCleanupFailed:cleanupFailed);}
  if(!valid())throw Error('Reopen the original workspace.');
  // In saved mode a successful snapshot read must still reconcile the old cache.
  if(p.kind!=='account' || p.revision===null)forgetCleanup(p);
}
export type CleanupLedger={trades:Trade[];rules:RiskRule[];tradeAccount:string;cleanupCommit?:string};
export async function recoverCleanup(p:PendingCleanup,login:string,key:string,current:()=>boolean,client?:ReturnType<typeof createWorkspaceClient>){
  const valid=()=>current() && p.login===login && pendingCleanup(p.owner)?.id===p.id;
  if(!valid()) throw Error(earlierLogin);
  recoverAccountRemoval(p.owner);
  const ledger=():CleanupLedger=>JSON.parse(localStorage.getItem(key)||'null');
  if(p.kind==='account' && p.revision!==null && p.phase==='prepared'){
    if(!client)throw Error('Reopen account storage to check the saved removal.');
    const removed=await client.removalReceipt(p.account,p.revision,p.id);
    if(!valid())throw Error('Your session changed.');
    if(!removed){forgetCleanup(p);throw Error('Removal did not complete. Your saved and device history were kept. Reload to continue.');}
    advanceCleanup(p,'received');
  }
  if(p.phase!=='committed' && p.phase!=='preserved'){
    if(p.kind==='replacement' ? ledger()?.cleanupCommit===p.id : accountDraftEpoch(p.owner,p.account)!==p.epoch){
      advanceCleanup(p,'committed'); // Local commit survived; never repeat its draft invalidation.
    }else if(p.phase==='prepared'){ forgetCleanup(p);return null; } // device transaction did not commit
    else if(p.kind==='account'){
      const l=ledger(), preview=prepareAccountRemoval(p.owner,p.account,l.trades,[p.account]);
      if(!preview || !await matchesAccountCut(p,preview,key))throw Error(changedDeviceData);
      if(!valid())throw Error('Your session changed.');
      const result=commitAccountRemoval(p.owner,preview,l.trades,l.rules,l.tradeAccount);
      if(result.error)throw Error('Saved history was removed. Free browser storage and reload to finish device cleanup.');
      advanceCleanup(p,'committed');
    }
  }
  await finishCleanup(p,current);return ledger();
}
