import { useState } from "react";
import { ArrowRight, BookOpen, ChevronRight, Sparkles } from "lucide-react";
import type { Trade } from "../lib/risk";
import { rowMoneyText } from "../lib/journalAccuracy";
import { intervalText, sizeText, type sessionPattern } from "../lib/sessionPattern";
import { Face } from "./publicSite/Shared";

type Pattern=NonNullable<ReturnType<typeof sessionPattern>>;
type Point=Pattern["points"][number];
function time(at:number) {
  return new Date(at).toISOString().slice(11,16);
}
function money(t:Trade) {
  return rowMoneyText(t,t.pnl);
}

export function SessionInsight({review,read,seeTrades,openCovee,openLimits}:{
  review:Pattern;
  read:(trade:Trade)=>void;
  seeTrades:()=>void;
  openCovee?:()=>void;
  openLimits:()=>void;
}) {
  const {ordered,peak,pair,losses,over,points,focus,shown,limit}=review;
  const [selectedId,choose]=useState("");
  const selected=points.find(p=>p.trade.id===selectedId)??focus;
  const range=shown.includes(selected)?shown:points.slice(Math.max(0,Math.min(selected.index-3,points.length-7)),Math.max(7,selected.index+4));
  const max=Math.max(peak.trade.contracts,limit??0,1)+1;
  const at=(p:Point)=>ordered?time(p.start):"#"+(p.index+1);
  const label=ordered?"trade":"row";
  const plural=(n:number)=>n+" "+label+(n===1?"":"s");
  const market=range.every(p=>p.trade.market===range[0].trade.market)?range[0].trade.market:null;
  const loss=pair?.loss.trade;
  const next=pair?.next.trade;
  const title=loss&&next?loss.contracts===next.contracts?
    "You stayed at "+sizeText(next.contracts)+".":"You went from "+loss.contracts+" to "+sizeText(next.contracts)+".":
    "Your largest size was "+sizeText(peak.trade.contracts)+".";
  const other=losses.find(p=>p!==pair);
  const highlight=loss&&next&&pair?
    <>You closed {money(loss)} on {loss.market} at {time(pair.loss.end)} UTC. You opened {sizeText(next.contracts)} {intervalText(pair.gap).toLowerCase()} later.</>:
    <>{limit==null?"Position size is turned off in Limits.":over.length?
      <>{plural(over.length)} exceeded your limit of {limit}.</>:
      <>Every {label} stayed within your limit of {limit}.</>} {ordered?"":"The chart follows the saved rows."}</>;
  const highlighted=new Set(losses.flatMap(({loss,next})=>[loss,next]));
  const rows=highlighted.size?points.filter(p=>highlighted.has(p)):points;
  const showRows=rows.includes(selected)?rows:[selected,...rows];
  const visible=showRows.slice(0,6);
  if(!visible.includes(selected))visible[visible.length-1]=selected;
  return <section className="si-review" aria-label="Session review">
    <div className="si-feature">
      <div className="si-body">
        <span className="si-kicker"><Sparkles size={17}/>Session review <i/> {plural(points.length)}</span>
        <h2>{title}</h2>
        <p>{highlight} {pair&&limit!=null&&<>Your size limit is {limit}.</>}</p>
        {openCovee?<button type="button" onClick={openCovee} className="si-link"><Face size={19}/>Ask Covee <ArrowRight size={15}/></button>:
          <button type="button" onClick={openLimits} className="si-link">Check your limits <ArrowRight size={15}/></button>}
      </div>
      <div className="si-plot">
        <div className="si-line"><h3>Contracts per {label}</h3><span>{market&&market+" · "}{ordered?"Entry time (UTC)":"Recorded rows"}</span></div>
        <div className="si-chart">
          {limit!=null&&<div className="si-rule" style={{bottom:100*limit/max+"%"}}><span>Limit {limit}</span></div>}
          {range.map(p=><button type="button" key={p.trade.id} aria-pressed={p===selected} onClick={()=>choose(p.trade.id)}
            aria-label={at(p)+", "+p.trade.market+", "+sizeText(p.trade.contracts)+", "+money(p.trade)}
            data-warning={limit!=null&&p.trade.contracts>limit}>
            <i style={{height:100*p.trade.contracts/max+"%"}}><b>{p.trade.contracts}</b></i><span>{at(p)}</span></button>)}
        </div>
        {points.length>range.length&&<small>Showing {range[0].index+1} to {range[range.length-1].index+1} of {points.length}</small>}
      </div>
    </div>
    <div className="si-bottom">
      <section className="si-panel">
        <div className="si-line"><h3>Trades in this review <small>{showRows.length}</small></h3>
          <button type="button" className="si-link" onClick={seeTrades}>All trades <ArrowRight size={14}/></button></div>
        {visible.map(p=><button key={p.trade.id} className="si-row" type="button" onClick={()=>choose(p.trade.id)} aria-pressed={selected===p}>
          <span>{ordered?at(p):p.trade.date}</span>
          <span><b>{p.trade.market}</b><i data-side={p.trade.side}>{p.trade.side}</i></span>
          <span>{p.trade.setup||"Untagged"}</span><span>{sizeText(p.trade.contracts)}</span>
          <b data-sign={Math.sign(p.trade.pnl)}>{money(p.trade)}</b><ChevronRight size={14}/>
        </button>)}
      </section>
      <section className="si-panel si-check" aria-live="polite">
        <h3><BookOpen size={18}/>{selected===focus?"What to check":selected.trade.market+" · "+selected.trade.date}</h3>
        <p>{selected===focus&&other?
          <>After another loss on {other.loss.trade.date}, you went from {other.loss.trade.contracts} to {sizeText(other.next.trade.contracts)}.</>:
          selected.trade.notes.trim()?<>“{selected.trade.notes}”</>:limit!=null?
            <>This {label} was {selected.trade.contracts>limit?sizeText(selected.trade.contracts-limit)+" above":"within"} your size limit. What went into that decision?</>:
            <>What made you choose {sizeText(selected.trade.contracts)}?</>}</p>
        <button type="button" className="si-link" onClick={()=>read(selected.trade)}>{selected.trade.notes.trim()?"Read your note":"Review trade"}<ArrowRight size={15}/></button>
      </section>
    </div>
  </section>;
}
