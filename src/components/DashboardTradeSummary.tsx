import { Info } from 'lucide-react';
import { useId } from 'react';
import type { analyze, Trade } from '../lib/risk';
import type { CashSummary } from '../lib/brokerCash';
import type { ReviewRange } from '../lib/dashboardRangePresentation';
import type { journalSummary } from '../lib/journalAccuracy';
import { JournalHeadlineStats } from './JournalAccuracyPanels';
import { rowMoneyText } from '../lib/journalAccuracy';
import { signedCents, type DeskTradeMoney } from './deskTradeMoney';
import { TradeAverageStats } from './TradeAverageStats';
import '../styles/profitFactor.css';

type Analysis = ReturnType<typeof analyze>;
type StatsProps = {analysis: Analysis; cash: CashSummary; tradovateOnly: boolean; money: DeskTradeMoney};
type StatCell = {id:string; label:string; value:string; detail:string; negative?:boolean; caption?:string};
const ranges: Record<ReviewRange,string> = {today:'Latest session',week:'Last 7 days',all:'All trades'};

function Spark({values, title, unit = false}: {values: (number|null)[]; title: string; unit?: boolean}) {
  const id = useId();
  const available = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (!available.length) return <span className="desk-mini-empty">{title.includes('factor') ? 'No gross loss' : 'No observations'}</span>;
  const low = unit ? 0 : available.reduce((a,b)=>Math.min(a,b),0);
  const high = unit ? 1 : available.reduce((a,b)=>Math.max(a,b),0);
  const y = (v:number) => 61-54*(v-low)/(high-low||1);
  const segments: [number,number][][]=[]; let segment: [number,number][]=[];
  values.forEach((v,i)=>{ if(v===null || !Number.isFinite(v)) {segment=[];return;}
    if(!segment.length) segments.push(segment);
    segment.push([values.length===1?72:3+138*i/(values.length-1),y(v)]);
  });
  return <svg viewBox="0 0 144 68" preserveAspectRatio="none" role="img" aria-label={title}>
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".26"/><stop offset="1" stopColor="currentColor" stopOpacity=".015"/></linearGradient></defs>
    {segments.map((points,i)=>{const line='M'+points.join(' L');return <g key={i}>
      {points.length>1&&<><path d={`${line} L${points[points.length-1][0]},${y(0)} L${points[0][0]},${y(0)} Z`} fill={`url(#${id})`}/><path d={line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/></>}
      {points.map(([cx,cy],j)=><circle key={j} cx={cx} cy={cy} r="1.65" fill="currentColor"/>)}</g>})}
  </svg>;
}

function profitFactorDisplay({tradeCount, winningTradeCount: wins}: Analysis, money: DeskTradeMoney) {
  if (!tradeCount) return {value: 'No closed trades', caption: '', detail: 'No closed trades in this range.'};
  if (money.status === 'unavailable') return {value: 'Unavailable', detail: money.reason};
  // Gross loss uses individual closes. Counts, like win rate, combine partial exits.
  if (money.lossCents > 0n) return {
    value: (Number(money.profitCents) / Number(money.lossCents)).toFixed(2),
    detail: 'Gross profit / gross loss',
  };
  const detail = 'Profit factor compares gross profit with gross loss. With no losses, there’s no ratio to show.';
  if (!wins) return {
    value: 'Breakeven only',
    caption: `${tradeCount} closed ${tradeCount === 1 ? 'trade' : 'trades'}`,
    detail,
  };
  const flat = tradeCount - wins;
  return {
    value: 'No losing trades',
    caption: `${wins} ${wins === 1 ? 'win' : 'wins'}` + (flat ? ` · ${flat} ${flat === 1 ? 'breakeven' : 'breakevens'}` : ''),
    detail,
  };
}

function MetricVisual({cell,analysis,cash,money}: Pick<StatsProps,'analysis'|'cash'|'money'> & {cell:StatCell}) {
  const {id} = cell;
  if (cell.caption !== undefined) return cell.caption ? <span className="desk-stat-caption">{cell.caption}</span> : null;
  const {entryGroups,tradeCount,winningTradeCount}=analysis;
  const entries=entryGroups.some(g=>g.entryIdentified);
  const unit=entries?'entry':'trade', plural=entries?'entries':'trades';
  let caption, graphic;
  if(money.status==='unavailable' && id!=='win-rate' && !(id==='pnl' && cash.status==='available')) {
    caption=id==='drawdown'?'Biggest drop from a high':'Reported results'; graphic=<span className="desk-mini-empty" title={money.reason}>Currency or amount unverified</span>;
  } else if(id==='pnl') {
    const net=cash.status==='available';
    caption=net?'Daily cash result':tradeCount===1?`This ${unit}`:`Across ${tradeCount} ${plural}`;
    graphic=<Spark title={net?'Cumulative daily net P&L':'Cumulative reported P&L, in trade order'} values={(net?cash.points:money.status==='available'?money.points:[]).map(p=>p.value)}/>;
  } else if(id==='win-rate') {
    const lost=entryGroups.filter(g=>g.pnl<0).length, flat=tradeCount-winningTradeCount-lost;
    caption=<><b className="cm-up">{winningTradeCount}W</b> / <b className="cm-down">{lost}L</b>{flat>0&&` / ${flat} flat`}{entries&&' · entries'}</>;
    graphic=tradeCount?<svg className="cm-ring" viewBox="0 0 72 72" role="img" aria-label={`${winningTradeCount} of ${tradeCount} ${plural} won`}>
      <circle cx="36" cy="36" r="30" fill="none" stroke="#373b42" strokeWidth="9"/>
      {[winningTradeCount,lost].map((count,i)=>{ const amount=count/tradeCount*100, gap=count===tradeCount?0:Math.min(1.65,amount*.16);return count>0&&<circle key={i} cx="36" cy="36" r="30" pathLength="100" fill="none" strokeWidth="9" transform="rotate(-90 36 36)" stroke={i?'#fa7c89':'#54dfb2'} strokeDasharray={`${amount-gap} ${100-amount+gap}`} strokeDashoffset={-(i?winningTradeCount/tradeCount*100:0)-gap/2}/>})}
    </svg>:null;
  } else if(id==='profit-factor') {
    const values=money.status==='available'?money.points.slice(1).map(v=>v.deltaCents):[];
    const last=values.slice(-12), max=last.reduce((a,b)=>Math.max(a,Math.abs(b)),1);
    caption=`$${cell.value} won per $1 lost`;
    graphic=<svg viewBox="0 0 112 60" role="img" aria-label={`Last ${last.length} closed results`}>
      {last.map((v,i)=>{const h=Math.max(1,Math.abs(v)/max*26);return <rect key={i} x={i*112/last.length+1} y={v>0?28-h:32} width={Math.min(9,70/last.length)} height={h} rx="1.65" fill={v>0?'#54d7ad':v<0?'#fc8190':'#999da6'}/>})}
    </svg>;
  } else {
    let peak=0;
    const dips=money.status==='available'?money.points.map(({cumulativeCents:v})=>{peak=Math.max(peak,v);return v-peak}):[];
    caption='Peak to trough';graphic=<Spark title="Distance from running P&L high" values={dips}/>;
  }
  return <><span className="desk-stat-caption">{caption}</span><div className="desk-mini">{graphic}</div></>;
}

export function DashboardStats({ analysis, cash, tradovateOnly, money, detailsOnly = false }: StatsProps & { detailsOnly?: boolean }) {
  const net = cash.status === 'available' ? cash : null;
  const verified = money.status === 'available';
  const wins = analysis.winningTradeCount;
  const losses = analysis.entryGroups.filter(group => group.pnl < 0).length;
  const entries = analysis.entryGroups.some(group => group.entryIdentified);
  const cells: StatCell[] = [
    { id: "pnl", label: net ? "Net cash P&L" : tradovateOnly ? "Gross P&L" : "Reported P&L", value: net ? signedCents(net.netCents) : verified ? signedCents(money.totalCents) : 'Unavailable', detail: net ? `${signedCents(net.grossCents)} gross · ${signedCents(net.feeCents)} fees` : `${analysis.tradeCount} ${entries ? 'trade entries · partial exits combined' : 'closed trades'}`, negative: net ? net.netCents < 0 : verified && money.totalCents < 0n },
    { id: "win-rate", label: entries ? "Entry win rate" : "Win rate", value: `${entries ? (analysis.winRate * 100).toFixed(2) : Math.round(analysis.winRate * 100)}%`, detail: `${wins} ${wins === 1 ? 'win' : 'wins'} · ${losses} ${losses === 1 ? 'loss' : 'losses'} / ${analysis.tradeCount} ${entries ? 'entries' : 'trades'}` },
    { id: "profit-factor", label: "Profit factor", ...profitFactorDisplay(analysis, money) },
    { id: "drawdown", label: "Max drawdown", value: verified ? signedCents(-money.maxDrawdownCents) : 'Unavailable', detail: "Closed-trade peak to trough", negative: verified && money.maxDrawdownCents > 0 },
  ];
  return detailsOnly ? <dl className="astra-metric-explanations">{cells.map(cell => <div data-metric={cell.id} key={cell.id}><dt>{cell.label}</dt><dd className="astra-stat-detail">{cell.detail}</dd></div>)}</dl> : <div className="astra-stat-strip">

    {cells.map(cell => <div className="astra-stat-cell cm-stat" data-length={cell.caption !== undefined ? 'note' : cell.value.length>9?"long":undefined} data-flat={cell.id==="pnl"&&(net?net.netCents===0:verified&&money.totalCents===0n)} data-astra-stat={cell.id} key={cell.id}>
      <div className="astra-stat-label">{cell.label}<button type="button" aria-label={`${cell.label} details`} className="cm-info" onClick={e=>{const d=e.currentTarget.closest('.astra-stats-panel')?.querySelector('details');if(d){d.open=!d.open;if(d.open)d.querySelector('summary')?.focus({preventScroll:true})}}}><Info size={13}/></button>{cell.id === 'pnl' && net && <span className="astra-net-basis">Fees included</span>}</div>
      <div className={`astra-stat-value ${cell.negative ? "astra-negative" : ""}`}>
        {cell.caption !== undefined ? <span>{cell.value}</span> : cell.value==='Unavailable'?<small>{cell.value}</small>:cell.value}
      </div>
      <MetricVisual cell={cell} analysis={analysis} cash={cash} money={money}/>
    </div>)}
  </div>;
}

export function DashboardTradeSummary({analysis,cash,tradovateOnly,trades,range,money,journal}: StatsProps & {trades: Trade[]; range: ReviewRange; journal?: ReturnType<typeof journalSummary>}) {
  const last = (journal?.rows ?? analysis.trades).slice(-3);
  const grouped = analysis.entryGroups.some(group=>group.rows.length>1);
  const noun = journal?'matched row':grouped?'close':'trade';
  return <section className="astra-stats-panel" aria-labelledby="desk-summary-title">
    <header className="desk-summary-head sr-only"><h2 id="desk-summary-title">Trade summary</h2><span>{ranges[range]}</span></header>
    {journal ? <div className="desk-journal-summary"><p className="astra-mini-note">Data checks · Beta · Your saved history is unchanged.</p><JournalHeadlineStats journal={journal}/></div> : <DashboardStats analysis={analysis} cash={cash} tradovateOnly={tradovateOnly} money={money}/>}
    <footer className="desk-summary-foot"><div className="desk-recent"><span>{last.length===1?`Last ${noun}`:`Last ${last.length} ${noun}s`}{!journal && cash.status==='available'?' · gross':''}</span>
      <ol aria-label={journal?"Matched-row results, oldest first":"Trade results, oldest first"}>{last.map((t,i)=><li key={i} data-sign={t.pnl>0?'gain':t.pnl<0?'loss':'flat'}>{money.status==='available'?`${t.pnl>0?'+':''}${rowMoneyText(t,t.pnl)}`.replace(/\.00$/,''):rowMoneyText(t,t.pnl)}</li>)}</ol></div>
      <details className="astra-metric-details"><summary><Info size={14} aria-hidden="true"/>Details</summary>
        {journal ? <div className="desk-source-detail"><p>{journal.money.status==='available'?'Reported P&L from matched rows; fees unknown.':journal.money.reason}</p><p>{journal.completed.reason}</p></div> : <>
          <DashboardStats analysis={analysis} cash={cash} tradovateOnly={tradovateOnly} money={money} detailsOnly/>
          <TradeAverageStats trades={trades} selectedTrades={analysis.trades}/></>}
      </details>
    </footer>
  </section>;
}
