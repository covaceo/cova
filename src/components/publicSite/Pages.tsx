import { SessionWave } from "../SessionWave";
import { type ReactNode } from "react";
import { BookOpen, Check, Layers3, Plus, ShieldCheck, TrendingDown } from "lucide-react";
import { planOptions } from "../PlanSections";
import { socialDestinations } from "../CommunityDiscordPage";
import { Closer, Exchange, Face, Link, Next, Out, Stars, Support, useSite } from "./Shared";

export function PageTitle({ children, text, action, centered=false }: { children:ReactNode; text:string; action?:ReactNode; centered?:boolean }) {
  return <div className={centered?"public-title centered":"public-title"}>
    <h1 className="ink-ready">{children}</h1><p>{text}</p>{action}
  </div>;
}

const offers=[
  {why:"Up to 25 saved trades in total.", features:["One workspace","Up to 25 trades per import","Two current insight notes","Starter risk limits"]},
  {why:"Keep reviewing after trade 25.", features:["Covee, your AI trading assistant","Unlimited imports and reviewed trades","Fully editable risk limits","All three parts of the insight brief","Direct sync access when configured"]},
];
const faq=[
  {q:"What counts toward the free limit?",a:"You can keep up to 25 trades in your free workspace. The limit is a total across imports. It doesn’t reset with each file."},
  {q:"Can I explore Cova before I sign up?",a:<>Yes. <Link to="features" className="text-link">Explore the features</Link> to see how Risk Desk, Journal, Insights and Limits work together.</>},
  {q:"Does Cova stop me from placing a trade?",a:"Cova reviews completed trades. It can show where you crossed one of your limits. It doesn’t place orders, stop trades or send signals."},
];

export function Pricing() {
  const {plan,openAuth,checkoutAvailable,upgradeToPro}=useSite();
  return <section className="price-page outer"><div className="wrap">
    <PageTitle centered text="Review a session for free. Choose Pro for Covee, unlimited trade history and custom limits.">
      <span className="ink">Start with </span><em className="ink">25 trades.</em>
    </PageTitle>
    <div className="offers">{planOptions.map(({id,name,price},i)=>
      <article className={`offer ${id}`} key={id}>
        {i===1&&<SessionWave seed={1} count={24}/>}<h2>{name}</h2><div className="price">{price}{i===1&&<span> / month</span>}</div>
        <p>{offers[i].why}</p>
        {plan==="pro"||(!i&&plan)?
          <Link to="dashboard" className={i?"btn white":"btn quiet"}>Open Risk Desk <Out/></Link>:
          i?<button type="button" className="btn white" disabled={!checkoutAvailable} onClick={upgradeToPro}>
            {checkoutAvailable?(plan?"Upgrade to Pro":"Choose Pro"):"Checkout unavailable"}<Out/></button>:
          <button type="button" className="btn quiet" onClick={()=>openAuth("signup")}>Get started free <Out/></button>}
        <ul>{offers[i].features.map(t=><li key={t}><Check className="ic" size={17}/>{t}</li>)}</ul>
        {i===1&&<div className="founding">Founding price</div>}
      </article>)}</div>
    <div className="small muted price-note">Cova reviews completed trades. No signals, order execution or payout promises.</div>
    <section className="pricing-qs"><h2 className="display">Before you start.</h2><div>{faq.map(({q,a})=>
      <details key={q}><summary>{q}<Plus className="ic" size={19}/></summary><p>{a}</p></details>)}</div></section>
  </div></section>;
}

function PetOrbit() {
  return <div className="pet-orbit" aria-hidden="true">
    <svg viewBox="0 0 800 250" fill="none">
      <defs><linearGradient id="moonlight" x1=".04" y1=".22" x2=".98" y2=".60">
        <stop stopColor="#95d5ff" stopOpacity="0"/><stop offset=".24" stopColor="#85baff" stopOpacity=".2"/>
        <stop offset=".54" stopColor="#bee7ff" stopOpacity=".6"/><stop offset=".80" stopColor="#69a2ed" stopOpacity=".28"/><stop offset="1" stopColor="#83b6f6" stopOpacity="0"/>
      </linearGradient></defs>
      <g transform="rotate(-10 400 125)" stroke="url(#moonlight)" strokeWidth=".8">
        {[0,1,2].map(i=><ellipse key={i} opacity={1-.24*i} cx="400" cy="125" rx={216+62*i} ry={55+20*i}/>)}
      </g>
      <circle cx="596" cy="61" r="2.4" fill="#d4eaff"/><circle cx="144" cy="145" r="2" fill="#72b0fc"/>
    </svg><Face size={83} reactive/>
  </div>;
}

