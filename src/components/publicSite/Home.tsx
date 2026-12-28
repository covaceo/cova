import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { BookOpen, ChartNoAxesColumn, Gauge, NotebookPen, TriangleAlert } from "lucide-react";
import { Closer, Exchange, Face, Link, Money, Next, Stars, Start, quantity } from "./Shared";
import { animateHome } from "./orbit";
import { drawReview } from "./reviewArt";
import { reviews } from "./reviews";

function Hero() {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => animateHome(ref.current!.closest<HTMLElement>("#cova-public")!), []);
  return <section className="hero-outer opener" ref={ref} data-hold="true" aria-labelledby="opening-title">
    <div className="orbital-view" aria-hidden="true">
      <div className="orbit-world">
        <div className="earth-pan">
          <picture>
            <source media="(max-width:760px) and (max-resolution:2.2dppx), (max-width:930px) and (max-resolution:1.18dppx)" srcSet="/media/orbit/sky-medium.webp" />
            <img alt="" decoding="sync" draggable={false} src="/media/orbit/sunrise.webp" />
          </picture>
          <div className="horizon-light"><div className="corona" /><div className="dawn-ray"/></div>
        </div>
      </div>
      <div className="orbital-grade" />
      <div className="high-orbit"><Stars/><i className="sky-trace"/></div>
      <div className="spacewalker">
        <picture>
          <source media="(max-width:760px) and (max-resolution:3.5dppx), (max-width:945px) and (max-resolution:2dppx)" srcSet="/media/orbit/suit-medium.webp"/>
          <img alt="" decoding="sync" draggable={false} src="/media/orbit/astronaut.webp"/>
        </picture>
        <div className="helmet-light"/>
      </div>
      <div className="orbit-world optics"><div className="sun-position"><div className="lens-light"/></div></div>
    </div>
    <div className="wrap orbit-content">
      <div className="hero-copy">
        <h1 id="opening-title" className="ink-ready" aria-label="You made money. Did you trade well?">
          <span className="type-line"><span className="ink">You made money.</span></span>
          <span className="type-line reply-type"><span className="ink frost">Did you trade well?</span></span>
        </h1>
        <p>Cova checks your futures trades against your rules. See how Covee spots a change in size after a loss.</p>
        <div className="hero-actions"><Start/><Link to="covee" className="btn ghost"><Face size={19}/> Meet Covee</Link></div>
        <div className="subnote">No credit card required</div>
      </div>
    </div>
  </section>;
}

function Testimonials() {
  return <section id="reviews" className="testimonials wrap" aria-labelledby="reviews-title" data-testimonial-layout="columns">
    <h2 id="reviews-title" className="display ink-ready"><span className="ink">What people </span><em className="ink">are saying</em></h2>
    <div className="review-stack">{reviews.map(({name, quote, rating, avatar}, i) =>
      <blockquote className="trader-quote" key={name}>
        <p>“{quote}”</p>
        <footer>
          <span className="review-author"><img data-review-avatar={i+1} src={avatar} alt="" loading="lazy" decoding="async" width="44" height="44"/><strong>{name}</strong></span>
          <span className="review-rating" role="img" aria-label={`${rating} out of 5 stars`}><span aria-hidden="true">{"★".repeat(rating)}</span><small aria-hidden="true">{rating}/5</small></span>
        </footer>
      </blockquote>)}</div>
  </section>;
}

