import {useDailyDraftProtection, useJournalDraftEpoch} from './useJournalDraftEpoch';
import { journalDraftEditable, journalDraftCurrent, readDailyDraft, dailyDraftConflicts, saveJournalDraft, clearJournalDraft, type DailyJournalDraft } from "../lib/journalDrafts";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, BookOpen, CalendarDays, PencilLine, Plus, Paperclip, Search, X, Ellipsis, History, NotebookPen } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { groupJournalEntries, type Trade, type JournalEntryGroup } from '../lib/risk';
import { journalSummary, moneyText } from '../lib/journalAccuracy';
import { journalTradeAccount, type DailyJournalEntry } from '../lib/dailyJournal';
import { tradeAccountKey } from '../lib/tradovateHistory';
import { readJournalEditorDate, rememberJournalEditorDate } from '../lib/journalNavigation';
import { validJournalDate } from '../lib/manualTrades';
import { TradeJournalReview } from './TradeJournalReview';
import type { TradeReviewAccess } from '../lib/tradeReviewStore';
const isMobileJournal = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 850px)').matches;
export type JournalActions = {
  /** Public sample: in-memory only, no owner drafts or account navigation guards. */
  ephemeral?: boolean;
  accountStorage?: boolean;
  draftKey?: string;
  read: (date: string) => string;
  readEntry?: (date: string) => DailyJournalEntry;
  list?: () => (DailyJournalEntry & { date: string })[];
  reviewFor?: (tradeId: string) => TradeReviewAccess | null;
  save: (date: string, note: string, tradeId?: string | null, pickedAccount?: string) => boolean;
};
function resultText(group: JournalEntryGroup) {
  const money = journalSummary(group.rows).money;
  return money.status === 'available' ? `${money.totalCents > 0n ? '+' : ''}${moneyText(money.totalCents)}` : '—';
}
type Props = {
  initialDate: string; actions?: JournalActions; trades?: Trade[]; onOpenTrade?: (id: string) => void; onOpenJournal?: () => void; seamless?: boolean;
};
export function MiniJournal(props: Props) {
  const scope = !props.actions?.ephemeral && props.actions?.draftKey ? JSON.stringify(['daily', props.actions.draftKey, props.initialDate]) : undefined;
  const epoch = useJournalDraftEpoch(scope);
  return <MiniJournalEditor key={epoch} {...props} epoch={epoch}/>;
}
function MiniJournalEditor({ initialDate, actions, trades = [], onOpenTrade, onOpenJournal, seamless = false, epoch }: Props & {epoch: string}) {
  const read = (date: string) => actions?.readEntry?.(date) ?? { note: actions?.read(date) || '', tradeId: null };
  const [date, setDate] = useState(() => isMobileJournal() && !actions?.ephemeral ? readJournalEditorDate(actions?.draftKey, initialDate) : initialDate);
  const draftScope = (d: string) => !actions?.ephemeral && actions?.draftKey ? JSON.stringify(["daily",actions.draftKey,d]) : undefined;
  const [saved, setSaved] = useState(() => read(date));
  const [draft, setDraft] = useState(() => readDailyDraft(draftScope(date)));
  const unsafe = useDailyDraftProtection();
  const dirty = !!draft;
  const currentAccount = journalTradeAccount(trades, (draft ?? saved).tradeId);
  const entry = draft ?? { ...saved, base: saved.note, baseLink: saved.tradeId, tradeAccount: currentAccount };
  const conflict = draft && dailyDraftConflicts(draft, saved);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (actions?.ephemeral) return;
    const guard = (event: Event) => {
      if (event.defaultPrevented || !dirty || (!unsafe.current && !journalDraftCurrent(draftScope(date),epoch))) return;
      if (!window.confirm('Discard the unsaved journal note?')) { event.preventDefault(); return; }
      clearJournalDraft(draftScope(date),epoch);
      unsafe.current = false;
      setDraft(null);
    };
    window.addEventListener('cova:before-account-change', guard);
    return () => window.removeEventListener('cova:before-account-change', guard);
  }, [dirty, actions?.draftKey, actions?.ephemeral, date]);
  // Owner refs are committed in the parent's layout effect. Hydrate afterward,
  // but never replace a draft when the parent refreshes its guarded actions.
  useEffect(() => {
    const latest = read(date);
    setSaved(current => current.note === latest.note && current.tradeId === latest.tradeId ? current : latest);
  }, [actions, date, dirty]);
  const edit = (next: DailyJournalDraft) => {
    if (!journalDraftEditable(draftScope(date),epoch)) return;
    setDraft(next);
    unsafe.current = !actions?.ephemeral && !saveJournalDraft(draftScope(date), next,epoch);
    setStatus(actions?.ephemeral ? "Unsaved sample note" : unsafe.current ? "Draft is not backed up. Keep this page open." : "Unsaved changes · draft kept on this browser");
  };
  const [choosing, setChoosing] = useState(false);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(8);
  const attachButton = useRef<HTMLButtonElement>(null);
  const reduced = useReducedMotion();
  const groups = useMemo(() => groupJournalEntries(trades).reverse(), [trades]);
  const linked = currentAccount && currentAccount === entry.tradeAccount
    ? groups.find(group => group.rows.some(row => row.id === entry.tradeId)) : undefined;
  const matches = groups.filter(group => group.rows.some(row => `${row.date} ${row.market} ${row.side}`.toLowerCase().includes(query.trim().toLowerCase())));
  const closePicker = () => { setChoosing(false); attachButton.current?.focus(); };
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyShown, setHistoryShown] = useState(8);
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const previewEdit = useRef<HTMLButtonElement>(null);
  const restoreHistoryFocus = useRef(false);
  const [editing, setEditing] = useState(false);
  const showPreview = seamless && !!entry.note.trim() && !dirty && !editing;
  useLayoutEffect(() => {
    if (!historyOpen && restoreHistoryFocus.current) {
      restoreHistoryFocus.current = false;
      (showPreview ? previewEdit.current : noteInput.current)?.focus();
    }
  }, [historyOpen, showPreview]);
  useEffect(() => { if (editing) noteInput.current?.focus(); }, [editing]);
  const dayPicker=useRef<HTMLDialogElement>(null);
  const more=useRef<HTMLButtonElement>(null);
  const [tools,setTools]=useState(false);
  const [candidate,setCandidate]=useState(date);
  const daySetups=useMemo(()=>Array.from(new Set(trades.filter(t=>t.date===date).map(t=>t.setup?.trim()).filter(x=>x&&!/^(?:—|-|none|unassigned|unknown|not set|no setup)$/i.test(x)))),[date,trades]);
  const dateLabel=new Date(date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  const history = historyOpen ? actions?.list?.() ?? [] : [];
  const openDate = (next: string) => {
    unsafe.current = false;
    if (!actions?.ephemeral) rememberJournalEditorDate(actions?.draftKey, next);
    setDate(next); setSaved(read(next)); setDraft(readDailyDraft(draftScope(next)));
    setStatus(''); setChoosing(false); setHistoryOpen(false); setEditing(false);
  };
  const changeDate = (next: string) => {
    if (!validJournalDate(next) || next === date || !journalDraftCurrent(draftScope(date),epoch)) return;
    if (dirty) {
      if (isMobileJournal() && !actions?.ephemeral) {
        if (!saveJournalDraft(draftScope(date), entry,epoch)) { unsafe.current = true; setStatus('Draft is not backed up. Save this note before changing dates.'); return; }
      } else {
        if (!window.confirm('Discard the unsaved journal note?')) return;
        clearJournalDraft(draftScope(date),epoch);
      }
    }
    openDate(next);
  };
  const [selectedExists,setSelectedExists]=useState(false);
  const chooseCandidate=(next:string)=>{
    setCandidate(next);
    const saved=next===date?entry:validJournalDate(next)?read(next):null;
    setSelectedExists(!!saved?.note.trim()||!!saved?.tradeId);
  };
  const changeDay=()=>{
    if(!validJournalDate(candidate)||!journalDraftCurrent(draftScope(date),epoch)||dirty)return;
    dayPicker.current?.close();setHistoryOpen(false);
    if(candidate!==date) changeDate(candidate);
    setEditing(true);
  };
  const quickReview=!actions?.ephemeral&&!!actions?.reviewFor&&trades.length>0;
  const linkedId=linked?.rows.length===1?entry.tradeId:null;
  const save = () => {
    if (!actions || !draft || !journalDraftCurrent(draftScope(date), epoch)) return;
    const latest = read(date);
    if (dailyDraftConflicts(draft, latest)) {
      setSaved(latest);
      setStatus('Not saved.');
      return;
    }
    if (draft.tradeId && !linked) { setStatus('Remove the unavailable trade before saving.'); return; }
    const ok = draft.tradeId ? actions.save(date, draft.note, draft.tradeId, draft.tradeAccount)
      : actions.save(date, draft.note, null);
    if (!ok) {
      setStatus('Not saved. Reopen this account and try again.');
      return;
    }
    clearJournalDraft(draftScope(date), epoch);
    unsafe.current = false;
    setSaved({ note: draft.note, tradeId: draft.tradeId });
    setDraft(null);
    setStatus(actions.ephemeral ? 'Saved to this sample · resets on reload' : 'Saved');
    if (seamless) setEditing(false);
  };
  return <section className="astra-panel astra-journal mini-journal" data-journal-seamless={seamless || undefined} aria-labelledby="astra-journal-title">
    {seamless?<>
      <header className="qd-note-head"><h2 id="astra-journal-title">Journal</h2>
        {historyOpen?<button type="button" className="qd-link" onClick={()=>{restoreHistoryFocus.current=true;setHistoryOpen(false)}}>Close <X/></button>:
          showPreview?<button type="button" className="qd-link qd-new" aria-haspopup="dialog" onClick={()=>{chooseCandidate(new Date().toLocaleDateString('en-CA'));dayPicker.current?.showModal()}}><Plus/>New entry</button>:
          <input className="qd-note-date" aria-label="Journal date" type="date" value={date} onChange={event=>changeDate(event.target.value)} />}
      </header>
      <dialog className="qd-date-dialog" ref={dayPicker} aria-labelledby="qd-new-title" onClick={e=>{if(e.target===e.currentTarget)dayPicker.current?.close()}}>
        <form onSubmit={e=>{e.preventDefault();changeDay()}}>
          <header><h3 id="qd-new-title">New entry</h3><button className="qd-icon" aria-label="Close" type="button" onClick={()=>dayPicker.current?.close()}><X/></button></header>
          <input type="date" aria-label="Entry date" min="2000-01-01" max="2099-12-31" required value={candidate} onChange={e=>chooseCandidate(e.target.value)}/>
          <button type="submit" className="qd-write" disabled={!validJournalDate(candidate)||dirty}>{selectedExists?'Edit existing entry':'Write entry'}</button>
        </form>
      </dialog>
    </>:<><div className="astra-panel-heading"><h2 id="astra-journal-title"><BookOpen aria-hidden="true" />Journal</h2><input className="journal-desktop-date" aria-label="Journal date" type="date" value={date} onChange={event => changeDate(event.target.value)} /></div>
      <div className="journal-mobile-tools"><label className="journal-mobile-date"><span>Date</span><input aria-label="Journal date" type="date" value={date} onChange={event=>changeDate(event.target.value)} /></label>
      <button type="button" onClick={() => changeDate(new Date().toLocaleDateString('en-CA'))}>Today</button>
      {actions?.list && <button type="button" aria-expanded={historyOpen} aria-controls="journal-saved-notes" onClick={() => { setHistoryOpen(!historyOpen); setHistoryShown(8); }}>Saved notes</button>}</div></>}
    {historyOpen && <div className="journal-saved-notes" id="journal-saved-notes" role="region" aria-label="Saved journal notes">
      {history.slice(0, historyShown).map(saved => <button type="button" key={saved.date} data-journal-saved-date={saved.date} onClick={() => { changeDate(saved.date); restoreHistoryFocus.current = true; setHistoryOpen(false); }}><time dateTime={saved.date}>{new Date(saved.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</time><span>{saved.note.trim() || 'Attached trade'}</span></button>)}
      {!history.length && <p>No saved notes yet.</p>}
      {history.length > historyShown && <button type="button" onClick={() => setHistoryShown(n => n + 8)}>Show more notes</button>}
    </div>}
    {showPreview && !historyOpen && <div className="qd-preview">
      <div className="qd-note-meta"><time dateTime={date}><CalendarDays aria-hidden="true"/>{dateLabel}</time><button type="button" ref={previewEdit} className="qd-icon qd-edit" title="Edit note" aria-label="Edit note" onClick={()=>setEditing(true)}><PencilLine/></button></div>
      <h3>Session review</h3>
      <p className="qd-note-text">{entry.note}</p>
      {daySetups.length>0&&<div className="qd-setups" aria-label="Setups traded this session" role="list">{daySetups.slice(0,3).map(name=><span key={name} role="listitem" title={name}>{name}</span>)}</div>}
    </div>}
    <div className={seamless?'qd-editor':undefined} style={seamless?undefined:{display:'contents'}} hidden={showPreview||historyOpen}>
    <textarea hidden={showPreview} ref={noteInput} aria-label="Journal note" rows={3} maxLength={2000} placeholder={actions?.ephemeral ? 'What worked? What will you change next time?' : 'Session note'} value={entry.note} readOnly={!actions} onChange={event => { edit({ ...entry, note: event.target.value }); }} />
    <div className="journal-attachment-area" hidden={showPreview}>
      {entry.tradeId && <div className="journal-attached" data-journal-attachment>
        <button type="button" data-journal-linked-trade disabled={!linked || !onOpenTrade} onClick={() => linked && onOpenTrade?.(entry.tradeId!)}>
          <Paperclip aria-hidden="true" /><span>{linked ? <>{linked.rows[0].market} · {linked.rows[0].side}<small>{linked.rows[linked.rows.length - 1]?.date}{linked.rows.length > 1 ? ` · ${linked.rows.length} partial exits` : ''}</small></> : 'Attached trade is no longer available'}</span>
          {linked && <span className={linked.pnl < 0 ? 'astra-negative' : ''}>{resultText(linked)}</span>}
        </button>
        <button type="button" aria-label="Remove attached trade" onClick={() => { edit({ ...entry, tradeId: null, tradeAccount: undefined }); }}><X aria-hidden="true" /></button>
      </div>}
      <button ref={attachButton} className="journal-attach-button" type="button" disabled={!actions || !trades.length} aria-expanded={choosing} aria-controls="journal-trade-picker" onClick={() => { setChoosing(!choosing); setQuery(''); setShown(8); }}><Paperclip aria-hidden="true" />{entry.tradeId ? 'Change trade' : 'Attach trade'}</button>
      {choosing && <motion.div id="journal-trade-picker" className="journal-trade-picker" role="region" aria-label="Choose a trade" initial={reduced ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 550, damping: 38 }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePicker(); } }}>
        <label><Search aria-hidden="true" /><input autoFocus type="search" aria-label="Search saved trades" placeholder="Search symbol, side or date" value={query} onChange={event => { setQuery(event.target.value); setShown(8); }} /></label>
        <div className="journal-trade-options">{matches.slice(0, shown).map(group => <button type="button" key={group.id} data-journal-trade-option={group.rows[0].id} onClick={() => { edit({ ...entry, tradeId: group.rows[0].id, tradeAccount: tradeAccountKey(group.rows[0]) }); closePicker(); }}>
          <span>{group.rows[0].market} · {group.rows[0].side}<small>{group.rows[group.rows.length - 1]?.date}{group.rows.length > 1 ? ` · ${group.rows.length} partial exits` : ''}</small></span><span className={group.pnl < 0 ? 'astra-negative' : ''}>{resultText(group)}</span>
        </button>)}</div>
        {!matches.length && <p role="status">No matching saved trades.</p>}
        {matches.length > shown && <button className="journal-attach-button" type="button" onClick={() => setShown(value => value + 20)}>Show more trades</button>}
      </motion.div>}
    </div>
    <div className="mini-journal-footer" hidden={showPreview}><span role="status">{status || (dirty ? 'Unsaved changes' : actions?.ephemeral ? 'Sample note · resets on reload' : seamless ? '' : actions?.accountStorage ? 'Private · check account storage for sync status' : 'Private · saved on this browser')}</span>
    {conflict && <span role="alert">This entry changed elsewhere. Copy your draft before discarding it.</span>}
    <button className="astra-button" type="button" disabled={!actions || !dirty} onClick={save}>Save note</button>{seamless&&<button type="button" className="qd-cancel" onClick={()=>{
      if(!journalDraftCurrent(draftScope(date),epoch)||(dirty&&!window.confirm('Discard the unsaved journal note?')))return;
      if(dirty)clearJournalDraft(draftScope(date),epoch);
      openDate(read(date).note.trim() ? date : initialDate);
    }}>Cancel</button>}</div>
    </div>
    {seamless?<footer className="qd-note-foot">
      {onOpenJournal&&<button type="button" className="qd-link qd-open" onClick={onOpenJournal}>Open journal <ArrowRight/></button>}
      {(actions?.list||quickReview)&&<div className="qd-more" onKeyDown={e=>{if(e.key==='Escape'&&tools){e.stopPropagation();setTools(false);more.current?.focus()}}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))setTools(false)}}>
        <button type="button" className="qd-icon" title="Journal actions" aria-label="Journal actions" ref={more} aria-expanded={tools} onClick={()=>setTools(v=>!v)}><Ellipsis/></button>
        <div className="qd-pop" hidden={!tools}>
          {actions?.list&&<button type="button" onClick={()=>{setTools(false);setHistoryShown(8);setHistoryOpen(true);more.current?.focus()}}><History/>Saved notes</button>}
          {quickReview&&actions?.reviewFor&&<TradeJournalReview key={actions.draftKey} groups={groups} reviewFor={actions.reviewFor} initialTrade={linkedId} launcher={launch=><button type="button" aria-haspopup="dialog" onClick={()=>{setTools(false);if(more.current)launch(linkedId??'',more.current)}}><NotebookPen/>Review a trade</button>}/>}
        </div>
      </div>}
    </footer>:<>
    {onOpenJournal && <button className="tj-open-journal" type="button" data-tj-action="go" onClick={onOpenJournal}>Open journal<ArrowRight size={14} aria-hidden="true"/></button>}
    {!actions?.ephemeral && actions?.reviewFor && trades.length > 0 && <TradeJournalReview key={actions.draftKey} groups={groups} reviewFor={actions.reviewFor} initialTrade={linked?.rows.length === 1 ? entry.tradeId : null} />}
    </>}
  </section>;
}
