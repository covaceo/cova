import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronRight, Menu, Sparkles } from "lucide-react";
import { PrivacyPage, RiskPage, SecurityPage, TermsPage } from "../LegalPages";
import { InlineRiskDisclosures } from "../RiskDisclosureFooter";
import { Brand, Link, Out, Sheet, SiteContext, Support, useSite, type SiteActions } from "./Shared";
import { FolioSymbol } from "./Folio";
import { Community, Covee, Pricing } from "./Pages";
import { Features, Resources } from "./Examples";
import Home from "./Home";
import "./site.css";
import "./integration.css";

const explore = [["features","Features"],["covee","Covee"],["pricing","Pricing"],["resources","Resources"],["community","Community"]] as const;
const policies = [["disclosures","Risk Disclosure"],["privacy","Privacy"],["terms","Terms"],["security","Security"]] as const;
const all = [["overview","Home"],...explore,["privacy","Privacy & terms"]] as const;

function Header({menu,setMenu}:{menu:boolean; setMenu:(open:boolean)=>void}) {
  const {section,plan,openAuth}=useSite();
  const close=()=>setMenu(false);
  return <header className="public-nav"><div className="head-wrap">
    <Brand/>
    <nav className="public-center" aria-label="Explore Cova">
      {explore.map(([key,name])=><Link key={key} to={key} className="navtext" aria-current={section===key?"page":undefined}>
        {key==="covee"&&<Sparkles size={15} className="ic aqua"/>}{name}
      </Link>)}
    </nav>
    <div className="nav-right">
      {plan?<Link to="dashboard" className="small-btn white">Risk Desk <Out/></Link>:<>
        <button type="button" className="signin" onClick={()=>openAuth("login")}>Sign in</button>
        <button type="button" className="small-btn white" onClick={()=>openAuth("signup")}>Sign up <Out/></button>
      </>}
      <button type="button" className="icon-button navtoggle" aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={menu} onClick={()=>setMenu(true)}><Menu size={21}/></button>
    </div>
  </div>
  {menu&&<Sheet title="Explore Cova" close={close}>
    <nav className="nav-dialog" aria-label="Mobile">
      {all.map(([to,name])=><Link key={to} to={to} className="route-link" onClick={close} aria-current={section===to?"page":undefined}>
        <span>{name}</span>{section===to?<Check size={17} className="ic blue"/>:<ChevronRight size={16} className="ic"/>}
      </Link>)}
      <div className="inline">
        {plan?<Link className="btn white" to="dashboard" onClick={close}>Open Risk Desk</Link>:<>
          <button className="btn quiet" type="button" onClick={()=>{close();openAuth("login");}}>Sign in</button>
          <button className="btn white" type="button" onClick={()=>{close();openAuth("signup");}}>Start for free</button>
        </>}
      </div>
    </nav>
  </Sheet>}
  </header>;
}

function Footer() {
  const {section}=useSite();
  return <footer className="public-foot short-footer"><div className="wrap">
    <div className="footer-row"><Brand/>
      <nav aria-label="Explore more">{explore.map(([to,name])=><Link key={to} to={to}>{name}</Link>)}<Support/></nav>
    </div>
    <div className="foot-base"><span>© {new Date().getFullYear()} Cova</span>
      <nav aria-label="Policies">{policies.map(([to,name])=><Link key={to} to={to}>{name}</Link>)}</nav>
    </div>
    {section!=="disclosures"&&<div className="legal-copy"><InlineRiskDisclosures/></div>}
  </div></footer>;
}

function Content() {
  const {section,go}=useSite();
  switch(section) {
    case "features":return <Features/>;
    case "covee":return <Covee/>;
    case "pricing":return <Pricing/>;
    case "resources":return <Resources/>;
    case "community":return <Community/>;
    case "privacy":return <PrivacyPage go={go}/>;
    case "terms":return <TermsPage go={go}/>;
    case "security":return <SecurityPage go={go}/>;
    case "disclosures":return <RiskPage go={go}/>;
    default:return <Home/>;
  }
}

// Use one animation frame per move, with separate coordinates for wrapped lines.
function trackInk(root:HTMLElement) {
  const hover=matchMedia("(hover: hover) and (pointer: fine)");
  const removers=Array.from(root.querySelectorAll<HTMLElement>(".ink-ready"),head=>{
    const spans=Array.from(head.querySelectorAll<HTMLElement>(".ink"));
    let x=0,y=0,frame=0;
    function light() {
      frame=0;
      const boxes=spans.map(s=>s.getBoundingClientRect());
      spans.forEach((s,i)=>{
        s.style.setProperty("--gx",x-boxes[i].left+"px");
        s.style.setProperty("--gy",y-boxes[i].top+"px");
      });
      head.classList.add("lit");
    }
    function move(e:PointerEvent) {
      if(!hover.matches||e.pointerType==="touch")return;
      x=e.clientX;y=e.clientY;
      if(!frame)frame=requestAnimationFrame(light);
    }
    function stop() {
      cancelAnimationFrame(frame);frame=0;
      head.classList.remove("lit");
    }
    head.addEventListener("pointermove",move,{passive:true});
    head.addEventListener("pointerleave",stop);
    head.addEventListener("pointercancel",stop);
    return ()=>{
      stop();
      head.removeEventListener("pointermove",move);
      head.removeEventListener("pointerleave",stop);
      head.removeEventListener("pointercancel",stop);
    };
  });
  return ()=>removers.forEach(remove=>remove());
}

export default function PublicSite({ children, ...props }:SiteActions & { children?: ReactNode }) {
  const root=useRef<HTMLDivElement>(null);
  const [menu,setMenu]=useState(false);
  const [quiet,setQuiet]=useState(()=>matchMedia("(prefers-reduced-motion: reduce)").matches);
  const {section,covered}=props;
  useLayoutEffect(()=>{setMenu(false);},[section,covered]);
  useEffect(()=>{
    const mq=matchMedia("(prefers-reduced-motion: reduce)");
    const update=()=>setQuiet(mq.matches);
    mq.addEventListener("change",update);
    return ()=>mq.removeEventListener("change",update);
  },[]);
  useLayoutEffect(()=>quiet?undefined:trackInk(root.current!),[section,quiet]);
  useEffect(()=>{
    const title=document.title;
    const label=[...explore,...policies].find(([id])=>section===id)?.[1];
    if(label)document.title=label+" | Cova";
    return ()=>{document.title=title;};
  },[section]);
  return <SiteContext.Provider value={props}>
    <div id="cova-public" ref={root} data-motion={quiet?"quiet":"auto"} data-route={section==="overview"?"home":section} data-covered={menu||covered}>
      <FolioSymbol/>
      <div className="public-site">
        <button type="button" className="skip" onClick={()=>document.getElementById("content")?.focus()}>Skip to content</button>
        <Header menu={menu} setMenu={setMenu}/>
        <main id="content" tabIndex={-1}>{children ?? <Content/>}</main>
        <Footer/>
      </div>
    </div>
  </SiteContext.Provider>;
}
