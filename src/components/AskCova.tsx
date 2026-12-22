import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { CoveeQuickChat } from './CoveeQuickChat';
import type { Section } from '../lib/appRoutes';
import { ArrowUp, SquarePen, MessageCircle, History, Pencil, Trash2, X, ChartNoAxesColumn, TrendingDown, ScanSearch, Layers2, ChevronDown } from 'lucide-react';
import type { Trade } from '../lib/risk';
import { ASK_COVA_QUESTIONS } from '../lib/askCova';
import { AskCovaDataEvidence } from './AskCovaDataEvidence';
import { askCovaVisibleNotices } from '../lib/askCovaNoticePresentation';
import { createAskCovaConversation, type AskCovaConversation as ChatContext, type AskCovaChatMessage } from '../lib/askCovaConversation';
import { MAX_ASK_COVA_INPUT } from '../lib/askCovaIntent';
import { deleteTranscript, eligibleMemory, hasTranscripts, mutateTranscripts, withheldTranscriptText, transcriptReader, transcriptStamp, type RecentTranscript, MAX_RECENT_THREADS, MAX_RECENT_TITLE, MAX_TRANSCRIPT_TURNS, readTranscripts, renameTranscript, transcriptKey, validRecentTitle, writeTranscript } from '../lib/askCovaRecentTranscripts';
import { askCovaAccessCurrent } from '../lib/askCovaClient';
import { requestAskCovaQuery, ASK_COVA_QUERY_TIMEOUT_MS } from '../lib/askCovaQueryClient';
import { TradeHistoryDialog } from './TradeHistoryDialog';
import {useCoveeHandoff} from './useCoveeHandoff';
import { CoveeColorProvider, CoveePalette, useFaceColor } from './CoveeColors';
import type { CoveeColors } from '../lib/coveeColors';
import { AskCovaTravelOrb } from './AskCovaTravelOrb';
import '../styles/askCova.css';
import '../styles/askCovaRecentActions.css';

export type AskCovaProps = {
  workspace?: {
    dock: HTMLElement;
    fullHost: HTMLElement | null;
    section: Section;
    openFull: () => void;
    controls: ReactNode;
    saved: ReactNode;
    editable: boolean;
  };
  colorRepository?: CoveeColors;
  visible?: boolean;
  interactionCurrent?: () => boolean;
  onClose?: () => void;
  accountLabel?: string;
  ownerId: string; account: string; range: 'today' | 'week' | 'all';
  trades: readonly Trade[]; ready: boolean;
  authorityKey?: string;
  onRangeChange?: (range: 'today' | 'week' | 'all') => void;
  captureAuthority?: () => Promise<(() => boolean) | null>;
  request?: typeof requestAskCovaQuery;
  ownerCurrent?: (owner: string) => boolean;
};
const MAX_EXCHANGES = MAX_TRANSCRIPT_TURNS;
// Keep longer drafts intact for full chat. Never cut a checked answer in
// the middle of a sentence or drop its qualifications to fit the popover.
const QUICK_QUESTION_LIMIT = 200;
const needsFullChat = (draft: string) => draft.length > QUICK_QUESTION_LIMIT || /[\r\n]/.test(draft);
// The first bubble mounts after the orb lands. Start its clock at that mount,
// not at Send or at network completion. Follow-ups use the same clock.
function typingPresentation(signal: AbortSignal) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let resolve!: () => void, timer: number | undefined, done = false;
  const finished = new Promise<void>(r => { resolve = r; });
  const finish = () => {
    if (done) return;
    done = true; window.clearTimeout(timer);
    signal.removeEventListener('abort',finish); motion.removeEventListener('change',preference); resolve();
  };
  const preference = () => { if (motion.matches) finish(); };
  signal.addEventListener('abort',finish,{once:true}); motion.addEventListener('change',preference);
  if (signal.aborted || motion.matches) finish();
  return {finished,finish,shown: () => {
    if (!done && timer === undefined) timer = window.setTimeout(finish,2000);
  }};
}
const SENSITIVE_MESSAGE = 'Remove credentials or raw account records before sending this message.';
const INVALID_MESSAGE = "I couldn't send that message. Try a shorter message without special control characters.";
type Reply = Extract<Awaited<ReturnType<typeof requestAskCovaQuery>>, { status: 'ok' }>['reply'];
function longReply(item: Exchange) {
  const answer = item.restored ?? item.local ?? item.reply?.paragraphs.join(' ') ?? '';
  return !!item.detailSource || answer.length > 360;
}
type Exchange = { id: number; text: string; restored?: string | null; savedCurrent?: () => boolean; previousSnapshotDigest?: string; context?: ChatContext; historyText?: string; historyDetailText?: string; fromComposer?: boolean; reply?: Reply; detailSource?: { exchange: Exchange; reply: Reply; contextDigest: string }; local?: string };

type Thread = { storageNotice:string; id: number; storageId: string | null; stamp: string | null; legacy: boolean; title?: string; exchanges: Exchange[]; selected: Exchange | null; error: string; draft: string };

function ReplyNotices({ notices, paragraphs, range }: { notices: readonly string[]; paragraphs: readonly string[]; range: string }) {
  const visible = askCovaVisibleNotices(notices, { range, paragraphs });
  return visible.length ? <p className="ask-cova-notice" data-cova-qualifiers>{visible.join(' ')}</p> : null;
}

