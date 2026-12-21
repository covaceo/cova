import { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Pencil, BookOpen, Check, ChevronDown, Cloud, Expand, ImagePlus, Monitor, X } from 'lucide-react';
import type { JournalEntryGroup } from '../lib/risk';
import type { ReviewVersion, TradeReview, TradeReviewAccess } from '../lib/tradeReviewStore';
import { prepareTradeImage } from '../lib/tradeReviewImage';
import './tradeJournalReview.css';
import { TradeSetupControl } from './TradeSetupControl';
import './tradeMobileReader.css';
import './journalActions.css';

type Props = { groups: JournalEntryGroup[]; reviewFor: (id: string, keepEditor?: boolean) => TradeReviewAccess | null; initialTrade: string | null; onOpenChange?: (open:boolean)=>void; launcher?: (open: (id: string, button: HTMLButtonElement) => void) => ReactNode };
type Guard = MutableRefObject<((retire?: boolean) => boolean) | null>;
const phoneQuery = '(max-width:650px)';
const phoneMatch=()=>window.matchMedia(phoneQuery).matches;
const subscribePhone=(fn:()=>void)=>{const mq=window.matchMedia(phoneQuery);mq.addEventListener('change',fn);return()=>mq.removeEventListener('change',fn)};
const prompts = [['saw','What I saw'], ['did','What I did'], ['change','What I’d change']] as const;
const errorMessage = (e: unknown, fallback: string) => e instanceof Error && e.message ? e.message : fallback;

function tradeOptions(groups: JournalEntryGroup[]) {
  const ids = new Map<string, number>(), labels = new Map<string, number>();
  const options = groups.flatMap(group => group.rows.map((trade,i) => {
    const label = [trade.market, trade.side, group.rows.length > 1 && `Partial ${i+1} of ${group.rows.length}`, trade.date, `${trade.entry} → ${trade.exit}`].filter(Boolean).join(' · ');
    ids.set(trade.id, (ids.get(trade.id) ?? 0) + 1); labels.set(label, (labels.get(label) ?? 0) + 1);
    return {id: trade.id, label, trade, partial: group.rows.length > 1 ? `Partial ${i+1} of ${group.rows.length}` : ''};
  }));
  // An id that occurs twice cannot select an exact trade. For lookalikes, reveal the distinguishing id.
  return options.filter(o => o.id && ids.get(o.id) === 1).map(o => ({...o, distinguish: labels.get(o.label)! > 1}));
}
const displayPrice = (value: number) => Number.isFinite(value) ? value.toLocaleString('en-US',{maximumFractionDigits:12}) : '—';
const displayDate = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(d.valueOf()) ? date : d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
};

