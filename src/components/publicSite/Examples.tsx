import { useRef, useState } from "react";
import { ArrowLeft, BookOpen, ChartLine, ChartNoAxesColumn, Check, CheckCheck, ChevronDown, ChevronUp, CircleAlert, CircleCheck, FileCheck2, FileSpreadsheet, FileUp, FolderOpen, Gauge, Info, LayoutGrid, Link2, Minus, MoveRight, Plus, Sparkles, Wallet } from "lucide-react";
import { ProviderResources } from "../ProviderResources";
import { cash, Closer, Exchange, Face, Link, Money, Next, Out, quantity, Sheet, Support } from "./Shared";
import { Curve, Detail, format, Sizes, TradeLine, trades, two, type Entry } from "./Session";

const features = [
  {id:"desk",Icon:LayoutGrid,name:"Risk Desk",label:"Review your results",route:"dashboard",desc:"Select a point on your curve. Open the trade below it to see what moved your P&L."},
  {id:"ask",Icon:Sparkles,name:"Covee",label:"AI trade review · Invite only",route:"covee",desc:"Covee connects questions about your results to the trades behind them."},
  {id:"journal",Icon:BookOpen,name:"Journal",label:"Link a trade to a note",route:"journal",desc:"Write down your thinking. Choose a trade to attach and save the note beside it."},
  {id:"insights",Icon:ChartNoAxesColumn,name:"Insights",label:"Compare your trades",route:"coach",desc:"Compare what you did after each loss. A single day can tell two different stories."},
  {id:"limits",Icon:Gauge,name:"Limits",label:"Test a risk rule",route:"rules",desc:"Change the size limit and see which completed trades get flagged. Your saved limits stay the same."},
  {id:"accounts",Icon:Wallet,name:"Accounts",label:"Check an import",route:"import",desc:"Keep trade history organized by account. Review the file and its destination before importing."},
] as const;
const metrics=[
  ["Gross P&L","+$285","The four wins added up to $440. Two losses took $155 off that total, before fees."],
  ["Win rate","66.7%","Four of the six trades made money. That includes one trade that exceeded the two-contract limit."],
  ["Drawdown","−$95","The running total fell from $335 to $240 after the fifth trade. The final trade earned back $45."],
] as const;

type Choose={open:(t:Entry)=>void};
function Results({open,all}:Choose&{all:()=>void}) {
  const [selected,setSelected]=useState(trades[2]);
  const [metric,setMetric]=useState<number|null>(null);
  return <div className="mini-desk">
    <div className="mini-desk-top">{metrics.map(([name,value],i)=>
      <button type="button" className="result-stat" onClick={()=>setMetric(i)} key={name}><small>{name} <Info size={13} className="ic"/></small>
        <b className="num">{i===1?value:<Money n={i?-95:285}/>}</b>
      </button>)}</div>
    <div id="features-plot"><Curve id="features" selected={selected} onChoose={setSelected}/>
      <div className="trade-line" aria-live="polite"><TradeLine t={selected} onChoose={open}/></div></div>
    {metric!==null&&<Sheet title={metrics[metric][0]} close={()=>setMetric(null)}>
      <div className="detail-profit num">{metrics[metric][1]}</div><p className="layer-lead">{metrics[metric][2]}</p>
      <div className="layer-btns"><button type="button" className="link blue" onClick={()=>{setMetric(null);all();}}>View six trades <Next/></button>
        <button type="button" className="small-btn quiet" onClick={()=>setMetric(null)}>Done</button></div>
    </Sheet>}
  </div>;
}

