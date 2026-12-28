import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, FileSpreadsheet } from "lucide-react";
import type { CsvParseResult, TradeMergeResult } from "../lib/risk";
import { rowMoneyText } from "../lib/journalAccuracy";
import "../styles/fileReview.css";

type Props = {
  parsed: CsvParseResult;
  fileName: string;
  replacing: boolean;
  existing: number;
  maxStored: number;
  maxPerFile: number;
  back: () => void;
  commit: () => Promise<TradeMergeResult["receipt"] | null> | TradeMergeResult["receipt"] | null;
  upgrade: () => void;
};

const count = (n: number) => n.toLocaleString("en-US") + (n === 1 ? " trade" : " trades");

export function CsvReview({ parsed, fileName, replacing, existing, maxStored, maxPerFile, back, commit, upgrade }: Props) {
  const [selected, setSelected] = useState(0);
  const [replaceConfirmed, confirmReplace] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const valid = parsed.trades;
  const capacity = Math.max(0, maxStored - (replacing ? 0 : existing));
  const added = Math.min(capacity, valid.length, maxPerFile);
  const limited = added < valid.length;
  const needsConfirmation = replacing && existing > 0;
  const ready = added > 0 && !pending && (!needsConfirmation || replaceConfirmed);
  const current = valid[selected];
  const offset = Math.floor(selected / 6) * 6;
  const unknown = useMemo(() => valid.some(row => rowMoneyText(row, row.pnl).includes("(currency unknown)")), [valid]);
  const warnings = Boolean(parsed.issues.length || limited || unknown);
  const State = warnings ? CircleAlert : CheckCircle2;

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    node.closest("dialog")?.scrollTo(0, 0);
    node.focus({ preventScroll: true });
  }, []);

  async function save() {
    if (!ready || saving.current) return;
    saving.current = true;
    setPending(true);
    setError("");
    try {
      const receipt = await commit();
      if (!receipt) setError("The import was not saved. Check your storage and trade limit, then try again.");
    } catch {
      setError("Couldn’t confirm this import. Check your Risk Desk before trying again.");
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return <div className="file-review" ref={root} tabIndex={-1}>
    <div className="fr-head">
      <FileSpreadsheet aria-hidden="true" size={25}/>
      <div>
        <strong>{fileName || "Pasted trades"}</strong>
        <p>{parsed.rowCount} {parsed.rowCount===1 ? "row" : "rows"} · {replacing ? "Replace history" : "Add to history"}</p>
      </div>
      <span data-warning={warnings}><State size={17} aria-hidden="true"/>{count(added)} ready</span>
    </div>
    {parsed.issues.length>0 && <details className="fr-problems" open>
      <summary>{parsed.issues.length} {parsed.issues.length===1 ? "row will" : "rows will"} be skipped</summary>
      {parsed.issues.slice(0,5).map(issue=><p key={issue.row}>Row {issue.row} · {issue.message}</p>)}
      {parsed.issues.length>5 && <p>Showing the first five issues.</p>}
    </details>}
    {unknown && <p className="fr-basis">Some rows have no confirmed currency. You can review each result, but USD totals will be unavailable for periods that include them.</p>}
    {limited && <p className="fr-caution">{added ? "Only the first "+count(added)+" will be added." : "Your free account is full."} Free holds up to {maxStored} trades.</p>}
    {current && <div className="fr-split">
      <section aria-label="Parsed trades">
        <div className="fr-grid fr-labels" aria-hidden="true"><span>Date</span><span>Market</span><span>Side</span><span>Size</span><span>P&amp;L</span></div>
        {valid.slice(offset,offset+6).map((row,i)=>
          <button className="fr-grid fr-trade" type="button" key={offset+i}
            aria-pressed={selected===offset+i} onClick={()=>setSelected(offset+i)}>
            <span>{row.date.slice(5)}</span><strong>{row.market}</strong><span>{row.side}</span>
            <span>{row.contracts}</span><span data-sign={Math.sign(row.pnl)}>{rowMoneyText(row,row.pnl).replace(" (currency unknown)","")}</span>
          </button>)}
        {valid.length>6 && <div className="fr-pager">
          <button type="button" aria-label="Previous trades" disabled={offset===0} onClick={()=>setSelected(offset-6)}><ChevronLeft size={17}/></button>
          <span>{offset+1} to {Math.min(offset+6,valid.length)} of {valid.length}</span>
          <button type="button" aria-label="Next trades" disabled={offset+6>=valid.length} onClick={()=>setSelected(offset+6)}><ChevronRight size={17}/></button>
        </div>}
      </section>
      <aside aria-live="polite">
        <h4>Trade {selected+1}</h4>
        <p>{selected<added?"Ready to import":"Over the trade limit"}</p>
        <dl>
          <div><dt>Date</dt><dd>{current.date}</dd></div>
          <div><dt>Market</dt><dd>{current.market} · {current.side}</dd></div>
          <div><dt>Contracts</dt><dd>{current.contracts}</dd></div>
          <div><dt>Setup</dt><dd>{current.setup||"Untagged"}</dd></div>
          <div><dt>P&amp;L</dt><dd data-sign={Math.sign(current.pnl)}>{rowMoneyText(current,current.pnl)}</dd></div>
        </dl>
      </aside>
    </div>}
    {needsConfirmation && <label className="fr-replace">
      <input type="checkbox" checked={replaceConfirmed} onChange={event=>confirmReplace(event.target.checked)}/>
      <span>Replace all {count(existing)} across my accounts with {count(added)} from this file.</span>
    </label>}
    {error && <p role="alert" className="fr-caution">{error}</p>}
    <div className="fr-actions">
      <button type="button" className="accounts-button" disabled={pending} onClick={back}><ArrowLeft size={16} aria-hidden="true"/> Back to file</button>
      {added>0?<button className="accounts-button accounts-button-primary" type="button" disabled={!ready} onClick={save}>
        {pending ? "Importing…" : needsConfirmation ? "Replace trade history" : "Import "+count(added)}
      </button>:limited && <button className="accounts-button accounts-button-primary" type="button" onClick={upgrade}>See Pro</button>}
    </div>
  </div>;
}