export function TradeJournalReview({groups,reviewFor,initialTrade,launcher,onOpenChange}: Props) {
  const phone=useSyncExternalStore(subscribePhone,phoneMatch,()=>false);
  const [open,setOpen] = useState(false);
  const [trade,setTrade] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const opener = useRef<HTMLButtonElement|null>(null), restoreFocus = useRef(false);
  const guard: Guard = useRef(null);
  const canLeave = () => guard.current?.(true) ?? true;
  const close = () => { if (canLeave()) {restoreFocus.current=true;setOpen(false);onOpenChange?.(false)} };
  const id = useId();
  const options = useMemo(() => open ? tradeOptions(groups) : [], [groups,open]);
  const choice = options.find(o => o.id === trade);
  const selected = choice?.id ?? '';
  const row = choice?.trade;
  const access = selected ? reviewFor(selected, true) : null;
  useLayoutEffect(() => {
    if (!open) return;
    const onNavigate = (event: Event) => {
      if (event.defaultPrevented) return;
      if (!window.dispatchEvent(new Event('cova:before-review-leave', {cancelable:true})) || !canLeave()) event.preventDefault();
    };
    window.addEventListener('cova:before-history-leave', onNavigate);
    return () => window.removeEventListener('cova:before-history-leave', onNavigate);
  }, [open]);
  useLayoutEffect(() => {
    if (!open || !dialog.current) {
      if(restoreFocus.current){restoreFocus.current=false;if(opener.current?.isConnected)opener.current.focus({preventScroll:true});else document.querySelector<HTMLButtonElement>('.jw-trades button[aria-pressed="true"]')?.focus({preventScroll:true})}
      return;
    }
    const node=dialog.current; node.showModal(); select.current?.focus();
    return () => node.close();
  }, [open]);
  const launch = (id: string, button: HTMLButtonElement) => {opener.current=button; setTrade(id); setOpen(true);onOpenChange?.(true)};
  return <>{launcher ? launcher(launch) : <button className="tj-launch" data-tj-action="go" aria-haspopup="dialog" type="button" onClick={e => launch(initialTrade ?? '', e.currentTarget)}>Review a trade<ArrowRight aria-hidden="true" size={14}/></button>}
    {open && createPortal(<dialog id="trade-journal-review" className="tj-dialog" ref={dialog} aria-labelledby={id} onCancel={e=>{e.preventDefault();close()}}>
      <header className="tj-header">
        <div className="tj-bar"><h2 id={id}><BookOpen aria-hidden="true" size={17}/>Trade review</h2><div className="tj-tools">
          <label className="tj-pick"><span aria-hidden="true">{row?'Switch trade':'Choose a trade'}<ChevronDown size={15}/></span><select aria-label="Trade to review" ref={select} value={selected} onChange={e=>{if(selected!==e.target.value && canLeave()) setTrade(e.target.value)}}><option value="">Choose a trade…</option>{options.map(o=><option value={o.id} key={o.id}>{`${[o.trade.market,o.trade.side,o.partial].filter(Boolean).join(' · ')}\n${displayDate(o.trade.date)}  ·  ${displayPrice(o.trade.entry)} → ${displayPrice(o.trade.exit)}${o.distinguish ? ` · ${o.id}` : ''}`}</option>)}</select></label>
          <button className="tj-close" type="button" aria-label="Close trade review" onClick={close}><X size={18}/></button>
        </div></div>
        {row && <div className="tj-summary"><div className="tj-identity"><div className="tj-instrument"><strong>{row.market}</strong><span className="tj-side" data-side={row.side}>{row.side}</span></div>
          <p className="tj-meta"><time dateTime={row.date}>{displayDate(row.date)}</time>{choice?.partial && <span>{choice.partial}</span>}{row.setup?.trim() && !(phone && access?.setups && access.assignSetup) && <span>{row.setup}</span>}</p></div>
          <dl className="tj-fills"><div><dt>Entry</dt><dd>{displayPrice(row.entry)}</dd></div><div><dt>Exit</dt><dd>{displayPrice(row.exit)}</dd></div></dl>
        </div>}
      </header>
      {!row && <p className="tj-no-trade">Choose the trade you want to review.</p>}
      {access ? <ReviewEditor key={JSON.stringify([selected,access.mode,access.editorKey ?? access.key])} access={access} guard={guard} phone={phone} currentName={row?.setup??''}/> : selected && <p role="status">This trade is unavailable for review.</p>}
    </dialog>,document.body)}
  </>;
}