function Note() {
  const [linked,setLinked]=useState(trades[2]);
  const [pick,setPick]=useState(false);
  const [note,setNote]=useState("The third trade made $270, but I went from one contract to three right after a loss. My rule was two. I want to remember the size change when I review this day.");
  const [saved,setSaved]=useState<{t:Entry;note:string}|null>(null);
  const same=saved&&saved.t===linked&&saved.note===note;
  return <div className="feature-journal">
    <div className="field-title"><label htmlFor="feature-note">December 22</label><span className="inline"><BookOpen className="ic" size={16}/>Session note</span></div>
    <textarea id="feature-note" aria-label="Write a journal entry" placeholder="What changed after the loss?" maxLength={2000} rows={4} value={note} onChange={e=>setNote(e.target.value)}/>
    <div className="feature-link-row"><span><Link2 size={15} className="ic"/> Linked trade</span>
      <button type="button" className="linked-chip" onClick={()=>setPick(true)}><span>{linked.start}</span> MNQ <span>·</span> <Money n={linked.pnl} cents/><ChevronDown size={14} className="ic"/></button>
    </div>
    <div className="entry-footer"><span className="muted" id="entry-change" role="status">
      {same?"Saved on this page":saved?<button type="button" className="link" onClick={()=>{setNote(saved.note);setLinked(saved.t);}}>Restore entry</button>:"Only on this page"}
    </span><button className="work-btn action" type="button" disabled={!note.trim()||Boolean(same)} onClick={()=>setSaved({t:linked,note})}>
      <Check size={16} className="ic"/>{same?"Saved":"Save entry"}</button></div>
    {pick&&<Sheet title="Link a trade" close={()=>setPick(false)}>
      {trades.map(t=><TradeLine t={t} key={t.i} onChoose={()=>{setLinked(t);setPick(false);}}/>)}
    </Sheet>}
  </div>;
}

function Compare({open}:Choose) {
  const [second,setSecond]=useState(0);
  const loss=second?4:1;
  return <div className="loss-compare">
    <div className="compact-choice" role="group" aria-label="Compare trades after each loss">
      {["First loss","Second loss"].map((label,i)=><button type="button" key={label} onClick={()=>setSecond(i)} aria-pressed={i===second} className="loss-pick">{label}</button>)}
    </div>
    <div className="compare-content" aria-live="polite">
      <div className="compare-sides">{[trades[loss],trades[loss+1]].map((t,i)=>
        <button key={t.i} type="button" onClick={()=>open(t)} className="compare-decision">
          <span className="intro-line">{i?"Next entry":"Loss closed"} · {i?t.start:t.end}</span>
          <b className={t.size>2?"big-count gold":"big-count"}>{t.size}<small> {t.size===1?"contract":"contracts"}</small></b>
          <div className="mini-contracts" aria-hidden="true">{[0,1,2].map(n=><i className={n<t.size?(n>1?"over":"full"):""} key={n}/>)}</div>
          <span className="result-line"><Money n={t.pnl} cents/><Out/></span>
        </button>).flatMap((el,i)=>i?[<MoveRight key="to" className="ic" size={22}/>,el]:[el])}</div>
      <p className="loss-insight">{second?"You cut your size in half after the second loss.":"You tripled your size and went one contract over your limit."}</p>
    </div>
  </div>;
}

function Limit({open,list}:Choose&{list:(items:Entry[])=>void}) {
  const [limit,setLimit]=useState(2);
  const over=trades.filter(t=>t.size>limit);
  return <div className="feature-rule">
    <div className="field-title"><b>Max contracts per trade</b><button type="button" className="link muted" onClick={()=>setLimit(2)}>Reset</button></div>
    <div className="rule-preview-steps">
      <button type="button" aria-label="Lower contract limit" className="icon-button" disabled={limit===1} onClick={()=>setLimit(limit-1)}><Minus size={18}/></button>
      <div className="rule-number num" aria-live="polite">{limit} <small>{limit===1?"contract":"contracts"}</small></div>
      <button type="button" aria-label="Raise contract limit" className="icon-button" disabled={limit===4} onClick={()=>setLimit(limit+1)}><Plus size={18}/></button>
    </div>
    <Sizes selected={trades[2]} limit={limit} onChoose={open}/>
    <div className="impact" aria-live="polite">{over.length?
      <button type="button" onClick={()=>list(over)} className="link gold"><CircleAlert className="ic" size={16}/>{over.length} trade{over.length>1?"s":""} over this limit <Next/></button>:
      <span className="inline up"><CircleCheck className="ic" size={17}/> All 6 trades within this limit</span>}</div>
  </div>;
}

