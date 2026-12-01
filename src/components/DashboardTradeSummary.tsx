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

type Analysis = ReturnType<typeof analyze>;
type StatsProps = {analysis: Analysis; cash: CashSummary; tradovateOnly: boolean; money: DeskTradeMoney};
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

function MetricVisual({id,analysis,cash,money}: Pick<StatsProps,'analysis'|'cash'|'money'> & {id:string}) {
  const {entryGroups,trades,tradeCount,winningTradeCount}=analysis;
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
    let wins=0; const rates=entryGroups.map((g,i)=>(wins+=Number(g.pnl>0))/(i+1));
    caption=`${winningTradeCount} of ${tradeCount} ${tradeCount===1?unit:plural} won`;
    graphic=<Spark title={`Running ${unit} win rate from 0% to 100%`} values={rates} unit/>;
  } else if(id==='profit-factor') {
    let gain=0,loss=0; const factors=money.status==='available'?money.points.slice(1).map(({deltaCents})=>{gain+=Math.max(0,deltaCents);loss+=Math.max(0,-deltaCents);return loss?gain/loss:null}):[];
    caption=loss?`$${(gain/loss).toFixed(2)} won per $1 lost`:'No losing trades';
    graphic=<Spark title="Running profit factor; not plotted before the first loss" values={factors}/>;
  } else {
    const atPeak = money.status==='available' ? money.atPeak : 0;
    const below=trades.length-atPeak;
    caption='Biggest drop from a high';graphic=<div className="desk-distribution" title="Trade closes at or below the running P&L peak, starting at zero">
      <div>{[[atPeak,'At peak'],[below,'Below']].map(([value,label])=><span key={label}><b>{value}</b>{label}</span>)}</div>
      <div aria-hidden="true" className="desk-peak-track">{atPeak>0&&<i style={{flexGrow:atPeak}}/>}{below>0&&<i className="below" style={{flexGrow:below}}/>}</div></div>;
  }
  return <><span className="desk-stat-caption">{caption}</span><div className="desk-mini">{graphic}</div></>;
}

export function DashboardStats({ analysis, cash, tradovateOnly, money, detailsOnly = false }: StatsProps & { detailsOnly?: boolean }) {
  const net = cash.status === 'available' ? cash : null;
  const verified = money.status === 'available';
  const wins = analysis.winningTradeCount;
  const losses = analysis.entryGroups.filter(group => group.pnl < 0).length;
  const entries = analysis.entryGroups.some(group => group.entryIdentified);
  const cells = [
    { id: "pnl", label: net ? "Net cash P&L" : tradovateOnly ? "Gross P&L" : "Reported P&L", value: net ? signedCents(net.netCents) : verified ? signedCents(money.totalCents) : 'Unavailable', detail: net ? `${signedCents(net.grossCents)} gross · ${signedCents(net.feeCents)} fees` : `${analysis.tradeCount} ${entries ? 'trade entries · partial exits combined' : 'closed trades'}`, negative: net ? net.netCents < 0 : verified && money.totalCents < 0n },
    { id: "win-rate", label: entries ? "Entry win rate" : "Win rate", value: `${entries ? (analysis.winRate * 100).toFixed(2) : Math.round(analysis.winRate * 100)}%`, detail: `${wins} ${wins === 1 ? 'win' : 'wins'} · ${losses} ${losses === 1 ? 'loss' : 'losses'} / ${analysis.tradeCount} ${entries ? 'entries' : 'trades'}` },
    { id: "profit-factor", label: "Profit factor", value: !verified ? 'Unavailable' : money.lossCents ? (Number(money.profitCents)/Number(money.lossCents)).toFixed(2) : money.profitCents ? '∞' : '0.00', detail: analysis.grossLoss ? "Gross profit / gross loss" : analysis.grossProfit ? "No losing trades in this range" : "No gross profit or gross loss" },
    { id: "drawdown", label: "Max drawdown", value: verified ? signedCents(-money.maxDrawdownCents) : 'Unavailable', detail: "Closed-trade peak to trough", negative: verified && money.maxDrawdownCents > 0 },
  ];
  return detailsOnly ? <dl className="astra-metric-explanations">{cells.map(cell => <div data-metric={cell.id} key={cell.id}><dt>{cell.label}</dt><dd className="astra-stat-detail">{cell.detail}</dd></div>)}</dl> : <div className="astra-stat-strip">

    {cells.map(cell => <div className="astra-stat-cell" data-astra-stat={cell.id} key={cell.id}>
      <div className="astra-stat-label">{cell.label}{cell.id === 'pnl' && net && <span className="astra-net-basis">Fees included</span>}</div>
      <div className={`astra-stat-value ${cell.negative ? "astra-negative" : ""}`}>{cell.value==='Unavailable'?<small>{cell.value}</small>:cell.value}</div>
      <MetricVisual id={cell.id} analysis={analysis} cash={cash} money={money}/>
    </div>)}
  </div>;
}

export function DashboardTradeSummary({analysis,cash,tradovateOnly,trades,range,money,journal}: StatsProps & {trades: Trade[]; range: ReviewRange; journal?: ReturnType<typeof journalSummary>}) {
  const last = (journal?.rows ?? analysis.trades).slice(-3);
  const grouped = analysis.entryGroups.some(group=>group.rows.length>1);
  const noun = journal?'matched row':grouped?'close':'trade';
  return <section className="astra-stats-panel" aria-labelledby="desk-summary-title">
    <header className="desk-summary-head"><h2 id="desk-summary-title">Trade summary</h2><span>{ranges[range]}</span></header>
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
