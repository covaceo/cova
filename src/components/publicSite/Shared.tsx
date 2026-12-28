import { createContext, useContext, useLayoutEffect, useRef, type AnchorHTMLAttributes, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, X } from "lucide-react";
import type { Section } from "../../lib/appRoutes";

export type SiteActions = {
  section: Section;
  go: (section: Section) => void;
  openAuth: (mode: "login" | "signup") => void;
  upgradeToPro: () => void;
  checkoutAvailable: boolean;
  canOpenCovee: boolean;
  plan: "free" | "pro" | null;
  covered: boolean;
};

export const SiteContext = createContext<SiteActions | null>(null);
export function useSite() {
  const site = useContext(SiteContext);
  if (!site) throw Error("Missing Cova site context");
  return site;
}

type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { to: Section };
export function Link({ to, onClick, ...props }: LinkProps) {
  const { go } = useSite();
  return <a {...props} href={`#${to}`} onClick={event => {
    onClick?.(event);
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    go(to);
  }} />;
}

export const Next = () => <ArrowRight className="ic" size={17} />;
export const Out = () => <ArrowUpRight className="ic" size={16} />;
export function Brand() {
  return <Link to="overview" className="brand" aria-label="Cova home">
    <svg className="folio" viewBox="0 0 128 128" fill="currentColor" aria-hidden="true"><use href="#folio" /></svg>
    <span className="wordmark" aria-hidden="true" />
  </Link>;
}
export function Face({ size=24, reactive=false }: {size?:number; reactive?:boolean}) {
  return <svg width={size} height={size} viewBox="0 0 56 56" className={reactive ? "face reactive" : "face"} fill="none" aria-hidden="true">
    <path fill="currentColor" d="M27.95 0C43.72 0 55.33 11.31 55.33 26C55.33 40.75 43.72 52 27.95 52Q24.15 52 20.46 51.02L7.33 55.52L9.14 44.99C3.69 40.23.43 33.56.43 26C.43 11.31 12.12 0 27.95 0Z" />
    <g fill="#060F1C" className="eyes"><rect x="15.86" y="17.66" width="7.4" height="15.84" rx="3.7"/><rect x="31.06" y="17.66" width="7.4" height="15.84" rx="3.7"/></g>
  </svg>;
}
export function Exchange({ question, children }: { question:string; children:ReactNode }) {
  return <div className="covee-exchange">
    <p className="trader-bubble"><span className="sr">You. </span>{question}</p>
    <div className="covee-reply"><Face size={34}/><div className="covee-bubble"><strong>Covee</strong><p>{children}</p></div></div>
  </div>;
}
export function Start({ className="btn white", label="Start for free" }: {className?: string; label?: string}) {
  const { plan, openAuth } = useSite();
  return plan ? <Link to="dashboard" className={className}>Open Risk Desk <Next/></Link> :
    <button type="button" className={className} onClick={() => openAuth("signup")}>{label} <Next/></button>;
}

export function Closer({ pro=false }: {pro?:boolean}) {
  const { plan } = useSite();
  return <section className="closer join-band"><div className="wrap">
    <h2 className="display ink-ready"><span className="ink">Review your own session.</span></h2>
    <div className="hero-actions">
      {pro && plan !== "pro" ? <Link to="pricing" className="btn white">See Cova Pro <Next/></Link> : <Start/>}
      {!pro && plan !== "pro" && <Link to="pricing" className="btn ghost">See pricing <Next/></Link>}
    </div>
  </div></section>;
}
export function Sheet({ title, close, children }: { title:string; close:()=>void; children:ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current?.scrollTo(0,0);
    dialog.current?.querySelector<HTMLButtonElement>(".modal-head button")?.focus({preventScroll:true});
  }, [title]);
  return <dialog ref={dialog} className="sheet" aria-labelledby="modal-title"
    onCancel={e=>{e.preventDefault();close();}}
    onClick={e=>{if(e.target===dialog.current) {
      const r=e.currentTarget.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();
    }}}>
    <div className="modal-head"><h2 id="modal-title">{title}</h2>
      <button type="button" className="icon-button" onClick={close} aria-label="Close dialog"><X size={21}/></button></div>
    {children}
  </dialog>;
}

const stars = (() => {
  let seed=331;
  const rand=()=>{seed=seed*16807%2147483647;return seed/2147483647;};
  return Array.from({length:129},(_,i)=><circle key={i} cx={Math.round(rand()*1520)} cy={Math.round(rand()*760)} fill="currentColor" r={(.4+rand()**3*1.1).toFixed(1)} opacity={(.13+rand()*.63).toFixed(2)}/>);
})();
export function Stars() {
  return <svg className="stars" viewBox="0 0 1520 760" aria-hidden="true" preserveAspectRatio="xMidYMid slice">{stars}</svg>;
}

export function Support({className="",children="Support"}:{className?:string;children?:ReactNode}) {
  return <a className={className} href="mailto:support@covadesk.com">{children}</a>;
}
export function cash(n:number, cents=false) {
  return (n<0?"−":n>0?"+":"")+"$"+Math.abs(n).toLocaleString("en-US",{minimumFractionDigits:cents?2:0,maximumFractionDigits:2});
}
export function Money({n,cents=false}:{n:number;cents?:boolean}) {
  return <span className={`num ${n < 0 ? "down" : n > 0 ? "up" : "neutral"}`}>{cash(n,cents)}</span>;
}
export const quantity=(count:number)=>count+" contract"+(count===1?"":"s");
