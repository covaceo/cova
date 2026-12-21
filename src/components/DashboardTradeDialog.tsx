import {useJournalDraftEpoch} from './useJournalDraftEpoch';
import { tradeAccountKey } from '../lib/tradovateHistory';
import { JOURNAL_DRAFT_REMOVAL, readUnassignedTradeDraft, tradeNoteDraftScope, journalDraftEditable, journalDraftCurrent, readJournalDraft, saveJournalDraft, clearJournalDraft } from "../lib/journalDrafts";
import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { journalReviewEnabled, rowMoneyText } from "../lib/journalAccuracy";
import { hasPlannedRisk, type Trade } from "../lib/risk";
import { signedMoney } from "../lib/dashboardPresentation";

export type SaveTradeNote = (id: string, notes: string, account: string, editorCurrent: () => boolean) => boolean | Promise<boolean>;
type Props = { accountStorage?: boolean; draftOwner?: string; journalReview?: boolean; trade: Trade | null; onClose: () => void; onSave?: SaveTradeNote; onDelete?: (id:string)=>boolean };
export function trapTradeDialogTab(event: KeyboardEvent<HTMLDialogElement>) {
  if (event.key !== "Tab") return;
  const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),textarea:not([disabled])'));
  const first = controls[0], last = controls[controls.length - 1];
  if (event.shiftKey && event.target === first) { event.preventDefault(); last?.focus(); }
  else if (!event.shiftKey && event.target === last) { event.preventDefault(); first?.focus(); }
}

export function DashboardTradeDialog(props: Props) {
  const draftScope = props.draftOwner && props.trade ? tradeNoteDraftScope(props.draftOwner,tradeAccountKey(props.trade),props.trade.id) : undefined;
  const epoch = useJournalDraftEpoch(draftScope);
  return <TradeNoteEditor key={JSON.stringify([draftScope,epoch])} {...props} draftScope={draftScope} epoch={epoch}/>;
}

const subscribeToDraft = (changed: () => void) => {
  const events = ['storage', 'pageshow', JOURNAL_DRAFT_REMOVAL];
  for (const event of events) window.addEventListener(event, changed);
  return () => { for (const event of events) window.removeEventListener(event, changed); };
};

// Keep old writing separate from both the note state and the Save callback.
const UnassignedDraft = memo(function UnassignedDraft({owner, trade}: {owner: string; trade: Trade}) {
  const read = () => readUnassignedTradeDraft(owner, trade);
  const draft = useSyncExternalStore(subscribeToDraft, read, () => null);
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => { setShown(null); }, [draft]);
  if (!draft) return null;
  const expanded = shown === draft;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return <div>
    <button className="astra-text-link" type="button" aria-expanded={expanded}
      onClick={() => setShown(expanded || read() !== draft ? null : draft)}>
      {expanded ? 'Hide unassigned draft' : 'View unassigned draft'} <Chevron aria-hidden="true" />
    </button>
    {expanded && <>
      <p id="older-draft-help" className="astra-note-storage">This draft has no account attached. Copy only what belongs to this trade.</p>
      <textarea aria-label="Unassigned draft" aria-describedby="older-draft-help" rows={3} value={draft} readOnly />
    </>}
  </div>;
});

function TradeNoteEditor({ accountStorage = false, draftOwner, trade, onClose, onSave, onDelete, journalReview = journalReviewEnabled(), draftScope, epoch }: Props & {draftScope?: string;epoch: string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<object | null>(null);
  useLayoutEffect(() => () => { pending.current = null; }, [trade?.id, draftScope, epoch]);
  const close = () => { pending.current = null; onClose(); };
  async function saveNote() {
    if (!trade || !onSave || pending.current || !journalDraftCurrent(draftScope, epoch)) return;
    const attempt = {};
    pending.current = attempt;
    const current = () => pending.current === attempt && !!dialog.current?.open && journalDraftCurrent(draftScope, epoch);
    try {
      const saved = await onSave(trade.id, notes, tradeAccountKey(trade), current);
      if (!current()) return;
      if (saved) { clearJournalDraft(draftScope, epoch); close(); }
      else setError("Not saved. Trade history changed or storage is busy. Keep this draft open and check your trades before retrying.");
    } catch {
      if (current()) setError("Not saved. Keep this draft open and check account storage.");
    } finally {
      if (pending.current === attempt) pending.current = null;
    }
  }
  useEffect(() => {
    if (!trade || !dialog.current) return;
    const node = dialog.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    const draft = readJournalDraft<string>(draftScope);
    setNotes(typeof draft === "string" ? draft : typeof trade.notes === "string" ? trade.notes : ""); setError("");
    node.showModal(); document.body.style.overflow = "hidden";
    node.querySelector<HTMLButtonElement>(".astra-dialog-close")?.focus({ preventScroll: true });
    return () => { node.close(); document.body.style.overflow = overflow; if (opener?.isConnected) opener.focus({ preventScroll: true }); };
  }, [trade?.id, draftScope]);
  return <dialog ref={dialog} className="astra-trade-dialog" aria-labelledby="astra-trade-title" aria-modal={trade ? true : undefined} onKeyDown={trapTradeDialogTab} onCancel={event => { event.preventDefault(); close(); }} onClick={event => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
  }}>
    {trade && <><button className="astra-dialog-close" onClick={close} type="button" aria-label="Close trade note"><X aria-hidden="true" /></button><div className="astra-note-date">{trade.date} / {trade.manual ? 'manual record' : journalReview ? 'matched fill row' : 'completed trade'}</div><h2 id="astra-trade-title">{trade.market} · {trade.setup || "Trade review"}</h2><p>{trade.side} · {trade.contracts} {trade.contracts === 1 ? "contract" : "contracts"}</p><div className="astra-detail-metrics"><div><span>Reported P&amp;L</span><strong className={trade.pnl < 0 ? "astra-negative" : "astra-positive"}>{journalReview ? rowMoneyText(trade, trade.pnl) : signedMoney(trade.pnl, true)}</strong></div><div><span>Planned risk</span><strong>{hasPlannedRisk(trade) ? (journalReview ? rowMoneyText(trade, trade.risk) : signedMoney(trade.risk, false, false)) : "Not provided"}</strong></div></div>
      {draftOwner && onSave && <UnassignedDraft owner={draftOwner} trade={trade} />}
      <label htmlFor="astra-trade-note">Trade journal note</label><textarea id="astra-trade-note" rows={5} value={notes} onChange={event => { if (!journalDraftEditable(draftScope,epoch)) return; pending.current = null; setNotes(event.target.value); if (!saveJournalDraft(draftScope,event.target.value,epoch)) setError("Draft is not backed up. Keep this page open."); }} readOnly={!onSave} placeholder="Add the context behind this trade…" />{error && <p role="alert">{error}</p>}{onSave && <button className="astra-button astra-save-note" type="button" onClick={saveNote}>Save note <Check aria-hidden="true" /></button>}{trade.manual && onDelete && <button className="astra-text-link astra-delete-manual" type="button" onClick={()=>{if(!window.confirm("Remove this manual entry? Broker records are unchanged."))return;if(onDelete(trade.id))close();else setError("Account changed. Reopen the trade.");}}>Remove manual entry</button>}<p className="astra-note-storage">{accountStorage ? 'Check account storage for sync status. Unsaved drafts stay on this browser.' : 'Notes stay with this account’s trade history on this browser.'} No changes to broker records.</p></>}
  </dialog>;
}