/** Changing scope synchronously unmounts the old conversation and aborts its request. */
export function AskCova(props: AskCovaProps) {
  const chat = <ScopedAskCova key={JSON.stringify([props.ownerId,props.account,props.range,props.visible!==false])} {...props}/>;
  if (!props.colorRepository || props.visible === false) return chat;
  return <CoveeColorProvider key={props.ownerId} owner={props.ownerId} repository={props.colorRepository}
    current={() => (props.ownerCurrent ?? askCovaAccessCurrent)(props.ownerId)}>{chat}</CoveeColorProvider>;
}
function ScopedAskCova(props: AskCovaProps) {
  const scope = JSON.stringify([props.ownerId, props.account, props.range, props.ready, props.visible !== false, props.authorityKey, props.trades]);
  return <AskCovaConversation key={scope} {...props}/>;
}
function AskCovaConversation({ workspace, ownerId, account, range, trades, ready, visible = true, interactionCurrent = () => true, onClose, accountLabel, request = requestAskCovaQuery, captureAuthority, onRangeChange, ownerCurrent = askCovaAccessCurrent }: AskCovaProps) {
  const full = !workspace || workspace.section === 'ask-cova';
  const fullVisit = useRef(0);
  const [draft, setDraft] = useState('');
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const [selected, setSelected] = useState<Exchange | null>(null);

  const archive = useRef<Thread[]>([]); // Live objects never leave this mounted authority scope.
  const storageId = useRef<string | null>(null);
  const binding = useRef({stamp:null as string|null,legacy:false});
  const deleting = useRef<number|null>(null);
  const [removing, setRemoving] = useState(false);
  const [storageNotice, setStorageNotice] = useState('');
  const key = transcriptKey(ownerId, account, range);
  const [, refreshArchive] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deletePrompt, setDeletePrompt] = useState<{ id: number } | null>(null);
  const armedDelete = useRef(deletePrompt);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [renamePrompt, setRenamePrompt] = useState<{ id: number; initial: string; expected?: string } | null>(null);
  const armedRename = useRef(renamePrompt);
  const [renameError, setRenameError] = useState('');
  const recentNav = useRef<HTMLElement>(null);
  const historyToggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!historyOpen) return;
    const outside = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node) || historyToggle.current?.contains(target) || recentNav.current?.contains(target)) return;
      dismissDelete(); dismissRename(); setHistoryOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      // A nested confirmation or rename consumes the first Escape itself.
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault(); dismissDelete(); dismissRename(); setHistoryOpen(false);
      historyToggle.current?.focus({preventScroll:true});
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside,true);
    document.addEventListener('keydown',escape);
    return () => {
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside,true);
      document.removeEventListener('keydown',escape);
    };
  },[historyOpen]);
  const [animateDock, setAnimateDock] = useState(true);
  const [inFlight, setInFlight] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [evidenceReply, setEvidenceReply] = useState<Reply | null>(null);
  const [dataEvidence, setDataEvidence] = useState<Exchange | null>(null);
  const [noticeDetails, setNoticeDetails] = useState<ReadonlySet<number>>(new Set());
  const atLimit = exchanges.length >= MAX_EXCHANGES;
  const first = exchanges[0];
  const arriving = full && !!first && inFlight && !error;
  const {color} = useFaceColor();
  const handoff = useCoveeHandoff(visible && full,first?.id,arriving,selected?.id,
    !!selected && exchanges.some(item=>item.id===selected.id && !!item.reply),busy);
  const composerLocked = !ready || busy || removing || atLimit;
  const longQuickDraft = !full && needsFullChat(draft);
  const composer = useRef<HTMLTextAreaElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const followTail = useRef(true);
  useLayoutEffect(() => {
    // First send mounts the log at landing, not at dispatch. A long question
    // still needs its pending bubble in view, without interrupting a reader.
    if (!arriving && visible && followTail.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [exchanges, busy, visible, arriving, full, workspace?.fullHost]);
  const wasBusy = useRef(false);
  const restoreComposer = useRef(false);
  const sequence = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const typing = useRef<ReturnType<typeof typingPresentation> | null>(null);
  useLayoutEffect(() => {
    if (full) return;
    fullVisit.current++;
    setInFlight(false);
    setHistoryOpen(false);
    dismissDelete(); dismissRename();
    setDataEvidence(null); setEvidenceReply(null);
  }, [full]);
  useLayoutEffect(() => {
    // No typing bubble mounts when the dropdown closes during the glide.
    if (!full && busy) typing.current?.shown();
  }, [full, busy]);
  // Event authority is synchronous; React state below is only its rendered mirror.
  // Never copy rendered state back here: a batched handler may already have advanced it.
  const conversation = useRef({ epoch: 0, active: true, draft: '', title: undefined as string | undefined, exchanges: [] as Exchange[], selected: null as Exchange | null });
  const epoch = conversation.current.epoch;
  const authority = useRef(ownerCurrent);
  authority.current = ownerCurrent;
  const interaction = useRef(interactionCurrent);
  interaction.current = interactionCurrent;
  const capture = useRef(captureAuthority);
  capture.current = captureAuthority;
  function scopeCurrent() {
    try { return !!key && conversation.current.active && visible && ready && interaction.current() && authority.current(ownerId); }
    catch { return false; }
  }
  function restoredThread(t:RecentTranscript, savedCurrent:()=>boolean):Thread {
    const restored = t.turns.map(turn=>({id:++sequence.current,text:turn.question,restored:turn.answer,historyText:t.version===2 ? turn.memory : undefined,savedCurrent}));
    return {storageNotice:'',id:restored[0].id,storageId:t.id,stamp:transcriptStamp(t),legacy:t.version!==2,title:t.title,exchanges:restored,selected:null,error:'',draft:''};
  }
  useLayoutEffect(() => {
    conversation.current.active = true;
    let disposed = false;
    // Capture is a local saved-workspace readiness check, not the Ask context endpoint.
    async function restore() {
      if (!scopeCurrent()) return;
      const present=hasTranscripts(key);
      if (present===null) setStorageNotice('Browser storage is unavailable. New messages stay only for this visit.');
      if (!present) return;
      const origin = conversation.current.epoch;
      try {
        const saved = await capture.current?.();
        const valid = () => !disposed && currentEpoch(origin) && scopeCurrent() && saved?.() === true;
        if (!valid()) return;
        const recent = readTranscripts(key,valid);
        if (!valid()) return;
        if (!recent) { setStorageNotice('Couldn’t read saved chats in this browser. Existing storage was not changed.'); return; }
        const known = new Set([storageId.current,...archive.current.map(t=>t.storageId)]);
        for (const t of recent) {
          if (known.has(t.id)) continue;
          archive.current.push(restoredThread(t,saved!));
        }
        archive.current = archive.current.slice(0, MAX_RECENT_THREADS - (conversation.current.exchanges.length ? 1 : 0));
        if (recent.length) refreshArchive(n=>n+1);
      } catch { /* A failed authority capture cannot expose local transcripts. */ }
    }
    void restore();
    const recheck = (event?: Event) => {
      if ((!conversation.current.exchanges.length && !archive.current.length) || !checkAuthority()) return;
      if (event instanceof StorageEvent && event.key !== null && event.key !== key) return;
      // Reconcile membership and display labels only; never import a sibling's exchanges as live replies.
      const saved = (storageId.current ? conversation.current.exchanges : archive.current.find(t=>t.storageId)?.exchanges)?.find(t=>t.savedCurrent)?.savedCurrent;
      if (!saved) return;
      const stored = readTranscripts(key,()=>scopeCurrent() && saved());
      if (!stored) return; // Denied/corrupt storage is not proof of deletion.
      const titles = new Map(stored.map(t=>[t.id,t.title]));
      const kept = archive.current.filter(t=>!t.storageId || titles.has(t.storageId));
      let renamed = false;
      function syncTitle(thread: {title?:string}, id: string | null) {
        if (id && titles.has(id) && thread.title !== titles.get(id)) { thread.title = titles.get(id); renamed = true; }
      }
      syncTitle(conversation.current,storageId.current);
      for (const t of kept) syncTitle(t,t.storageId);
      if (kept.length !== archive.current.length) {
        archive.current = kept; refreshArchive(n=>n+1);
        if (armedDelete.current && armedDelete.current.id !== conversation.current.exchanges[0]?.id && !kept.some(t=>t.id===armedDelete.current?.id)) dismissDelete();
        if (armedRename.current && armedRename.current.id !== conversation.current.exchanges[0]?.id && !kept.some(t=>t.id===armedRename.current?.id)) dismissRename();
      } else if (renamed) refreshArchive(n=>n+1);
      if (storageId.current && !titles.has(storageId.current)) resetThread();
    };
    const hide = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      // A back/forward-cache entry preserves React itself. Never freeze an actionable proof or pending send.
      conversation.current.active = false;
      flushSync(clear);
    };
    const show = (event: PageTransitionEvent) => {
      if (event.persisted) { conversation.current.active = true; void restore(); } else recheck();
    };
    window.addEventListener('storage',recheck); window.addEventListener('focus',recheck);
    window.addEventListener('pagehide',hide); window.addEventListener('pageshow',show);
    return () => {
      disposed = true;
      window.removeEventListener('storage',recheck); window.removeEventListener('focus',recheck);
      window.removeEventListener('pagehide',hide); window.removeEventListener('pageshow',show);
      conversation.current.active = false;
      pending.current?.abort(); pending.current = null;
    };
  }, []);
  // A parent can rerender with revoked callbacks without changing a prop used by the scope key.
  useLayoutEffect(() => { if (conversation.current.exchanges.length || archive.current.length) checkAuthority(); });
  useEffect(() => {
    const completed = wasBusy.current && !busy;
    wasBusy.current = busy;
    // Do not steal focus if the user moved to an older reply or evidence dialog.
    if (completed && visible && interactionCurrent() && restoreComposer.current && document.activeElement === document.body && !document.querySelector('dialog[open]')) composer.current?.focus({ preventScroll: true });
  }, [busy]);
  useEffect(() => {
    if (!visible) { restoreComposer.current = false; setEvidenceReply(null); setDataEvidence(null); }
  }, [visible]);
  function clear() {
    archive.current = [];
    refreshArchive(n=>n+1);
    resetThread();
  }
  function resetThread() {
    const current = conversation.current;
    dismissDelete(); dismissRename(); current.title = undefined;
    storageId.current = null; binding.current = {stamp:null,legacy:false}; deleting.current=null; setRemoving(false); setStorageNotice('');
    current.epoch++; current.draft = ''; current.exchanges = []; current.selected = null;
    pending.current?.abort(); pending.current = null;
    restoreComposer.current = false;
    setDraft(''); setExchanges([]); setSelected(null); setError(''); setEvidenceReply(null); setDataEvidence(null); setBusy(false);
    setNoticeDetails(new Set()); setAnimateDock(true); setInFlight(false); setHistoryOpen(false);
  }
  function currentEpoch(origin: number) {
    return conversation.current.active && conversation.current.epoch === origin;
  }
  function checkAuthority() {
    if (!conversation.current.active) return false;
    // Restored turns share one captured authority. Do not rescan saved workspace state per paragraph.
    const verified = new Set<() => boolean>();
    const stale = (item: Exchange) => {
      if (!item.savedCurrent) return !!item.reply || item.restored !== undefined;
      if (verified.has(item.savedCurrent)) return false;
      verified.add(item.savedCurrent);
      try { return !item.savedCurrent(); } catch { return true; }
    };
    const authorized = scopeCurrent();
    const savedChanged = authorized && (conversation.current.exchanges.some(stale) || archive.current.some(thread => thread.exchanges.some(stale)));
    if (authorized && !savedChanged) return true;
    clear();
    setError(savedChanged ? 'Your saved account data changed. Ask again to use the updated data.' : 'Your session changed. Sign in again to ask Covee.');
    return false;
  }
  function switchThread(id?: number) {
    if (!currentEpoch(epoch) || !checkAuthority() || pending.current || deleting.current!==null) return;
    dismissDelete(); dismissRename();
    const current = conversation.current;
    if (id !== undefined && current.exchanges[0]?.id === id) { setHistoryOpen(false); composer.current?.focus(); return; }
    const target = id === undefined ? undefined : archive.current.find(t => t.id === id);
    if (id !== undefined && !target) return;
    const archivedExchanges = current.exchanges;
    const first = archivedExchanges[0];
    const others = archive.current.filter(t => t.id !== id);
    if (first) others.unshift({ storageNotice, id:first.id, storageId:storageId.current, ...binding.current, title:current.title, exchanges:archivedExchanges, selected:current.selected, error, draft:current.draft });
    archive.current = others.slice(0, MAX_RECENT_THREADS - (target ? 1 : 0));
    resetThread();
    if (target) {
      storageId.current = target.storageId; binding.current = {stamp:target.stamp,legacy:target.legacy}; current.title = target.title;
      current.exchanges = target.exchanges; current.selected = target.selected; current.draft = target.draft;
      setExchanges(target.exchanges); setSelected(target.selected); setDraft(target.draft); setError(target.error); setStorageNotice(target.storageNotice);
      setAnimateDock(false);
    }
    followTail.current = true; composer.current?.focus({ preventScroll:true });
  }
  function canAppend() {
    const current = conversation.current;
    return interactionCurrent() && current.active && ready && deleting.current!==current.exchanges[0]?.id && !pending.current && current.exchanges.length < MAX_EXCHANGES;
  }
  function reconcileConflict(saved:()=>boolean, latest?:RecentTranscript) {
    if (!scopeCurrent() || !saved()) return;
    const draft = conversation.current.selected?.text ?? conversation.current.draft;
    resetThread();
    if (latest) {
      const t = restoredThread(latest,saved);
      storageId.current=t.storageId; binding.current={stamp:t.stamp,legacy:t.legacy};
      Object.assign(conversation.current,{exchanges:t.exchanges,title:t.title,draft});
      setExchanges(t.exchanges); setDraft(draft); setAnimateDock(false);
      setError('This chat changed in another tab. Review the updated messages, then send again.');
    } else setError('This chat was deleted or removed from recent chats in another tab.');
  }
  async function persist(savedCurrent:()=>boolean) {
    const origin=conversation.current.epoch;
    const current=()=>currentEpoch(origin) && scopeCurrent() && savedCurrent();
    if (!current()) return false;
    const result = await mutateTranscripts<ReturnType<typeof writeTranscript>>(key,current,()=>{
      const turns = conversation.current.exchanges.map(item=>{
        const r=item.reply;
        const answer=r ? [...r.paragraphs,...askCovaVisibleNotices(r.scopeNotices,{range,paragraphs:r.paragraphs})].join('\n\n')
          : item.restored ?? item.local ?? item.detailSource?.reply.detail.join('\n\n') ?? null;
        return {question:item.text,answer,memory:item.historyText};
      });
      const id=storageId.current ?? crypto.randomUUID();
      const result=writeTranscript(key,id,turns,current,binding.current.stamp,conversation.current.title);
      if (result.status==='written') {
        storageId.current=id; binding.current.stamp=result.stamp;
        // Opening an old chat only changes its position on screen. Evict by the
        // IDs committed under the storage lock, retaining drafts and live proof.
        const rank = new Map(result.savedIds.map((key,index)=>[key,index]));
        const kept = archive.current.filter(t=>!t.storageId || rank.has(t.storageId));
        const saved = kept.filter(t=>t.storageId).sort((a,b)=>rank.get(a.storageId!)! - rank.get(b.storageId!)!);
        let next=0;
        archive.current = kept.map(t=>t.storageId ? saved[next++] : t).slice(0, MAX_RECENT_THREADS - 1);
        refreshArchive(n=>n+1);
      }
      return result;
    },{status:'unavailable'});
    if (!current()) return false;
    if (result.status==='changed' || result.status==='missing') {
      const latest=readTranscripts(key,current)?.find(t=>t.id===storageId.current);
      reconcileConflict(savedCurrent,latest); return false;
    }
    if (result.status==='unavailable') setStorageNotice('Browser storage is unavailable or full. New messages may stay only for this visit.');
    else if (result.status==='omitted' || (result.status==='written' && result.partial)) setStorageNotice('Sensitive or oversized text stays out of saved chat memory.');
    else setStorageNotice('');
    return true;
  }
  function dismissRename() {
    armedRename.current = null; setRenamePrompt(null); setRenameError('');
  }
  function armRename(id: number) {
    if (!currentEpoch(epoch) || !checkAuthority()) return;
    if (armedRename.current?.id === id) {
      recentNav.current?.querySelector<HTMLInputElement>('.ask-recent-editor input')?.focus(); return;
    }
    const target = conversation.current.exchanges[0]?.id === id ? conversation.current : archive.current.find(t=>t.id===id);
    if (!target) return;
    dismissDelete(); const prompt = { id, initial:target.title ?? target.exchanges[0].text, expected:target.title };
    armedRename.current = prompt; setRenamePrompt(prompt); setRenameError('');
  }
  function finishRename(prompt: NonNullable<typeof renamePrompt>) {
    if (armedRename.current !== prompt || !currentEpoch(epoch) || !checkAuthority()) return;
    dismissRename();
    recentNav.current?.querySelector<HTMLButtonElement>(`[data-recent-id="${prompt.id}"] .ask-recent-edit`)?.focus({preventScroll:true});
  }
  async function saveRename(prompt: NonNullable<typeof renamePrompt>, value: FormDataEntryValue | null) {
    if (armedRename.current !== prompt || !currentEpoch(epoch) || !checkAuthority()) return;
    const title = typeof value === 'string' ? value.trim() : '';
    if (!validRecentTitle(title)) { setRenameError(`Use a title of 1–${MAX_RECENT_TITLE} characters without sensitive information.`); return; }
    const archived = archive.current.find(t=>t.id===prompt.id);
    const target = archived ?? (conversation.current.exchanges[0]?.id===prompt.id ? conversation.current : null);
    if (!target) return;
    const id = archived ? archived.storageId : storageId.current;
    const saved = target.exchanges.find(item=>item.savedCurrent)?.savedCurrent;
    if (id) {
      const current=()=>armedRename.current===prompt && currentEpoch(epoch) && scopeCurrent() && saved?.()===true;
      const result = await mutateTranscripts<ReturnType<typeof renameTranscript>>(key,current,()=>renameTranscript(key,id,title,prompt.expected,current),{status:'unavailable'});
      if (!current()) return;
      if (result.status === 'changed') {
        target.title = result.title; setRenameError('The title changed in another tab. Cancel and reopen to edit the new title.'); return;
      }
      if (result.status !== 'saved') { setRenameError('Couldn’t save the title in this browser. Try again.'); return; }
    }
    target.title = title; finishRename(prompt);
  }
  function dismissDelete() {
    armedDelete.current = null; setDeletePrompt(null); setDeleteFailed(false);
  }
  function armDelete(id: number) {
    if (!currentEpoch(epoch) || !checkAuthority()) return;
    dismissRename();
    const prompt = { id };
    armedDelete.current = prompt; setDeletePrompt(prompt); setDeleteFailed(false);
  }
  function cancelDelete(prompt: { id: number }) {
    if (armedDelete.current !== prompt || !currentEpoch(epoch) || !checkAuthority()) return;
    dismissDelete();
    recentNav.current?.querySelector<HTMLButtonElement>(`[data-recent-id="${prompt.id}"] .ask-recent-delete`)?.focus();
  }
  async function confirmDelete(prompt: { id: number }) {
    if (armedDelete.current !== prompt || !currentEpoch(epoch) || !checkAuthority()) return;
    const active = conversation.current.exchanges[0]?.id === prompt.id;
    const target = active ? { storageId: storageId.current, exchanges: conversation.current.exchanges } : archive.current.find(t => t.id === prompt.id);
    if (!target || deleting.current!==null) return;
    deleting.current=prompt.id; // Retained Send/retry must lose authority in this task, before the lock.
    if (active) { setRemoving(true); pending.current?.abort(); pending.current=null; setBusy(false); }
    const saved = target.exchanges.find(item => item.savedCurrent)?.savedCurrent;
    if (target.storageId) {
      const current=()=>armedDelete.current===prompt && currentEpoch(epoch) && scopeCurrent() && saved?.()===true;
      const id=target.storageId;
      const removed=await mutateTranscripts(key,current,()=>deleteTranscript(key,id,current),false);
      if (deleting.current===prompt.id) { deleting.current=null; setRemoving(false); }
      if (!current()) return;
      if (!removed) { setDeleteFailed(true); return; } // Keep a failed row for retry.
    } else deleting.current=null;
    if (active) {
      resetThread(); // Revoke this epoch and abort synchronously, before React removes old controls.
      requestAnimationFrame(() => { if (conversation.current.active && document.activeElement === document.body) composer.current?.focus(); });
    } else {
      archive.current = archive.current.filter(t => t.id !== prompt.id);
      dismissDelete(); refreshArchive(n=>n+1);
      const other = recentNav.current?.querySelector<HTMLButtonElement>(`[data-recent-id]:not([data-recent-id="${prompt.id}"]) .ask-recent-delete`);
      (other ?? composer.current)?.focus({preventScroll:true});
    }
  }
  function append(exchange: Exchange) {
    if (!canAppend()) return false;
    handoff.prepare(exchange.id, !conversation.current.exchanges.length);
    followTail.current = true;
    conversation.current.exchanges = [...conversation.current.exchanges, exchange];
    setExchanges(conversation.current.exchanges);
    return true;
  }
  async function ask(exchange: Exchange, origin: number) {
    const visit = fullVisit.current;
    const dispatchAllowed = () => !workspace || !full ||
      (visit === fullVisit.current && window.location.hash === '#ask-cova');
    const ownsExchange = () => currentEpoch(origin) && conversation.current.selected?.id === exchange.id
      && conversation.current.exchanges.some(item => item.id === exchange.id);
    if (!interactionCurrent() || deleting.current===conversation.current.exchanges[0]?.id || !exchange.context || !ownsExchange() || pending.current || conversation.current.exchanges.some(item => item.id === exchange.id && item.reply) || !checkAuthority()) return;
    restoreComposer.current = exchange.fromComposer === true;
    const controller = new AbortController(); pending.current = controller;
    const presentation = typingPresentation(controller.signal); typing.current = presentation;
    const ownsRequest = () => ownsExchange() && pending.current === controller && !controller.signal.aborted;
    const expire = () => {
      if (!ownsRequest() || !checkAuthority()) return;
      controller.abort(); pending.current = null; setBusy(false);
      setError('That took too long. You can try again when you’re ready.');
    };
    let timer = window.setTimeout(expire, ASK_COVA_QUERY_TIMEOUT_MS);
    setError(''); setBusy(true);
    try {
      const savedCurrent = await captureAuthority?.();
      if (!ownsRequest() || !checkAuthority()) return;
      if (!interactionCurrent()) return;
      if (!savedCurrent || !savedCurrent()) { setError('Let your saved account data finish syncing, then ask again.'); return; }
      // Capture has its own watchdog. Start one shared post-capture deadline so
      // the UI cannot expire a reply earlier than the actual client's contract.
      window.clearTimeout(timer);
      const requestEnd = performance.now() + ASK_COVA_QUERY_TIMEOUT_MS;
      timer = window.setTimeout(expire, Math.max(0, requestEnd - performance.now()));
      exchange.savedCurrent = savedCurrent;
      const authorized = () => ownsRequest() && scopeCurrent() && savedCurrent();
      if (!await persist(savedCurrent) || !authorized()) return;
      const read = transcriptReader(key,authorized);
      const current = () => {
        if (!authorized()) return false;
        if (!storageId.current) return true; // Brand-new visit-only chat; no saved history was imported.
        const threads = read();
        if (!threads) { if (authorized()) setError('Couldn’t verify this saved chat in this browser. Try again when storage is available.'); return false; }
        const t=threads.find(t=>t.id===storageId.current);
        if (!t || transcriptStamp(t)!==binding.current.stamp) { reconcileConflict(savedCurrent,t); return false; }
        return true;
      };
      if (!current()) return;
      const response = await request({ owner: ownerId, account, range,
        requestId: crypto.randomUUID(), conversation: exchange.context, previousSnapshotDigest: exchange.previousSnapshotDigest }, controller.signal, undefined, current, requestEnd, dispatchAllowed);
      if (!current() || !checkAuthority()) return;
      if (response.status !== 'ok') { if ('revokeHistory' in response && response.revokeHistory) clear(); setError(response.message); return; }
      const checked = response.reply, historyText = response.historyText;
      if (!checked || !historyText) throw Error('Unchecked answer');
      window.clearTimeout(timer); // Data arrived: the network watchdog no longer owns the clock.
      await presentation.finished;
      if (!ownsRequest() || !checkAuthority() || !current()) return;
      // The v4 renderer issues checked detail paragraphs under the same scoped cell/quote
      // policy as the main history text. Custom adapters must supply their own projection;
      // their display paragraphs may contain private UI-only labels. No DOM or proof objects.
      const detail = 'historyDetailText' in response ? response.historyDetailText :
        request === requestAskCovaQuery ? checked.detail.join('\n\n') : undefined;
      const historyDetailText = eligibleMemory('Tell me more',detail) ? detail : undefined;
      conversation.current.exchanges = conversation.current.exchanges.map(item => item.id === exchange.id ? { ...item, reply: checked, historyText, historyDetailText } : item);
      if (await persist(savedCurrent) && ownsRequest()) setExchanges(conversation.current.exchanges);
    } catch {
      if (ownsRequest() && checkAuthority()) setError("I couldn't check that answer. Your trades are unchanged. Try again when you're ready.");
    } finally {
      presentation.finish(); if (typing.current === presentation) typing.current = null;
      window.clearTimeout(timer);
      if (ownsRequest() && checkAuthority()) {
        pending.current = null; setBusy(false);
      }
    }
  }

  function choose(text: string, fromComposer = false) {
    if (!canAppend()) return;
    if (!currentEpoch(epoch) || !checkAuthority()) return;
    // Snapshot only complete, successfully checked exchanges in this scope/epoch.
    // Never reconstruct model history from rendered text (which contains private aliases).
    const history = conversation.current.exchanges.flatMap<AskCovaChatMessage>(item => eligibleMemory(item.text,item.historyText)
      ? [{ role: 'user', content: item.text }, { role: 'assistant', content: item.historyText }] : []);
    const context = createAskCovaConversation(text, history);
    if (!context) { setError(INVALID_MESSAGE); return; }
    const previousSnapshotDigest = [...conversation.current.exchanges].reverse().find(item => item.reply)?.reply?.snapshotDigest;
    const exchange = { id: ++sequence.current, text, context, fromComposer, previousSnapshotDigest };
    const firstSend = conversation.current.exchanges.length === 0;
    if (!append(exchange)) return;
    if (firstSend && full && !matchMedia('(prefers-reduced-motion: reduce)').matches) setInFlight(true);
    conversation.current.selected = exchange;
    setSelected(exchange); setError('');
    void ask(exchange, epoch);
  }
  function checkedReply(exchange: Exchange, origin: number) {
    return currentEpoch(origin) && checkAuthority() && !!exchange.reply && exchange.savedCurrent?.() === true
          && conversation.current.exchanges.some(item => item.id === exchange.id && item.reply === exchange.reply);
  }
  function followUp(exchange: Exchange, origin: number, kind: 'detail' | 'trades', text: string) {
    if (!checkedReply(exchange, origin) || !canAppend()) return;
    const reply = exchange.reply!;
    if (kind === 'detail' && !reply.detail.length) return;
    const local = reply.tradeIds.length ? 'These are the trades behind that answer.' : 'There are no trades behind that answer.';
    if (!append({ id: ++sequence.current, text, savedCurrent:exchange.savedCurrent, ...(kind === 'detail' ? { historyText:exchange.historyDetailText, detailSource: {exchange, reply, contextDigest: reply.contextDigest} } : {local, historyText:local}) })) return;
    if (kind === 'trades' && reply.tradeIds.length) setEvidenceReply(reply);
    void persist(exchange.savedCurrent!);
  }
  function send(origin: number) {
    const current = conversation.current;
    if (!full && needsFullChat(current.draft)) return;
    const text = current.draft.trim();
    if (!currentEpoch(origin) || !text || text.length > MAX_ASK_COVA_INPUT || !canAppend()) return;

    if (!checkAuthority()) return;
    if (withheldTranscriptText(text)) { setError(SENSITIVE_MESSAGE); return; }
    current.draft = ''; setDraft('');
    const latest = [...current.exchanges].reverse().find(item => item.reply && item.historyText);
    // Explicit evidence navigation stays local; normal typed follow-ups go to the model.
    if (/^(?:which|show|view)(?: the)? trades[.!?]?$/i.test(text) && latest) {
      if (!full && workspace) { current.draft = text; setDraft(text); workspace.openFull(); return; }
      followUp(latest, origin, 'trades', text); return;
    }
    choose(text, true);
  }
  const evidence = evidenceReply ? evidenceReply.snapshot.workspaceRecords.filter(record => record.kind === 'trade' && !record.deletedAt && evidenceReply.tradeIds.includes(record.recordId)).map(record => record.payload as unknown as Trade) : [];
  // The checked reply has no clarification/approval flag. Never infer one from prose.
  const orbState = busy ? 'pending' : error === INVALID_MESSAGE ? 'needs-input' : error ? 'error' : exchanges.some(item => item.reply) ? 'success' : 'idle';
  const stateLabel = orbState === 'needs-input' ? 'A new message is needed.' : error ? 'Couldn’t finish this request.' : orbState === 'success' ? 'Answer ready.' : ready ? 'Ready when you are.' : 'Waiting for saved data.';
  const threadVisible = !!first && !arriving;
  const activeTitle = conversation.current.title ?? first?.text;
  const threads = [...(first ? [{ id:first.id, title:activeTitle! }] : []), ...archive.current.map(t => ({id:t.id,title:t.title ?? t.exchanges[0].text}))].slice(0, MAX_RECENT_THREADS);
  const status = <p className="ask-cova-state" role="status">{stateLabel}</p>;
  const questions = <div className="ask-cova-questions" aria-label="Questions for Covee">{ASK_COVA_QUESTIONS.map(item =>
    <button className="astra-button" type="button" key={item.id} disabled={composerLocked} onClick={() => choose(item.label)}>
      {item.id === 'review_results' ? <ChartNoAxesColumn aria-hidden="true"/> : item.id === 'explain_drawdown' ? <TrendingDown aria-hidden="true"/> : <ScanSearch aria-hidden="true"/>}
      <span>{item.label}</span>
    </button>)}</div>;
  const rangeLabel = range === 'all' ? 'All trades' : range === 'week' ? 'Last 7 days' : 'Latest session';
  const restoredNotice = <>{exchanges.some(item=>item.restored !== undefined) && <p className="ask-cova-notice">{binding.current.legacy ? 'Older display-only chat · Reopening never shares its earlier messages.' : 'Saved transcript · Earlier messages can be used when you send here. They are read-only, not current evidence.'}</p>}</>;
  const messages = <>
      {(full ? exchanges : exchanges.slice(-1)).map(exchange => <div className="ask-cova-exchange" key={exchange.id} data-turn={exchange.id}>
        <p className="ask-cova-question"><span className="sr-only">You: </span>{exchange.text}</p>
        {!full && longReply(exchange) ? <p className="ask-cova-notice">Open full chat to read the complete answer.</p> : <>
        {exchange.restored && <div className="ask-cova-reply" data-cova-restored>{exchange.restored.split('\n\n').map((text,i)=><p key={i}>{text}</p>)}</div>}
        {exchange.detailSource && exchange.detailSource.contextDigest === exchange.detailSource.reply.contextDigest && conversation.current.exchanges.some(item => item.id === exchange.detailSource!.exchange.id && item.reply === exchange.detailSource!.reply) && <div className="ask-cova-reply">{exchange.detailSource.reply.detail.map((text,index)=><p data-cova-detail key={index}>{text}</p>)}</div>}
        {exchange.local && <div className="ask-cova-reply"><p data-cova-local>{exchange.local}</p></div>}
        {exchange.reply && <div className="ask-cova-response" role="group" aria-label={`Covee reply to ${exchange.text}`} data-cova-reply={exchange.id}>
          <div className="ask-cova-reply">{exchange.reply.paragraphs.map((text,index)=><p data-cova-answer key={index}>{text}</p>)}<ReplyNotices notices={exchange.reply.scopeNotices} paragraphs={exchange.reply.paragraphs} range={range}/></div>
          {full && <div className="ask-cova-actions">
            {exchange.reply.supports.some(s => s.kind !== 'trade') && <button className="astra-text-link" type="button" onClick={() => { if (checkedReply(exchange, epoch)) setDataEvidence(exchange); }}>Show saved data</button>}
            {exchange.reply.tradeIds.length > 0 && <button className="astra-text-link" type="button" onClick={() => { if (checkedReply(exchange, epoch)) setEvidenceReply(exchange.reply!); }}>Show trades</button>}
            {exchange.reply.detail.length > 0 && <button className="astra-text-link" type="button" disabled={busy || atLimit} onClick={() => followUp(exchange, epoch, 'detail', 'Tell me more')}>Tell me more</button>}
            {exchange.reply.scopeNotices.length > 0 && <button className="astra-text-link" type="button" aria-expanded={noticeDetails.has(exchange.id)} aria-controls={`cova-notices-${exchange.id}`} onClick={() => {
              if (!checkedReply(exchange, epoch)) return;
              setNoticeDetails(current => { const next = new Set(current); if (next.has(exchange.id)) next.delete(exchange.id); else next.add(exchange.id); return next; });
            }}>Answer details</button>}
          </div>}
          {full && exchange.reply.scopeNotices.length > 0 && <div id={`cova-notices-${exchange.id}`} className="ask-cova-reply" hidden={!noticeDetails.has(exchange.id)}>{exchange.reply.scopeNotices.map(notice => <p className="ask-cova-notice" key={notice}>{notice}</p>)}</div>}
        </div>}
        </>}
        {busy && selected?.id === exchange.id && <div ref={node => { if (node) typing.current?.shown(); }} className="ask-cova-typing" role="status" aria-live="polite" aria-atomic="true" data-cova-processing>
          <span className="sr-only">Covee is typing.</span><span className="ask-cova-dots" aria-hidden="true" style={{color}}><i/><i/><i/></span>
        </div>}
      </div>)}
  </>;
  const feedback = <>
    {storageNotice && <p className="ask-cova-notice" role="status">{storageNotice}</p>}
    {error && <div className="ask-cova-error"><p role="status">{error}</p>{selected && error!==SENSITIVE_MESSAGE && <button className="astra-text-link" type="button" onClick={() => void ask(selected, epoch)}>Try again</button>}</div>}
    {atLimit && <p className="ask-cova-notice" role="status">This chat has reached its browser limit of {MAX_EXCHANGES} exchanges. Your earlier messages are still here.</p>}
  </>;
  const messageBox = <>
    <form className="ask-cova-composer" onSubmit={event => { event.preventDefault(); send(epoch); }}>
      <textarea ref={composer} aria-label="Message Covee" placeholder={full ? "Message Covee" : "Ask a quick question"} rows={1} maxLength={MAX_ASK_COVA_INPUT} value={draft} disabled={composerLocked} onChange={event => { if (interactionCurrent() && currentEpoch(epoch) && deleting.current!==conversation.current.exchanges[0]?.id) { conversation.current.draft = event.target.value; setDraft(event.target.value); } }} onKeyDown={event => {
        if (event.key === 'Enter' && (!full || !event.shiftKey) && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); send(epoch); }
      }} />
      {full && (workspace ? <div className="ask-cova-scope">{workspace.controls}</div>
        : accountLabel && <div className="ask-cova-scope"><Layers2 aria-hidden="true"/><span title={accountLabel}>{accountLabel}</span><span>·</span><span>{rangeLabel}</span></div>)}
      <button className="astra-button" type="submit" aria-label="Send message" disabled={!draft.trim() || composerLocked || longQuickDraft}><ArrowUp aria-hidden="true" /></button>
    </form>

    <details className="ask-cova-privacy"><summary>Data shared <span>· Sent for AI responses</span><ChevronDown aria-hidden="true"/></summary><p className="ask-cova-notice">Your message, recent Covee chat, and relevant saved account data, including notes and rules, are sent for AI responses. Sending in a reopened chat can include selected earlier messages from that chat. This browser keeps the eight most recent chats, up to {MAX_EXCHANGES} exchanges each, subject to available space. Older display-only transcripts are not shared. Only your selected account and date range are used; current rules are owner-wide.</p></details>
  </>;

  // Change only the presentation. The active request, draft, and checked
  // transcript above have one owner for the entire account/range visit.
  if (workspace && !full) return <CoveeQuickChat key={workspace.section} dock={workspace.dock}
    state={orbState} account={accountLabel} range={rangeLabel} editable={workspace.editable} onOpenFull={workspace.openFull}>
    <div className="covee-quick-log" aria-live="polite">
      {!ready ? <p className="ask-cova-notice">Waiting for saved data.</p> : first ? <>{restoredNotice}{messages}</> : null}
      {feedback}
    </div>
    {longQuickDraft && <p role="status" className="ask-cova-notice">Quick questions fit on one line, up to {QUICK_QUESTION_LIMIT} characters. Open full chat to keep writing.</p>}
    {messageBox}
  </CoveeQuickChat>;

  const page = <section ref={handoff.root} data-layout={first ? 'thread' : 'welcome'} className="ask-cova" aria-labelledby="ask-cova-title" data-ask-cova data-thread-active={threadVisible} data-orb-arriving={arriving} data-history-open={historyOpen}>
    <header className="ask-inbox-bar">
      <h1 id="ask-cova-title" className="sr-only">Covee</h1>
      {!workspace && <div className="ask-inbox-brand"><span data-orb-dock aria-hidden="true"/></div>}
      <div className="ask-thread-head">
        {threadVisible && <><h2 title={activeTitle}>{activeTitle}</h2>{workspace?.saved}</>}
      </div>
      <div className="ask-chat-tools">
        <CoveePalette current={() => currentEpoch(epoch) && interactionCurrent() && authority.current(ownerId)} />
        <button ref={historyToggle} className="ask-icon ask-history-toggle" type="button" title="Conversation history" aria-label="Conversation history" aria-controls="cova-history" aria-expanded={historyOpen} onClick={() => { if (currentEpoch(epoch) && checkAuthority()) { dismissDelete(); dismissRename(); setHistoryOpen(v=>!v); } }}><History aria-hidden="true"/><span>History</span></button>
        <nav hidden={!historyOpen} ref={recentNav} className="ask-inbox-history" id="cova-history" aria-label="Recent conversations"
        onKeyDownCapture={e=>e.currentTarget.setAttribute('data-recent-keyboard','')}
        onFocusCapture={e=>{if(e.target.matches(':focus-visible')) e.currentTarget.setAttribute('data-recent-keyboard','');}}
        onPointerMove={e=>e.currentTarget.removeAttribute('data-recent-keyboard')}
        onPointerDownCapture={e=>e.currentTarget.removeAttribute('data-recent-keyboard')}>
        <div className="ask-history-head"><h3>Recent conversations</h3>
          <button type="button" className="ask-icon" aria-label="Close history" onClick={()=>{dismissDelete();dismissRename();setHistoryOpen(false);historyToggle.current?.focus({preventScroll:true});}}><X aria-hidden="true"/></button>
        </div>
        {threads.length ? threads.map(t => <div key={t.id} className="ask-recent-row" data-recent-id={t.id} onKeyDown={event => {
          if (event.key === 'Escape' && deletePrompt?.id === t.id) { event.preventDefault(); cancelDelete(deletePrompt); }
          if (event.key === 'Escape' && renamePrompt?.id === t.id) { event.preventDefault(); finishRename(renamePrompt); }
        }}>
          <button type="button" className="ask-recent-open" aria-label={`Open conversation: ${t.title}`} aria-current={t.id===first?.id?'page':undefined} disabled={busy} onClick={() => switchThread(t.id)} title={t.title}><MessageCircle aria-hidden="true"/><span>{t.title}</span></button>
          <button type="button" className="ask-recent-delete" aria-label={`Delete conversation: ${t.title}`} title="Delete conversation" aria-expanded={deletePrompt?.id === t.id} onClick={() => armDelete(t.id)}><Trash2 aria-hidden="true"/></button>
          <button type="button" className="ask-recent-edit" aria-label={`Rename conversation: ${t.title}`} title="Rename conversation" aria-expanded={renamePrompt?.id === t.id} onClick={() => armRename(t.id)}><Pencil aria-hidden="true"/></button>
          {renamePrompt?.id === t.id && <form className="ask-recent-editor" aria-label="Rename conversation" key={t.id} onSubmit={event=>{ event.preventDefault(); saveRename(renamePrompt,new FormData(event.currentTarget).get('title')); }}>
            <input name="title" aria-label="Conversation title" autoFocus autoComplete="off" spellCheck={false} defaultValue={renamePrompt.initial} maxLength={MAX_RECENT_TITLE} onFocus={event=>event.currentTarget.select()} />
            <button type="button" onClick={()=>finishRename(renamePrompt)}>Cancel</button><button type="submit">Save title</button>
            {renameError && <p role="alert">{renameError}</p>}
          </form>}
          {deletePrompt?.id === t.id && <div className="ask-recent-confirm" role="group" aria-label={`Delete conversation: ${t.title}`}>
            <p>Delete this conversation?</p>
            <button type="button" autoFocus onClick={() => cancelDelete(deletePrompt)}>Cancel</button>
            <button type="button" className="ask-recent-confirm-delete" onClick={() => confirmDelete(deletePrompt)}>Confirm delete</button>
            {deleteFailed && <p role="alert">Couldn’t delete the saved conversation. Try again.</p>}
          </div>}
        </div>) : <p>No conversations yet.</p>}
        <p className="ask-history-note">{storageNotice || 'This browser keeps the eight most recent chats.'}</p>
        </nav>
        <button className="ask-icon ask-new-chat" type="button" aria-label="New conversation" title="New conversation" disabled={!ready || busy || (!first && !error)} onClick={() => switchThread()}><SquarePen aria-hidden="true"/><span>New chat</span></button>
        {onClose && <button className="ask-icon" type="button" aria-label="Close Covee" onClick={onClose}><X aria-hidden="true"/></button>}
      </div>
    </header>
    <div className="ask-inbox-main">
    <div className="ask-inbox-content"><div className="ask-inbox-body">
      <div className="ask-cova-stage" aria-hidden={!!first || undefined}><span data-orb-home aria-hidden="true"/>
        {arriving ? <p className="ask-cova-state">{stateLabel}</p> : !threadVisible && status}
      </div>
      {arriving && <span className="sr-only ask-cova-receipt" role="status">Message sent.</span>}
    <div ref={scroll} className="ask-cova-scroll" role={ready && exchanges.length ? 'log' : undefined} aria-label={ready && exchanges.length ? 'Conversation with Covee' : undefined} aria-live={ready && exchanges.length ? 'polite' : undefined} aria-relevant="additions text" onScroll={event => { const el = event.currentTarget; followTail.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}>
    {trades.length === 0 && onRangeChange && <div className="ask-cova-actions" role="group" aria-label="Saved data range">{([{ id: 'today', label: 'Latest saved day' }, { id: 'week', label: 'Last 7 calendar days' }, { id: 'all', label: 'All saved history' }] as const).map(option => <button className="astra-text-link" type="button" key={option.id} aria-pressed={range === option.id} onClick={() => { if (interactionCurrent() && currentEpoch(epoch) && checkAuthority()) onRangeChange(option.id); }}>{option.label}</button>)}</div>}
    {!ready ? <p className="ask-cova-notice">Save your account workspace before asking Covee.</p> : threadVisible && <div className="ask-cova-conversation">
      {restoredNotice}
      {messages}
    </div>}
    {threadVisible && !busy && <div className="sr-only">{status}</div>}
    {feedback}
    {visible && dataEvidence?.reply && dataEvidence.savedCurrent?.() === true && <div><AskCovaDataEvidence snapshot={dataEvidence.reply.snapshot} supports={dataEvidence.reply.supports} /><button className="astra-text-link" type="button" onClick={() => { if (interactionCurrent() && currentEpoch(epoch)) setDataEvidence(null); }}>Close saved data</button></div>}
    </div>
    </div>
    <div className="ask-cova-bottom">
    {questions}
    {messageBox}
    </div>
    </div>
    </div>
    {visible && <AskCovaTravelOrb dock={workspace?.dock} state={orbState} docked={!!first} animateDock={animateDock} onDocked={() => setInFlight(false)} />}
    {visible && evidenceReply && evidence.length > 0 && <TradeHistoryDialog title="Trades behind this answer" scopeLabel="Selected answer" trades={evidence} journalReview={true} showSummary={false} onClose={() => { if (currentEpoch(epoch)) setEvidenceReply(null); }} />}
  </section>;
  if (!workspace) return page;
  return <>
    {first && createPortal(<span data-covee-active aria-hidden="true" />, workspace.dock)}
    {workspace.fullHost && createPortal(page, workspace.fullHost)}
  </>;
}