function ReviewEditor({access,guard,currentName,phone}: {access: TradeReviewAccess;guard: Guard;currentName:string;phone:boolean}) {
  const latest = useRef(access), generation = useRef(0), active = useRef(false);
  const [base,setBase] = useState<ReviewVersion|null>(null), [draft,setDraft] = useState<TradeReview|null>(null);
  const [error,setError] = useState(''), [notice,setNotice] = useState(''), [retry,setRetry] = useState(0);
  const [busy,setBusy] = useState(''), lock = useRef('');
  const [zoom,setZoom] = useState<string|null>(null);
  const [mediaError,setMediaError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null);
  const dirty = !!draft && draft !== base?.review;
  const [editing,setEditing]=useState(false);
  const reader=phone && !editing && !dirty;
  const editButton=useRef<HTMLButtonElement>(null), returnToRead=useRef(false);
  useLayoutEffect(()=>{if(reader && returnToRead.current){returnToRead.current=false;editButton.current?.focus({preventScroll:true})}},[reader]);
  function cancelEdit(){if(!base || lock.current || (dirty && !window.confirm('Discard unsaved changes to this trade review?')))return;setDraft(base.review);setError('');setNotice('');setMediaError('');returnToRead.current=true;setEditing(false)}
  const working = (value: string) => {lock.current = value;setBusy(value)};
  const valid = (ticket: number, target: TradeReviewAccess) => active.current && generation.current === ticket && target.current() && latest.current.current();
  useLayoutEffect(() => {latest.current=access}, [access]);
  useLayoutEffect(() => {
    active.current=true;
    return () => {active.current=false;generation.current++};
  }, []);
  const loadedRound = useRef<number|null>(null);
  useLayoutEffect(() => {
    // Retry an unfinished read with the new grant; never rehydrate over an edit.
    if (loadedRound.current === retry) return;
    const ticket = ++generation.current, target = latest.current;
    working('Loading review…');setError('');setNotice('');
    void (async () => {
      try {
        if (!target.current()) throw Error('This trade is unavailable for review.');
        const version=await target.read();
        if(valid(ticket,target)){loadedRound.current=retry;setBase(version);setDraft(version.review)}
      } catch(e){if(generation.current===ticket) setError(errorMessage(e,'Could not load this review.'))}
      finally{if(generation.current===ticket) working('')}
    })();
  }, [access.key,retry]);
  useLayoutEffect(() => {
    const pending = () => dirty || !!lock.current && lock.current !== 'Loading review…';
    const leave = (retire=false) => {
      if(lock.current==='Saving review…'){setNotice('Wait for the save to finish.');return false}
      if(pending() && !window.confirm('Discard unsaved changes to this trade review?'))return false;
      if(retire)active.current=false;
      return true;
    };
    guard.current=leave;
    const beforeChange=(e: Event)=>{if(!e.defaultPrevented && !leave()) e.preventDefault()};
    const beforeUnload=(e: BeforeUnloadEvent)=>{if(pending()){e.preventDefault();e.returnValue=''}};
    window.addEventListener('cova:before-account-change',beforeChange);window.addEventListener('beforeunload',beforeUnload);
    return () => {guard.current=null;window.removeEventListener('cova:before-account-change',beforeChange);window.removeEventListener('beforeunload',beforeUnload)};
  }, [dirty,guard]);
  async function save(){
    const target=access,ticket=generation.current; // A retained button cannot borrow a newer grant.
    if(!base || !draft || !dirty || lock.current || !active.current) return;
    if(!target.current()){setError('Not saved. Your trade or storage session changed. Reopen the review.');return}
    working('Saving review…');setError('');setNotice('');
    try {
      const version=await target.save(base.revision,draft);
      if(valid(ticket,target)){setBase(version);setDraft(version.review);returnToRead.current=phone;setEditing(false);setNotice(target.mode==='local'?'Saved on this device':'Saved to your account')}
    } catch(e){if(valid(ticket,target)) setError(`Not saved. ${errorMessage(e,'Try again.')}`)}
    finally{
      if(active.current && generation.current===ticket){
        if(!target.current())setError('Could not confirm this save. Your edits are still here. Reload to check the saved review.');
        working('');
      }
    }
  }
  const reload=()=>{if(!lock.current && (!dirty || window.confirm('Discard unsaved changes and reload the saved review?')))setRetry(n=>n+1)};
  async function adopt(){
    const target=access,ticket=generation.current;
    if(!base || !target.readLocal || lock.current || !valid(ticket,target))return;
    working('Reading device copy…');setError('');setNotice('');
    try {
      const local=await target.readLocal();
      if(!valid(ticket,target))return;
      if(!local.revision){setNotice('No saved device copy for this trade.');return}
      if((dirty || base.revision>0) && !window.confirm('Replace the open draft with the device copy? Your account review will not change until you save.'))return;
      setDraft(local.review);setMediaError('');setNotice('Unsaved device copy · save to your account');
    } catch(e){if(valid(ticket,target))setError(errorMessage(e,'Could not read the device copy.'))}
    finally{if(generation.current===ticket)working('')}
  }
  async function addFiles(files: File[]) {
    const target=access,ticket=generation.current;
    if(!draft || lock.current || !files.length || !valid(ticket,target)) return;
    setMediaError('');setNotice('');
    if(draft.images.length+files.length>3){setMediaError('A trade can have up to 3 screenshots. Remove one or choose fewer files.');return}
    working('Preparing screenshots…');
    try {
      const additions: TradeReview['images']=[];
      for (const file of files) {
        additions.push(await prepareTradeImage(file));
        // Decoding a file already selected by this editor is draft work, not a
        // read or write. It may finish after rotation but not after retirement.
        if(!active.current || generation.current!==ticket) return;
      }
      setDraft(d=>d && ({...d,images:[...d.images,...additions]}));
    } catch(e){if(active.current && generation.current===ticket)setMediaError(errorMessage(e,'Could not read this screenshot. Choose another image.'))}
    finally{if(generation.current===ticket)working('')}
  }
  useLayoutEffect(()=>{
    const node=root.current?.closest('dialog');
    const paste=(event: ClipboardEvent)=>{
      const files=Array.from(event.clipboardData?.files ?? []);
      if(files.length && !reader){event.preventDefault();void addFiles(files)}
    };
    node?.addEventListener('paste',paste);
    return ()=>node?.removeEventListener('paste',paste);
  });
  const zoomIndex=draft?.images.findIndex(image=>image.id===zoom) ?? -1;
  return <div className="tj-editor" ref={root} data-reader={reader||undefined}>
    {/* The nested draft shares ReviewEditor's login/account/trade lifetime, not the rotating grant. */}
    {draft && <TradeSetupControl compact={phone} access={access} currentName={currentName} blocked={dirty && access.mode==='cloud'?'Save your review before changing setup.':busy ? 'Wait for the review to finish.' : ''}/>}
    {draft && <div className="tj-columns">
      <section className="tj-gallery" aria-label="Screenshots">
        {!reader && <div className="tj-section-title"><h3>Screenshots</h3><span className="tj-count">{draft.images.length} / 3</span></div>}
        {!!draft.images.length && <div className="tj-images">{draft.images.map((image,i)=><figure className="tj-shot" key={image.id}>
          <button className="tj-thumb" type="button" aria-label={`View screenshot ${i+1}`} onClick={()=>setZoom(image.id)}><img src={image.data} alt=""/><Expand aria-hidden="true" size={15}/></button>
          {!reader && <figcaption><span>Screenshot {i+1}</span><button className="tj-remove" type="button" aria-label={`Remove screenshot ${i+1}`} disabled={!!busy} onClick={()=>{if(!lock.current && window.confirm(`Remove screenshot ${i+1} from this review? Save the review to keep this change.`)){setDraft(d=>d && ({...d,images:d.images.filter(img=>img.id!==image.id)}));setMediaError('');setNotice('')}}}>Remove</button></figcaption>}
        </figure>)}</div>}
        {(!reader || !draft.images.length) && <div className="tj-add" data-empty={!draft.images.length||undefined}><button type="button" data-tj-action="task" aria-describedby={reader?undefined:"tj-files-hint"} disabled={!!busy || draft.images.length>=3} onClick={()=>fileInput.current?.click()}><span className="tj-task-icon" aria-hidden="true"><ImagePlus size={16}/></span>{reader?'Add screenshot':'Add screenshots'}</button><input type="file" ref={fileInput} aria-label="Screenshot files" hidden multiple accept="image/png,image/jpeg,image/webp" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length && reader)setEditing(true);void addFiles(files)}}/>{!reader && <p id="tj-files-hint">Choose or paste PNG, JPEG or WebP. Up to 10 MiB each.</p>}</div>}
        {mediaError && <p className="tj-error" role="alert">{mediaError}</p>}
      </section>
      {reader ? <section className="tj-read-notes" aria-label="Debrief"><h3>Debrief</h3>{prompts.some(([key])=>draft[key].trim()) ? <dl>{prompts.filter(([key])=>draft[key].trim()).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{draft[key]}</dd></div>)}</dl> : <p>No debrief yet.</p>}</section> : <fieldset className="tj-prompts" disabled={!!busy && busy!=='Preparing screenshots…'}><legend>Debrief <small>Optional</small></legend>{prompts.map(([field,label])=><label key={field}><span>{label}</span><textarea aria-label={label} maxLength={1200} rows={2} placeholder="Add a note…" value={draft[field]} onChange={e=>{const value=e.target.value;setDraft(d=>d && ({...d,[field]:value}));setNotice('')}}/></label>)}</fieldset>}
    </div>}
    {draft && zoomIndex>=0 && <ScreenshotZoom data={draft.images[zoomIndex].data} number={zoomIndex+1} close={()=>setZoom(null)}/>}
    {!reader && base && access.mode==='cloud' && access.readLocal && <div className="tj-adopt"><button type="button" disabled={!!busy} onClick={adopt}>Use device copy</button></div>}
    {error && <div className="tj-error" role="alert">{error} <button type="button" disabled={!!busy} onClick={reload}>Reload saved review</button></div>}
    <footer className="tj-footer"><div><span className="tj-scope">{access.mode==='local'?<Monitor size={15} aria-hidden="true"/>:<Cloud size={15} aria-hidden="true"/>}{access.mode==='local'?'Device only':'Account storage'}</span><span role="status">{busy || notice || (dirty ? 'Unsaved changes' : base?.revision && !reader ? 'Saved review' : '')}</span></div>{reader && draft ? <button className="tj-read-edit" data-tj-action="task" type="button" ref={editButton} onClick={()=>{setNotice('');setEditing(true)}}><span className="tj-task-icon" aria-hidden="true"><Pencil/></span>Edit review</button> : (!reader && <>{phone && <button type="button" className="tj-read-cancel" data-tj-action="quiet" disabled={!!busy} onClick={cancelEdit}>Cancel</button>}<button type="button" className="tj-save" data-tj-action="commit" disabled={!draft || !dirty || !!busy} onClick={save}>{!dirty && !!base?.revision && !error && !busy && <Check size={15} aria-hidden="true"/>}Save review</button></>)}</footer>
  </div>;
}

export function ScreenshotZoom({data,number,close}:{data:string;number:number;close:()=>void}) {
  const node=useRef<HTMLDialogElement>(null), [actual,setActual]=useState(false);
  useLayoutEffect(()=>{const d=node.current!;d.showModal();return ()=>d.close()},[]);
  return createPortal(<dialog id="trade-journal-screenshot" className="tj-zoom" ref={node} aria-label={`Screenshot ${number}`} onCancel={e=>{e.preventDefault();e.stopPropagation();close()}}>
    <header><h3>Screenshot {number}</h3><button type="button" aria-pressed={actual} onClick={()=>setActual(v=>!v)}>{actual?'Fit to screen':'Actual size'}</button><button type="button" aria-label="Close screenshot" onClick={close}><X size={18}/></button></header>
    <div className="tj-pan" data-actual={actual || undefined} tabIndex={0} aria-label="Screenshot viewer"><img src={data} alt={`Trade screenshot ${number}`}/></div>
  </dialog>,document.body);
}
