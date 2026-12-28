import { type ReactNode } from "react";
import { ChevronRight, CircleAlert } from "lucide-react";
import { cash, Money, quantity, Sheet } from "./Shared";

// Read-only illustrations for Features and Resources. Never hydrate a member ledger.
const rows = [
  ["09:34","09:43","Long",1,85,"Opening range",21480,"I waited for the break and traded one contract."],
  ["09:51","09:58","Short",1,-60,"Pullback",21531,"I closed the trade when the pullback failed."],
  ["10:04","10:18","Long",3,270,"Opening range",21566,"I wanted the loss back. I chose three contracts even though my limit was two."],
  ["10:31","10:44","Short",1,40,"Pullback",21619,"I was back to one contract."],
  ["10:58","11:09","Long",2,-95,"Pullback",21594,"I traded two contracts and stayed inside the limit."],
  ["11:15","11:27","Short",1,45,"Opening range",21568,"I finished with one contract and ended the session."],
] as const;

export const trades = rows.map(([start,end,side,size,pnl,setup,entry,note],i)=>({
  start,end,side,size,pnl,setup,entry,note,i,
  exit: entry+(side==="Long"?1:-1)*pnl/size/2,
  net: rows.slice(0,i+1).reduce((sum,r)=>sum+r[4],0)
}));
export type Entry = (typeof trades)[number];
export const format=(n:number)=>n.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
export const two=(n:number)=>String(n).padStart(2,"0");

export function Detail({t,close,children}:{t:Entry;close:()=>void;children?:ReactNode}) {
  return <Sheet title={`MNQ · Trade ${two(t.i+1)}`} close={close}>
    <div className="detail-meta"><span>Dec 22 &nbsp;·&nbsp; {t.start} to {t.end}</span><span>{t.side}</span></div>
    <div className="detail-profit"><Money n={t.pnl} cents/><span>Before fees</span></div>
    {t.size>2&&<div className="detail-warning"><CircleAlert size={18} className="ic"/> 1 contract above this session’s limit of 2</div>}
    <div className="data-lines">
      {[["Position",quantity(t.size)],["Entry",format(t.entry)],["Exit",format(t.exit)],["Setup",t.setup]].map(([key,value])=>
        <div key={key} className="lineup"><span>{key}</span><b>{value}</b></div>)}
    </div>
    <div className="attached-memo"><span className="label">Trade note</span><p>{t.note}</p></div>
    {children&&<div className="layer-btns">{children}</div>}
  </Sheet>;
}

export function TradeLine({t,onChoose}:{t:Entry;onChoose:(t:Entry)=>void}) {
  return <button type="button" onClick={()=>onChoose(t)} className="trade-summary">
    <span className="tile-coin">{two(t.i+1)}</span><span className="row-name">{t.start} <em>MNQ · {t.side}</em></span>
    <span className={t.size>2?"num amt gold":"num amt"}>{quantity(t.size)}</span>
    <Money n={t.pnl} cents/><ChevronRight className="ic" size={15}/>
  </button>;
}

type ChartProps={selected:Entry;onChoose:(t:Entry)=>void};
const x=(t:Entry)=>15+570*(Number(t.end.slice(0,2))*60+Number(t.end.slice(-2))-570)/117;
const y=(v:number)=>137-v*111/354;
const d=`M15 ${y(0)} `+trades.map(t=>`L${x(t)} ${y(t.net)}`).join(" ");
const values=[300,200,100,0];

export function Curve({id,selected:t,onChoose}:ChartProps&{id:string}) {
  const idx=t.i;
  return <div className="curve small" data-graph={id}>
    <div className="chart-field">
      <svg className="line-svg" viewBox="0 0 600 161" width="100%" height="100%" preserveAspectRatio="none" role="img" aria-label={"Cumulative P&L. "+trades.map(r=>r.end+" "+cash(r.net)).join(", ")}>
        <defs><linearGradient id={`fill-${id}`} x1="0" x2="0" y1="0" y2="1"><stop stopColor="#3bd9b0" stopOpacity=".2"/><stop offset="1" stopColor="#3bd9b0" stopOpacity=".005"/></linearGradient></defs>
        {values.map(v=><path key={v} d={`M0 ${y(v)}H600`} stroke="currentColor" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" opacity=".17"/>)}
        <path d={d+` L585 ${y(0)} L15 ${y(0)} Z`} fill={`url(#fill-${id})`}/>
        <path d={d} vectorEffect="non-scaling-stroke" className="curve-line" fill="none" stroke="var(--green)" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"/>
        <path d={`M${x(t)} 8 V154`} stroke={idx===2?"var(--gold)":"var(--mid)"} strokeDasharray="3 3" opacity=".75"/>
      </svg>
      {trades.map(r=><button type="button" key={r.start} className={`chart-hit ${r===t?"active":""} ${r.i===2?"breach":""}`}
        aria-pressed={r===t} onClick={()=>onChoose(r)} style={{left:x(r)/6+"%",top:y(r.net)*100/161+"%"}}
        aria-label={`Trade ${r.i+1}, ${r.end}, ${cash(r.pnl)}, cumulative ${cash(r.net)}`}><span/></button>)}
      <div className={`chart-label ${idx===2?"gold":""} ${idx===5?"anchor-end":idx===0?"anchor-start":""}`}
        style={{top:y(t.net)*100/161+"%",left:x(t)/6+"%"}}>{idx===2?"3 contracts":cash(t.net)+" total"}</div>
      <div className="chart-axis">{values.map(v=><span key={v} style={{top:y(v)*100/161+"%"}}>${v}</span>)}</div>
    </div>
    <div className="chart-times num"><span>09:30</span>{[trades[1],trades[3]].map(r=>
      <span key={r.start} style={{left:x(r)/6+"%"}}>{r.end}</span>)}<span>11:27</span></div>
  </div>;
}

export function Sizes({selected,onChoose,limit=2,pick=false}:ChartProps&{limit?:number;pick?:boolean}) {
  return <div className="sizer-board" data-id={pick?"resourceSize":"trySize"}>
    <div className="bar-space">
      {[0,1,2,3,4].map(y=><div key={y} className={y===limit?"bar-guide at-limit":"bar-guide"} style={{bottom:y*25+"%"}}><span>{y}</span></div>)}
      <div className={limit===1?"threshold ends-low":"threshold"} style={{bottom:limit*25+"%"}}><span>Limit {limit}</span></div>
      <div className="bar-buttons">{trades.map(t=>
        <button key={t.start} type="button" onClick={()=>onChoose(t)} className={`bar-touch ${t.size>limit?"past":""} ${t===selected?"selected":"other"}`}
          aria-label={`${pick?"Select":"Open"} trade at ${t.start}, ${quantity(t.size)}${t.size>limit?", above limit":""}`} aria-pressed={pick?t===selected:undefined}>
          <i className="amount-column" style={{height:t.size*25+"%"}}><b>{t.size}</b></i><span>{t.start}</span>
        </button>)}</div>
    </div>
  </div>;
}
