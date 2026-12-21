import {useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {BookOpen, ChevronDown, Plus, X} from 'lucide-react';
import type {TradeReviewAccess} from '../lib/tradeReviewStore';
import type {TradeSetup} from '../lib/tradeSetupLibrary';
import './tradeSetupControl.css';

const NEW_SETUP='\u0000create'; // NUL cannot occur in a saved setup name.
const blank = ():TradeSetup => ({name:'',criteria:'',invalidation:''});
const message = (e:unknown) => e instanceof Error ? e.message : 'Could not save. Try again.';
type Screen = {kind:'create'|'detail'; entry:TradeSetup; expected:string};
export function TradeSetupControl({access,currentName,blocked,compact=false}:{access:TradeReviewAccess;currentName:string;blocked:string;compact?:boolean}) {
  const live=useRef(access), mounted=useRef(false), ticket=useRef(0), locked=useRef(false);
  const [rows,setRows]=useState<TradeSetup[]|null>(null), [loadError,setLoadError]=useState(''), [round,setRound]=useState(0);
  const [screen,setScreen]=useState<Screen|null>(null), [draft,setDraft]=useState<TradeSetup>(blank), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const modal=useRef<HTMLDialogElement>(null), createButton=useRef<HTMLButtonElement>(null), select=useRef<HTMLSelectElement>(null), opener=useRef<'create'|'select'>('create');
  const nameField=useRef<HTMLInputElement>(null), back=useRef<HTMLButtonElement>(null), restore=useRef(false);
  const allowed=!!access.setups && !!access.assignSetup;
  useLayoutEffect(()=>{live.current=access},[access]);
  useLayoutEffect(()=>{mounted.current=true;return()=>{mounted.current=false;ticket.current++}},[]);
  useLayoutEffect(()=>{
    if(!allowed)return;let active=true;const a=live.current;
    setLoadError('');void a.setups!.list().then(v=>{if(active && a.current())setRows(v)},e=>{if(active && a.current())setLoadError(message(e))});
    return()=>{active=false};
  },[access.key,allowed,round]);
  const visible=!!screen;
  useLayoutEffect(()=>{
    if(!visible){if(restore.current){restore.current=false;((opener.current==='create'?createButton.current:select.current)??select.current??createButton.current)?.focus({preventScroll:true})}return}
    const d=modal.current!; d.showModal();(nameField.current||back.current)?.focus();return()=>d.close();
  },[visible]);
  const typed=visible && screen?.kind==='create' && !!(draft.name || draft.criteria || draft.invalidation);
  useLayoutEffect(()=>{
    if(!visible)return;
    const guard=(e:Event)=>{if(!e.defaultPrevented&&(locked.current || (typed&&!window.confirm('Discard this new setup?'))))e.preventDefault()};
    const unload=(e:BeforeUnloadEvent)=>{if(typed || locked.current){e.preventDefault();e.returnValue=''}};
    window.addEventListener('cova:before-review-leave',guard);
    window.addEventListener('cova:before-account-change',guard);window.addEventListener('beforeunload',unload);
    return()=>{window.removeEventListener('cova:before-review-leave',guard);window.removeEventListener('cova:before-account-change',guard);window.removeEventListener('beforeunload',unload)};
  },[visible,typed]);
  if(!allowed)return null;
  const leave=()=>{ticket.current++;restore.current=true;setScreen(null);setError('')};
  const close=()=>{if(!locked.current && (!typed||window.confirm('Discard this new setup?')))leave()};
  // The form can survive renewal, but retained actions must never borrow the new grant.
  const sameGrant=()=>mounted.current && access.key===live.current.key;
  const current=()=>sameGrant() && access.current() && live.current.current();
  function open(kind:Screen['kind'],entry:TradeSetup){if(blocked||!current())return;opener.current=kind==='create'?'create':'select';setScreen({kind,entry,expected:currentName});setDraft(blank());setError('')}
  async function submit(){
    if(!screen || blocked || locked.current || !sameGrant())return;
    const target=access,n=++ticket.current, valid=()=>n===ticket.current && current();
    if(!valid() || !target.assignSetup || !target.setups){setError('Trade changed. Reopen the review.');return}
    let entry=screen.entry,created=false;locked.current=true;setBusy(true);setError('');
    try{
      if(screen.kind==='create'){
        if(!draft.name.trim())throw Error('Give this setup a name.');
        entry=await target.setups.create(draft);created=true;if(!valid())return;
        setRows(list=>[...(list??[]).filter(x=>x.name!==entry.name),entry].sort((a,b)=>a.name.localeCompare(b.name)));
      }
      if(entry.name!==screen.expected)await target.assignSetup(screen.expected,entry.name);
      if(mounted.current && n===ticket.current)leave();
    }catch(e){if(mounted.current && n===ticket.current){if(created)setScreen({...screen,kind:'detail',entry});setError((created?'Setup saved to your library, but not applied. ':'')+message(e));if(screen.kind==='create')setRound(r=>r+1)}}
    finally{locked.current=false;if(mounted.current)setBusy(false)}
  }
  const field=(k:'criteria'|'invalidation',label:string,example:string)=><label>{label} <small>Optional</small><textarea value={draft[k]} rows={2} maxLength={600} placeholder={example} onChange={e=>setDraft({...draft,[k]:e.target.value})}/></label>;
  return <section className="tj-setup-row" data-compact={compact||undefined} aria-label="Trading setup">{(!compact || !rows?.length) && <span className="tj-setup-label">{compact && currentName.trim()?currentName:'Setup'}</span>}
    {loadError && !rows ? <button type="button" onClick={()=>setRound(r=>r+1)}>Retry setups</button> : rows===null ? <span className="tj-setup-hint">Loading…</span> : <>
      {!!rows.length && <label className="tj-pick tj-setup-pick"><span aria-hidden="true">{compact?<b>{currentName.trim()||'Choose setup'}</b>:rows.some(s=>s.name===currentName)?'View setups':'Choose setup'} <ChevronDown size={14}/></span><select ref={select} aria-label="Saved setups" value="" disabled={!!blocked} onChange={e=>{if(compact && e.target.value===NEW_SETUP){open('create',blank());opener.current='select';return}const item=rows.find(v=>v.name===e.target.value);if(item)open('detail',item)}}><option value="" disabled hidden>Saved setups</option>{rows.map(s=><option key={s.name} value={s.name}>{s.name}</option>)}{compact && <option value={NEW_SETUP}>＋ Create new</option>}</select></label>}
      {(!compact||!rows.length) && <button className="tj-setup-add" data-tj-action="task" ref={createButton} disabled={!!blocked} type="button" aria-haspopup="dialog" onClick={()=>open('create',blank())}><span className="tj-task-icon" aria-hidden="true"><Plus size={15}/></span>Create new</button>}</>}
    {(blocked||loadError) && <small className="tj-setup-hint">{blocked||loadError}</small>}
    {screen && createPortal(<dialog ref={modal} className="tj-setup-dialog" aria-labelledby="tj-setup-title" onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}>
      <header><span><BookOpen size={15} aria-hidden="true"/>Setup library</span><button type="button" aria-label="Close setup" disabled={busy} onClick={close}><X size={18}/></button></header>
      <form onSubmit={e=>{e.preventDefault();void submit()}}><div className="tj-setup-body"><h2 id="tj-setup-title">{screen.kind==='create'?'Create setup':screen.entry.name}</h2>
        {screen.kind==='create'?<fieldset disabled={busy}><label>Setup name<input ref={nameField} value={draft.name} maxLength={120} required autoComplete="off" placeholder="e.g. Opening range retest" onChange={e=>setDraft({...draft,name:e.target.value})}/></label>{field('criteria','Entry criteria','What needs to happen before you enter?')}{field('invalidation','Invalidation','What tells you this setup no longer holds?')}</fieldset>:<dl>{([['criteria','Entry criteria'],['invalidation','Invalidation']] as const).filter(([k])=>screen.entry[k]).map(([k,text])=><div key={k}><dt>{text}</dt><dd>{screen.entry[k]}</dd></div>)}{!screen.entry.criteria&&!screen.entry.invalidation&&<div><dt>Setup notes</dt><dd>No criteria or invalidation added.</dd></div>}</dl>}
        {error && <p role="alert">{error}</p>}</div>
        <footer><small>{access.mode==='local'?'This device':'Account storage'}</small><button data-tj-action="quiet" ref={back} type="button" disabled={busy} onClick={close}>{screen.kind==='detail' && screen.entry.name===screen.expected?'Done':'Cancel'}</button>{(screen.kind==='create'||screen.entry.name!==screen.expected)&&<button className="tj-setup-submit" data-tj-action="commit" type="submit" disabled={busy||!!blocked||(screen.kind==='create'&&!draft.name.trim())}>{busy?'Saving…':screen.kind==='create'?'Create & apply':'Apply to trade'}</button>}</footer>
      </form>
    </dialog>,document.body)}
  </section>;
}