// One fixed public example shared by the conversation, position study and review.
// These four points are separate from the user's own history and never call Covee.
const points = [
  { start:"09:34", size:1, net:85, x:.10 },
  { start:"11:08", size:1, net:25, x:.10+.80*94/298 },
  { start:"12:46", size:3, net:295, x:.10+.80*192/298 },
  { start:"14:32", size:1, net:285, x:.90 },
] as const;
const limit = 2;
function Clock({time}:{time:string}) {
  const [h, m]=time.split(":");
  return <time dateTime={time}>{Number(h)%12 || 12}:{m} <small>{Number(h)<12?"AM":"PM"}</small></time>;
}
const sizeY=(value:number)=>((3.85-value)/3.6*100)+"%";
function PositionStudy() {
  const ref=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const node=ref.current!;
    if(!window.IntersectionObserver || matchMedia("(prefers-reduced-motion: reduce)").matches)return;
    node.classList.add("cs-ready");
    const observer=new IntersectionObserver(entries=>{
      const inside=entries.some(e=>e.isIntersecting&&e.intersectionRatio>.09);
      node.classList.toggle("in-frame",inside);
      if(inside)node.classList.add("first-look");
    },{threshold:.10});
    observer.observe(node);
    return ()=>{node.classList.remove("cs-ready");observer.disconnect();};
  },[]);
  return <figure className="contract-study" ref={ref} aria-label="Position size in contracts">
    <div className="cs-title"><h3>Position size</h3></div>
    <div className="cs-graph" style={{"--level":sizeY(limit)} as CSSProperties}>
      <div className="cs-plane">
        <div className="cs-grid" aria-hidden="true">{[1,2,3].map(n=><span key={n} data-value={n} style={{top:sizeY(n)}}/>)}</div>
        <div className="cs-threshold"><span>Limit {limit}</span></div>
        <div className="cs-scan" aria-hidden="true"><canvas className="cs-line"/></div>
        <ol className="cs-columns">{points.map(t=>
          <li key={t.start} className={t.size>limit?"cs-bar beyond":"cs-bar"}
            style={{"--point-x":t.x*100+"%","--point":sizeY(t.size),"--delay":Math.round(t.x*1320)+"ms"} as CSSProperties}>
            <span aria-hidden="true" className="cs-pin">{t.size>limit&&<span className="cs-callout"><TriangleAlert className="ic" size={15}/>1 over</span>}</span>
            <Clock time={t.start}/><span className="sr">, {quantity(t.size)}{t.size>limit?", one over the limit":""}</span>
          </li>)}</ol>
      </div>
    </div>
    <figcaption className="cs-sequence">
      <div className="cs-event"><Clock time="12:40"/><span>Closed for <b className="down">−$60</b></span></div>
      <div className="cs-span"><strong>6 min later</strong><i aria-hidden="true"/></div>
      <div className="cs-event"><Clock time="12:46"/><span>Opened <b className="cs-warning">3 contracts</b></span></div>
    </figcaption>
  </figure>;
}

const topics = [
  {id:"journal",label:"Journal",Icon:BookOpen,title:"Write down ",accent:"what changed."},
  {id:"insights",label:"Insights",Icon:ChartNoAxesColumn,title:"What happened ",accent:"after a loss?"},
  {id:"limits",label:"Limits",Icon:Gauge,title:"Did you stay ",accent:"within your limit?"},
];

function Story({mode}:{mode:number}) {
  if(mode===1)return <>
    <h3>You <em>tripled</em> your size.</h3>
    <p>Six minutes after losing $60, you went from <span className="no-break">1 contract</span> to 3.</p>
    <div className="size-signal broken"><TriangleAlert className="ic" size={18}/>1 contract over your limit</div>
  </>;
  if(mode===2)return <>
    <div className="limit-status"><span><TriangleAlert className="ic" size={18}/>Limit breached</span><Clock time="12:46"/></div>
    <h3>1 contract <em>over.</em></h3><p>1 of 4 trades exceeded the limit.</p>
  </>;
  return <div className="recall-entry">
    <div className="recall-meta"><NotebookPen className="ic" size={19}/> Trade note</div>
    <p className="recall-note"><span className="recall-intent">I wanted <em>the loss back.</em></span> I chose three contracts <span className="no-break">even though</span> my limit was two.</p>
    <div className="recall-trade"><Clock time="12:46"/><i/>3 contracts<i/><Money n={270}/></div>
  </div>;
}

function Visual({mode}:{mode:number}) {
  if(mode===2)return <div className="risk-meter" data-limit={limit} data-size={3} role="img" aria-label="12:46 PM. Position 3 contracts. Limit 2. One contract over.">
    <canvas className="risk-arc" aria-hidden="true"/>
    <span className="risk-marker" aria-hidden="true">Limit 2</span>
    <div className="risk-total" aria-hidden="true"><strong>3</strong><span>contracts</span></div>
  </div>;
  if(mode===1)return <div className="recall-pair">
    <div className="pair-table" aria-hidden="true"/>
    {[1,3].map((size,i)=><div className="recall-point" key={size}>
      <div className="recall-point-label">{i?"Next trade":"Loss"}</div>
      <div className="crystal-stage" aria-hidden="true">{Array.from({length:size},(_,k)=>
        <canvas className="crystal" key={k} data-layer={k} data-high={k>=limit} data-top={k===size-1}
          style={{"--order":k,"--delay":(i?255:30)+k*120+"ms"} as CSSProperties}/>)}</div>
      <strong>{quantity(size)}</strong><div className="pair-detail"><Clock time={i?"12:46":"12:40"}/><Money n={i?270:-60}/></div>
    </div>).flatMap((node,i)=>i?[<div className="recall-leads" key="gap" aria-hidden="true"><span>6 min</span><i/></div>,node]:[node])}
  </div>;
  return <figure className="recall-curve" aria-label="Session profit and loss across four trades">
    <figcaption className="recall-curve-total"><span>Session P&amp;L</span><Money n={285}/></figcaption>
    <div className="recall-plot">
      <canvas className="session-canvas" aria-hidden="true"/>
      <ol className="recall-handles">{points.map((t,i)=>
        <li key={t.start} className={i===2?"featured":""} style={{"--point-x":t.x*100+"%","--rise":(400-t.net)/462*100+"%"} as CSSProperties}>
          <Clock time={t.start}/><span className="sr">, running P&amp;L ${t.net}</span>
        </li>)}</ol>
    </div>
  </figure>;
}

