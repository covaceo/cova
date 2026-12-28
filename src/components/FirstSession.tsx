import { ArrowRight, BookOpen, FileSpreadsheet, Landmark, NotebookPen, Upload } from "lucide-react";
import type { Section } from "../lib/appRoutes";
import "../styles/firstSession.css";

const paths = [
  { to: "resources", Icon: BookOpen, label: "Find your export", hint: "See which fields to check." },
  { to: "import", Icon: Landmark, label: "Review platform setup", hint: "Check available import paths." },
  { to: "journal", Icon: NotebookPen, label: "Start with a note", hint: "Write down your plan for today." },
] as const;

export function FirstSession({ go, addTrade }: { go: (to: Section) => void; addTrade?: () => void }) {
  return <section className="first-session" data-dashboard-empty="true" aria-labelledby="dashboard-empty-title">
    <div className="fs-horizon">
      <div className="fs-intro">
        <span>Getting started</span>
        <h2 id="dashboard-empty-title">Bring in your <br/>first session.</h2>
        <p>Import a file of completed trades to see your results, review your limits and start a journal entry.</p>
        <div className="fs-options">
          <button type="button" className="dashboard-empty-action" onClick={() => go("import")}><Upload size={17} aria-hidden="true"/> Import trade history</button>
          {addTrade && <button type="button" onClick={addTrade}>Log a trade <ArrowRight size={16} aria-hidden="true"/></button>}
        </div>
      </div>
      <div className="fs-stack" aria-hidden="true">
        <div className="fs-sheet">
          <span><FileSpreadsheet size={27}/> CSV</span>
          <strong>Session trades</strong>
          {[62,49,88,58].map(width => <div key={width}><i/><i/><i style={{ width: width + "%" }}/></div>)}
        </div>
      </div>
    </div>
    <div className="fs-paths">
      {paths.map(({to,Icon,label,hint}) => <button type="button" key={to} onClick={() => go(to)}>
        <Icon size={20} aria-hidden="true"/>
        <span><strong>{label}</strong>{hint}</span>
        <ArrowRight size={16} aria-hidden="true"/>
      </button>)}
    </div>
  </section>;
}