export function Features() {
  const [focus,setFocus]=useState<Entry|null>(null);
  const [list,setList]=useState<Entry[]|null>(null);
  const all=()=>setList(trades);
  const examples=[
    <Results open={setFocus} all={all}/>,
    <div className="feature-chat">
      <Exchange question="How much of my day came from one trade?">You finished up <span className="up">$285</span>. The trade you opened at 10:04 made <span className="up">$270</span> of that. Your other five trades added up to $15.</Exchange>
      <div className="pro-availability"><Sparkles className="ic aqua" size={15}/> Included in Cova Pro</div></div>,
    <Note/>,
    <Compare open={setFocus}/>,
    <Limit open={setFocus} list={setList}/>,
    <div className="demo-import"><div className="file-top"><FileSpreadsheet size={24} className="ic blue"/><div><b>mnq-dec-22.csv</b><p>Practice · 6 completed trades</p></div><CircleCheck size={17} className="ic up"/></div>
      <div className="in-out">{trades.slice(0,3).map(t=><TradeLine key={t.start} t={t} onChoose={setFocus}/>)}</div>
      <div className="import-more"><button type="button" className="work-btn" onClick={all}>Check all 6 rows <Next/></button></div>
    </div>,
  ];
  return <>
    <section className="feature-gallery outer"><div className="wrap">
      <div className="features-intro"><div className="public-title"><h1 className="ink-ready"><span className="ink">Inside </span><em className="ink">Cova.</em></h1></div>
        <p>Review your futures trades, check your rules and see how Covee connects your decisions to your results.</p></div>
      <nav className="feature-tracks" aria-label="Go to a feature">{features.map(({id,Icon,name,label})=>
        <button type="button" key={id} className="feature-chip" onClick={()=>{
          const article=document.getElementById("tool-"+id);
          article?.focus({preventScroll:true});
          article?.scrollIntoView({block:"start",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
        }}><span><Icon className="ic" size={17}/>{name}</span><small>{label}</small></button>)}</nav>
      <div className="feature-stack">{features.map(({id,name,Icon,route,desc},i)=>
        <article key={id} tabIndex={-1} className={`feature-tile feature-${id}`} id={"tool-"+id} aria-labelledby={"feature-title-"+id}>
          <div className="ft-top"><h2 id={"feature-title-"+id}>{id==="ask"?<Face size={32}/>:<Icon className="ic" size={22}/>}{name}</h2>
            <Link to={route} className="link muted">{id==="ask"?"Meet Covee":"Open "+name} <Out/></Link></div>
          <p className="ft-desc">{desc}</p>
          <div className="working-example" id={"show-"+id}>{examples[i]}</div>
        </article>)}</div></div>
    </section>
    {focus?<Detail t={focus} close={()=>{setFocus(null);setList(null);}}>
      {list&&<button className="link blue" type="button" onClick={()=>setFocus(null)}><ArrowLeft size={16}/>Back to trades</button>}
    </Detail>:list&&<Sheet title={list===trades?"Completed trades":"Trades over this limit"} close={()=>setList(null)}>
      {list.map(t=><TradeLine key={t.i} t={t} onChoose={setFocus}/>)}</Sheet>}
    <Closer/>
  </>;
}

const steps=[
  {title:"Export completed trades",text:"Save your history as a CSV. Here, six MNQ trades from December 22 are ready to check.",Icon:FileUp,short:"Export"},
  {title:"Check the file",text:"Pick a row. Check its time, symbol, size and P&L against the original export.",Icon:FileCheck2,short:"Check"},
  {title:"Review your session",text:"Find that trade on the curve. Each point shows your total after a trade closed.",Icon:ChartLine,short:"Review"},
  {title:"Check your limits",text:"Check whether that trade stayed within your two-contract limit, even if it made money.",Icon:Gauge,short:"Limits"},
] as const;

export function Resources() {
  const [i,setStep]=useState(0);
  const [selected,select]=useState(trades[2]);
  const [expanded,expand]=useState(true);
  const [show,open]=useState(false);
  const panel=useRef<HTMLElement>(null);
  const {Icon,title,text}=steps[i];
  const over=selected.size>2;
  function go(next:number,scroll=false) {
    setStep(next);expand(true);
    if(scroll)requestAnimationFrame(()=>{
      panel.current?.focus({preventScroll:true});
      if((panel.current?.getBoundingClientRect().top??0)<0)panel.current?.scrollIntoView({block:"start"});
    });
  }
  const evidence=<div className="selected-evidence">
    <span>Trade {two(selected.i+1)} · Entered {selected.start}</span><button type="button" className="trade-detail-jump" onClick={()=>open(true)}>
      <b>MNQ</b><span className={over?"gold":""}>{quantity(selected.size)}</span><Money n={selected.pnl} cents/><Out/></button>
  </div>;
  return <>
    <section className="walkthrough outer"><div className="wrap">
      <div className="features-intro"><div className="public-title"><h1 className="ink-ready"><span className="ink">From file </span><em className="ink">to review.</em></h1></div>
        <p>Follow one trade from your export into Risk Desk and see how it measures up against your rules.</p></div>
      <div id="walkthrough" className="import-lab">
        <nav className="step-track" aria-label="File review steps">{steps.map((step,j)=>
          <button type="button" onClick={()=>go(j)} key={j} className="step-trigger" aria-label={`Step ${j+1}, ${step.title}`} aria-pressed={i===j}>
            <span className="stage-id">{two(j+1)}</span>
            <span className="step-details"><b>{step.title}</b><small>{step.text}</small></span>
            <span className="short-title">{step.short}</span><span className="tracker-end"><Next/></span>
          </button>)}</nav>
        <div className="stage-slot" aria-live="polite">
          <section className="guide-display" aria-label={title} ref={panel} tabIndex={-1}>
            <div className="active-cap"><span className="stage-id">{two(i+1)}</span><h2>{title}</h2><Icon className="ic" size={18}/></div>
            <p className="mobile-step-text">{text}</p>
            <div className="guide-content">
              {i<2?<><div className="paper-header"><FileSpreadsheet size={20} className="ic"/><b>mnq-dec-22.csv</b><span>{!i?"6 trades":"Row "+two(selected.i+1)}</span></div>
                <div className="csv-click csv-caption"><span>#</span><span>Entry</span><span>Side</span><span>Size</span><span>P&amp;L</span><span/></div>
                <div className="filelines">{trades.map(t=>{
                  const current=i===1&&selected===t;
                  const active=current&&expanded;
                  return <div className={current?"csv-line-wrap is-open":"csv-line-wrap"} key={t.i}>
                    <button className="csv-click" type="button" aria-label={`${active?"Collapse":"Check"} trade ${t.i+1}, ${t.start}, ${quantity(t.size)}, ${cash(t.pnl)}`}
                      aria-expanded={i===1?active:undefined} onClick={()=>{select(t);if(!i)go(1);else expand(!active);}}>
                      <span>{two(t.i+1)}</span><span>{t.start}</span><span>{t.side}</span><span>{t.size}</span><Money n={t.pnl} cents/>
                      {!i?<Next/>:active?<ChevronUp size={15} className="ic"/>:<ChevronDown size={15} className="ic"/>}
                    </button>
                    {active&&<div className="paper-details"><div className="paper-label"><CheckCheck className="ic" size={16}/><span>Dec 22 · MNQ · {quantity(t.size)}</span></div>
                      <div className="paper-prices"><span>Entry <b>{format(t.entry)}</b></span><span>Exit <b>{format(t.exit)}</b></span>
                        <button className="link blue" type="button" onClick={()=>open(true)}>Open trade <Out/></button></div></div>}
                  </div>;
                })}</div></>:i===2?
                <div className="resource-curve">
                  <div className="field-title"><b>Running P&amp;L</b><span>Dec 22 · Practice</span></div>
                  <div id="resources-plot"><div className="curve-readout"><Money n={selected.net} cents/> <span>at {selected.end} close</span></div>
                    <Curve id="resources" selected={selected} onChoose={select}/>{evidence}</div>
                </div>:
                <div className="trail-size"><div className="field-title"><b>Position size</b><span>2-contract limit</span></div>
                  <Sizes selected={selected} onChoose={select} pick/>
                  <div className={over?"line-status gold":"line-status up"}>{over?<><CircleAlert className="ic" size={17}/> One contract over your limit.</>:<><CircleCheck className="ic" size={17}/> Within your size limit.</>}</div>
                  {evidence}</div>}
            </div>
            <div className="guide-controls">{i===0?<span className="small muted">Choose a row or continue</span>:
              <button type="button" onClick={()=>go(i-1,true)} className="link muted"><ArrowLeft className="ic" size={16}/> Back</button>}
              {i===3?<Link to="rules" className="work-btn action">Open Limits <Next/></Link>:
                <button type="button" className="work-btn action" onClick={()=>go(i+1,true)}>{steps[i+1].title} <Next/></button>}
            </div>
          </section>
        </div>
      </div></div>
    </section>
    {show&&<Detail t={selected} close={()=>open(false)}/>}
    <section className="quiet-note wrap"><div><FolderOpen className="ic" size={22}/><h2>Have a file ready?</h2></div>
      <div className="inline"><div><Link to="import" className="link">Explore Accounts <Next/></Link><Support className="link blue">Get help</Support></div></div></section>
    <ProviderResources/>
    <Closer/>
  </>;
}