function Review() {
  const ref=useRef<HTMLElement>(null);
  const [mode,setMode]=useState(()=>Math.max(0,topics.findIndex(t=>location.hash==="#review-"+t.id)));
  const tab=topics[mode],previous=useRef(mode);
  useLayoutEffect(()=>{
    const root=ref.current!.closest<HTMLElement>("#cova-public")!;
    const cleanup=drawReview(root,points,limit,mode);
    if(previous.current!==mode&&root.dataset.motion!=="quiet") {
      root.querySelectorAll("#review-heading,.recall-copy,.recall-visual").forEach(el=>
        el.animate?.([{opacity:.43,transform:"translateY(4px)"},{opacity:1,transform:"none"}],{duration:210,easing:"cubic-bezier(.2,.75,.25,1)"}));
    }
    previous.current=mode;
    return cleanup;
  },[mode]);
  function onKey(event:KeyboardEvent<HTMLDivElement>) {
    if(event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return;
    const next=({Home:0,End:2,ArrowLeft:(mode+2)%3,ArrowRight:(mode+1)%3} as Record<string,number>)[event.key];
    if(next===undefined)return;
    event.preventDefault();setMode(next);
    event.currentTarget.querySelectorAll("button")[next].focus({preventScroll:true});
  }
  return <section className="chapters" id="chapters" aria-labelledby="review-heading" ref={ref}>
    <div className="review-wrap wrap">
      <h2 className="display ink-ready" id="review-heading"><span className="ink">{tab.title}</span><em className="ink">{tab.accent}</em></h2>
      <div className="recall" data-view={tab.id} data-breach={mode===2}>
        <div className="recall-tabs" role="tablist" aria-label="Session review" onKeyDown={onKey}>
          {topics.map(({id,label,Icon},i)=><button type="button" key={id} onClick={()=>setMode(i)} className="recall-tab"
            id={`review-${id}-tab`} role="tab" aria-selected={i===mode} tabIndex={i===mode?0:-1} aria-controls="recall-body">
            <span><Icon className="ic" size={19}/>{label}</span></button>)}
        </div>
        <section id="recall-body" role="tabpanel" aria-labelledby={`review-${tab.id}-tab`}>
          <div className="recall-story">
            <div className="leaves" aria-hidden="true"><i className="leaf"/><i className="leaf"/><i className="leaf"/><span className="binding"/>
              <svg className="stamp" viewBox="0 0 128 128" focusable="false"><use href="#folio"/></svg></div>
            <div className="recall-copy"><Story mode={mode}/></div>
          </div>
          <div className="recall-visual"><div className="recall-display"><Visual mode={mode}/></div></div>
        </section>
      </div>
    </div>
  </section>;
}

export default function Home() {
  return <>
    <Hero/><Testimonials/>
    <section className="home-review wrap" id="example" aria-labelledby="demo-title">
      <div id="home-finding" className="explain-grid">
        <div className="explain-copy">
          <h2 id="demo-title" className="display ink-ready"><span className="ink">Meet </span><em className="ink">Covee</em></h2>
          <p className="covee-intro">Cova’s AI trading assistant. Available by invitation.</p>
          <Exchange question="I made $285 today. Did I stick to my size limit?">You went over once, on your <span className="up no-break">$270 win</span>. Six minutes after a $60 loss, you opened <span className="cs-warning">3&nbsp;contracts</span>. Your limit was&nbsp;2.</Exchange>
          <Link to="covee" className="link aqua covee-learn">More about Covee <Next/></Link>
        </div>
        <div className="sizing-story"><PositionStudy/></div>
      </div>
    </section>
    <Review/><Closer/>
  </>;
}
