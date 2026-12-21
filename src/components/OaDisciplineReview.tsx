import {ChevronLeft,ChevronRight,ShieldCheck,Sparkles,ChartPie} from 'lucide-react';
import {covaScoreReading,covaScoreTopics} from '../lib/covaScorePresentation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type { analyze } from '../lib/risk';
import { getActionableReviewCount, getDashboardSummaryAction, type DashboardReviewTarget } from '../lib/dashboardReviewState';
import { FractureScore } from './FractureScore';
import { FlagStack } from './DashboardCards';
import '../styles/scoreReview.css';

type Analysis = ReturnType<typeof analyze>;
export function OaDisciplineReview({ analysis, go }: { analysis: Analysis; go: (target: DashboardReviewTarget) => void }) {
  const [report,setReport]=useState(false);
  const [topic,choose]=useState(0);
  const reading=covaScoreReading(analysis.score),topics=covaScoreTopics(analysis),order=[4,3,2,1,0,5],factor=topics[order[topic]];
  const [details, setDetails] = useState(false);
  const action = getDashboardSummaryAction(analysis);
  const warnings = getActionableReviewCount(analysis);
  return <section id="cova-score" className="astra-panel astra-discipline oa-discipline" aria-labelledby="astra-discipline-title">
    {!report?<>
    <div className="cm-score-head"><h2 id="astra-discipline-title"><Sparkles aria-hidden="true"/>Cova Score</h2><button type="button" onClick={()=>setReport(true)}>{warnings>0&&<span className="qd-warning">{warnings} {warnings===1?"warning":"warnings"}</span>}View report <ArrowUpRight/></button></div>
    <div className="cm-dial" role="img" aria-label={`${reading.label}, all account history`} title="Based on all account history">
      <svg viewBox="0 0 280 174" aria-hidden="true">
        {Array.from({length:80},(_,i)=>{
          const lit=analysis.score!=null&&(i+.5)*100/80<=analysis.score;
          return <line key={i} style={{"--tick":i} as import("react").CSSProperties} x1="22" x2="52" y1="140" y2="140" transform={`rotate(${i*180/79} 140 140)`} strokeWidth="3.45" strokeLinecap="round" stroke={lit?`hsl(${221-i*.46} 99% ${57+i*.18}%)`:'#32363e'}/>})}
        <text x="22" y="163">0</text><text x="258" y="163">100</text>
      </svg><div><strong>{reading.value}</strong><span>{analysis.score==null?'Unavailable':'out of 100'}</span></div>
    </div>
    <div className="cm-factor"><span data-tone={factor.tone}><ShieldCheck/></span><div key={topic} aria-live="polite"><b>{factor.name}</b><p title={factor.detail}>{factor.detail.replace(/^Recorded size per row stayed at or below (\d+) contracts?\.$/, 'Within the $1-contract limit.')}</p></div>
      <button type="button" aria-label="Previous factor" onClick={()=>choose((topic+order.length-1)%order.length)}><ChevronLeft/></button><button type="button" aria-label="Next factor" onClick={()=>choose((topic+1)%order.length)}><ChevronRight/></button></div>
    </>:<><button type="button" className="cm-return" onClick={()=>setReport(false)}><ChartPie/> Back to score</button>
    <FractureScore analysis={analysis} />
    <div className="oa-discipline-actions"><span className="fx-warning-count">{warnings ? `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : 'No warnings'}</span>{action.target !== 'import' && <button className="dashboard-summary-primary oa-review-pill" type="button" onClick={() => go(action.target)}><small>{action.label}</small><ArrowUpRight aria-hidden="true" /></button>}<button className="oa-review-details-button" type="button" onClick={() => setDetails(true)}>Review details</button></div>
    </>}
    {details && <DisciplineDetails analysis={analysis} onClose={() => setDetails(false)} go={go} />}
  </section>;
}
function DisciplineDetails({ analysis, onClose, go }: { analysis: Analysis; onClose: () => void; go: (target: DashboardReviewTarget) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const dialog = ref.current!; const opener = document.activeElement as HTMLElement | null; const previous = document.body.style.overflow;
    dialog.showModal(); document.body.style.overflow = 'hidden';
    return () => { dialog.close(); document.body.style.overflow = previous; if (opener?.isConnected) opener.focus(); };
  }, []);
  const brief = analysis.nextSessionBrief;
  return <motion.dialog ref={ref} className="astra-trade-dialog oa-review-dialog" aria-labelledby="oa-review-details-title" data-discipline-details initial={reduced ? false : { opacity: 0, scale: .96, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ type: 'spring', stiffness: 400, damping: 26 }} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { const b = event.currentTarget.getBoundingClientRect(); if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) onClose(); }}>
    <header><h2 id="oa-review-details-title">Review details</h2><button type="button" aria-label="Close review details" onClick={onClose}><X aria-hidden="true" /></button></header>
    <p className="oa-review-evidence">{analysis.tradeCount} {analysis.entryGroups.some(group => group.entryIdentified) ? 'entries' : 'trades'} checked · {analysis.evidenceQuality.summary}</p>


    <p className="fx-review-scope">{analysis.evidenceQuality.label}. Each slice opens a topic, not a score weight. Limit checks are separate from the score. Saved history only; not a forecast.</p>
    <FlagStack analysis={analysis} onReviewRisk={() => { onClose(); go('rules'); }} />
    <section className="oa-next-review"><h3>Risk summary</h3><p>{brief.headline}</p>{brief.watchlist.map((item, index) => <p key={index}>{item}</p>)}<span>{brief.status === 'ready' ? 'Summary ready' : brief.status === 'locked' ? 'Limit crossed' : 'Needs review'}</span><button type="button" className="oa-review-pill" onClick={() => { onClose(); go('coach'); }}>Open insights <ArrowUpRight aria-hidden="true" /></button></section>
  </motion.dialog>;
}