const contexts=[
  {Icon:Layers3,title:"What you traded",body:"See where you changed size, how much a trade made and what came next."},
  {Icon:TrendingDown,title:"How the session unfolded",body:"Find the high point, the drop that followed and how much you recovered."},
  {Icon:BookOpen,title:"What you were thinking",body:"Revisit your own words alongside the time, size and result of a trade."},
];

export function Covee() {
  const {plan}=useSite();
  return <>
    <section className="meet mentor"><div className="meet-sky"><Stars/></div><div className="wrap">
      <PetOrbit/>
      <PageTitle centered text="Covee is the AI trading assistant in Cova Pro. Ask about your results, risk rules or journal notes and see the trades behind each answer.">
        <span className="ink">Meet </span><em className="ink">Covee.</em>
      </PageTitle>
      <div className="dialogue">
        <div className="subject-list"><h2 className="display">What changed<br/><em>after a loss?</em></h2>
          <p>Two losses on the same day. One led to a bigger position, the other to a smaller one.</p>
          {plan==="pro"?<Link to="ask-cova" className="btn white">Open Covee <Next/></Link>:<Link to="pricing" className="btn white">See Cova Pro <Next/></Link>}
        </div>
        <figure className="chat-panel"><div className="transcript">
          <Exchange question="Did I size up after both losses?">Only after the first. Six minutes after losing $60, you went from 1 contract to <span className="gold">3</span>. Your limit was 2.<br/><br/>After the $95 loss, you cut your size from 2 contracts to 1.</Exchange>
        </div></figure>
      </div></div>
    </section>
    <section className="context-block wrap">
      <div className="context-title"><h2 className="display">One question<br/><em>leads to another.</em></h2>
        <p>Start with a result. Follow the decision back to the trade, then compare it with what you wrote that day.</p>
        <Link to="pricing" className="btn quiet">Compare plans <Next/></Link></div>
      <div className="context-list">{contexts.map(({Icon,title,body})=>
        <div key={title} className="context-row"><Icon className="ic" size={22}/><span><strong>{title}</strong><small>{body}</small></span></div>)}</div>
    </section>
    <section className="quiet-note wrap"><div><ShieldCheck className="ic" size={22}/><h2>You make the decisions.</h2></div>
      <p>Covee reviews completed trades. Check its answers against your records. It can make mistakes. Covee doesn’t predict prices, send signals or place orders.</p>
    </section>
    <Closer pro/>
  </>;
}

export function Community() {
  return <section className="channels outer"><div className="wrap">
    <div className="community-design"><div>
      <PageTitle text="Join other traders on Discord or follow Cova on Instagram and X.">
        <span className="ink">Find Cova</span><br/><em className="ink">after the close.</em>
      </PageTitle>
    </div><div className="community-sky" aria-hidden="true"><Stars/>
      <svg className="folio" viewBox="0 0 128 128" fill="currentColor"><use href="#folio"/></svg>
      <svg viewBox="0 0 750 590" className="orbit-line" fill="none" aria-hidden="true">
        <defs><linearGradient id="ol" x1="690" x2="170" y1="100" y2="450" gradientUnits="userSpaceOnUse">
          <stop stopColor="#ffffff" stopOpacity="0"/><stop offset=".22" stopColor="#b9d8ff" stopOpacity=".7"/>
          <stop offset=".48" stopColor="#83c6ff" stopOpacity=".27"/><stop offset="1" stopColor="#8fbffe" stopOpacity="0"/>
        </linearGradient></defs>
        <path stroke="url(#ol)" strokeWidth=".85" d="M35 219 C197 41 780 13 740 179 C705 319 330 555 80 521"/><circle cx="599" cy="81" r="2.5" fill="#d4efff"/>
      </svg>
    </div></div>
    <div className="network-grid">{[1,0,2].map(i=>{
      const {name,handle,action,href,Mark}=socialDestinations[i];
      return <a key={name} href={href} target="_blank" rel="noopener noreferrer" className={`network net-${i}`}>
        <span className="brand-symbol"><Mark className="network-mark"/></span>
        <span className="network-name"><b>{name}</b><small>{i===1?"Cova community":handle}</small></span>
        <span className="network-target">{action}<Out/></span>
      </a>;
    })}</div>
    <div className="trust-row"><ShieldCheck className="ic" size={21}/><div><h2>Keep your account private.</h2>
      <p>Cova won’t ask for login details or offer signals, copy trading or account management.</p></div>
      <Support className="link soft">Contact support <Next/></Support>
    </div>
  </div></section>;
}
