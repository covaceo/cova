import { useId, useMemo, useRef, useState, type ComponentProps } from "react";
import { ArrowUpRight, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, CircleCheck, Activity, Gauge, Info, Layers3, LockKeyhole, Minus, Plus, RotateCcw, Scale, TrendingDown } from "lucide-react";
import { evaluateRule, formatMoney, type RiskRule } from "../lib/risk";
import type { RulesEngine } from "./WorkspaceSections";
import "../styles/limitsEditor.css";
import { WorkspaceMenuButton } from "./WorkspaceShell";

type LimitsEditorProps = ComponentProps<typeof RulesEngine>;
type Analysis = LimitsEditorProps["analysis"];

const definitions = {
  maxContracts: { label:"Position size", icon:Layers3, guide:"Flags a completed trade larger than your limit.", measure:"Largest position" },
  maxDailyLoss: { label:"Daily loss", icon:CalendarDays, guide:"Flags a day if its running P&L reaches this loss, even if you recover.", measure:"Largest loss from day start" },
  maxTradeLoss: { label:"Single-trade loss", icon:TrendingDown, guide:"Flags a completed trade that loses this amount or more.", measure:"Largest single loss" },
  maxLossStreak: { label:"Loss streak", icon:Activity, guide:"Flags a run of consecutive losing trades longer than this limit.", measure:"Longest losing streak" },
  minProfitFactor: { label:"Profit factor", icon:Gauge, guide:"Compares gross profit divided by gross loss with your minimum.", measure:"Profit factor" },
  minAvgR: { label:"Average R", icon:Scale, guide:"Checks the average result in units of planned risk, where recorded.", measure:"Average R" },
} as const;

function ruleBounds(rule: RiskRule) {
  const count = rule.metric === "maxContracts" || rule.metric === "maxLossStreak";
  const minimum = rule.metric.includes("min");
  return {
    count,
    minimum,
    min: count ? 1 : minimum ? 0 : 100,
    max: rule.metric === "maxContracts" ? 10 : rule.metric === "maxLossStreak" ? 8 : minimum ? 3 : 10000,
    step: count ? 1 : minimum ? 0.05 : 50,
    unit: rule.metric === "maxContracts" ? "contracts" : rule.metric === "maxLossStreak" ? "losses" : rule.metric === "minAvgR" ? "R" : rule.metric === "minProfitFactor" ? "ratio" : "USD",
  };
}

function measured(rule:RiskRule, analysis:Analysis) {
  if(!analysis.trades.length) return null;
  switch(rule.metric) {
    case "maxContracts": return analysis.trades.reduce((n,t)=>Math.max(n,t.contracts),0);
    case "maxDailyLoss": return analysis.sessions.reduce((n,s)=>Math.max(n,-s.worstCumulativePnl,-s.pnl),0);
    case "maxTradeLoss": return analysis.trades.reduce((n,t)=>Math.max(n,-t.pnl),0);
    case "maxLossStreak": return analysis.worstLossStreak;
    case "minAvgR": return analysis.avgR;
    case "minProfitFactor": return analysis.grossLoss?analysis.profitFactor:null;
  }
}

function label(rule:RiskRule,n:number) {
  const {unit}=ruleBounds(rule);
  if(unit==="USD")return "$"+n.toLocaleString("en-US",{maximumFractionDigits:2});
  if(unit==="ratio")return n.toFixed(2);
  if(unit==="R")return n.toFixed(2)+"R";
  return n+" "+(n===1?(unit==="contracts"?"contract":"loss"):unit);
}

function outcome(rule:RiskRule,analysis:Analysis) {
  if(!rule.enabled)return "Off";
  if(!analysis.trades.length)return "No trades yet";
  if(rule.metric==="minProfitFactor"&&!analysis.grossLoss)return "No losing trades";
  const status=analysis.ruleStatuses.find(s=>s.rule.id===rule.id);
  if(!status?.evaluated)return "Not enough data";
  return status.breached?"Needs review":"Within limit";
}

function Impact({rule,analysis}:{rule:RiskRule;analysis:Analysis}) {
  const {measure}=definitions[rule.metric];
  const {max}=ruleBounds(rule);
  const amount=useMemo(()=>measured(rule,analysis),[rule.metric,analysis]);
  const status=useMemo(()=>evaluateRule(rule,analysis.trades,analysis.sessions,analysis),[rule,analysis]);
  const ceiling=Math.max(max,amount??0,rule.limit);
  const floor=Math.min(0,amount??0);
  const percent=(n:number)=>100*(n-floor)/(ceiling-floor)+"%";
  if(!rule.enabled||amount===null||!Number.isFinite(amount)) {
    return <p className="le-empty" role="status"><Info size={17}/>{!rule.enabled?"This limit is off.":!analysis.trades.length?"Add trades to check this limit.":rule.metric==="minProfitFactor"?"No losing trades to compare yet.":"Add planned risk to calculate average R."}</p>;
  }
  const showAmount=ruleBounds(rule).unit==="USD"?formatMoney(amount):label(rule,amount);
  const Icon=status.breached?CircleAlert:CircleCheck;
  return <div className="le-impact" data-breach={status.breached}>
    <div className="le-line"><span>{measure}</span><strong>{showAmount}</strong></div>
    <div className="le-meter" aria-hidden="true"><i style={{width:percent(amount)}}/><span style={{left:percent(rule.limit)}}/></div>
    <div className="le-line le-caption"><span>{label(rule,floor)}</span><span>{label(rule,ceiling)}</span></div>
    <div role="status" className="le-status"><Icon size={17}/><span>{status.summary}</span></div>
    {status.breached&&status.evidence.length>0&&<details className="le-evidence">
      <summary>Review details <ChevronDown size={16}/></summary>
      <ul>{status.evidence.slice(0,30).map((e,i)=><li key={i}>{e}</li>)}</ul>
      {status.evidence.length>30&&<p>Showing the first 30 of {status.evidence.length}.</p>}
    </details>}
  </div>;
}

function Detail({saved,analysis,locked,upgradeToPro,apply}:{
  saved:RiskRule; analysis:Analysis; locked:boolean; upgradeToPro:()=>void; apply:(next:RiskRule)=>void;
}) {
  const {label:title,icon:Icon,guide}=definitions[saved.metric];
  const {min,max,step,unit,count}=ruleBounds(saved);
  const [draft,setDraft]=useState(String(saved.limit));
  const [enabled,setEnabled]=useState(saved.enabled);
  const n=Number(draft);
  const valid=draft.trim()!==""&&Number.isFinite(n)&&n>=min&&n<=max&&(!count||Number.isInteger(n));
  const changed=!valid||n!==saved.limit||enabled!==saved.enabled;
  const value=valid?n:saved.limit;
  const preview=useMemo(()=>({...saved,limit:value,enabled}),[saved,value,enabled]);
  const adjust=(delta:number)=>setDraft(String(Math.max(min,Math.min(max,Number((value+delta).toFixed(6))))));
  const errorId=useId();
  return <article data-selected-rule={saved.id} data-rule-metric={saved.metric} className="le-card">
    <div className="le-line"><h3><Icon size={22}/>{title}</h3>
      <button className="le-switch" type="button" role="switch" disabled={locked} aria-checked={enabled}
        aria-label={`${enabled?"Disable":"Enable"} ${saved.name}`} onClick={()=>setEnabled(!enabled)}>
        {enabled?"On":"Off"}<i aria-hidden="true"/>
      </button>
    </div>
    <p className="le-guide">{guide}</p>
    <div className="le-line le-amount">
      <label>
        <input type="number" inputMode={count?"numeric":"decimal"} min={min} max={max} step={count?1:"any"}
          value={draft} disabled={locked} aria-label={saved.name+" limit"} aria-invalid={!valid}
          aria-describedby={!valid?errorId:undefined} onChange={e=>setDraft(e.target.value)}
          style={{width:Math.min(8,Math.max(1.25,draft.length+.38))+"ch"}}/>
        <span>{n===1&&count?(unit==="contracts"?"contract":"loss"):unit}</span>
      </label>
      <div>
        <button type="button" aria-label={"Decrease "+title} disabled={locked||value<=min} onClick={()=>adjust(-step)}><Minus size={18}/></button>
        <button type="button" aria-label={"Increase "+title} disabled={locked||value>=max} onClick={()=>adjust(step)}><Plus size={18}/></button>
      </div>
    </div>
    {!valid&&<p id={errorId} className="le-error" role="alert">Enter {count?"a whole number":"a value"} from {min} to {max}.</p>}
    <input type="range" className="le-slider" min={min} max={max} step={step} value={value} disabled={locked}
      aria-label={saved.name+" slider"} aria-valuetext={label(saved,value)} onChange={e=>setDraft(e.target.value)}/>
    <div className="le-line le-caption"><span>Saved limit · {saved.enabled?label(saved,saved.limit):"Off"}</span>
      {changed&&<button type="button" onClick={()=>{setDraft(String(saved.limit));setEnabled(saved.enabled);}}><RotateCcw size={14}/>Reset preview</button>}</div>
    <Impact rule={preview} analysis={analysis}/>
    {locked?<div className="le-locked"><LockKeyhole size={16}/> View-only on Free
      <button type="button" className="le-action" onClick={upgradeToPro}>Pro to edit <ArrowUpRight size={16}/></button></div>:
      changed&&<div className="le-commit">
        <span>Applies to all accounts</span>
        <button type="button" className="le-action" disabled={!valid} onClick={()=>{if(valid&&!locked)apply(preview);}}><Check size={16}/>Save limit</button>
      </div>}
  </article>;
}

export function LimitsEditor({analysis,entitlements,rules,setRules,upgradeToPro,accountControl}:LimitsEditorProps) {
  const id=useId();
  const [picked,setPicked]=useState("");
  const detail=useRef<HTMLDivElement>(null);
  const core=rules.filter(r=>!r.metric.includes("min")).sort((a,b)=>Number(b.metric==="maxContracts")-Number(a.metric==="maxContracts"));
  const advanced=rules.filter(r=>r.metric.includes("min"));
  const current=rules.find(r=>r.id===picked)??core[0]??advanced[0];
  const locked=(r:RiskRule)=>r.metric.includes("min")&&!entitlements.canEditAdvancedLimits;
  const row=(r:RiskRule)=>{
    const {icon:Icon,label:title}=definitions[r.metric];
    const status=outcome(r,analysis);
    return <button className="le-choice" type="button" key={r.id} data-rule-id={r.id} data-locked={locked(r)} aria-pressed={r===current} aria-controls={id+"-detail"}
      onClick={()=>{
        setPicked(r.id);
        if(matchMedia("(max-width:790px)").matches)requestAnimationFrame(()=>{
          detail.current?.focus({preventScroll:true});
          detail.current?.scrollIntoView({block:"start",behavior:"instant"});
        });
      }}>
      <Icon size={20}/><span><b>{title}</b><small data-warning={status==="Needs review"}>{status}</small></span>
      <span>{label(r,r.limit)}</span>{locked(r)?<><span className="sr-only">View-only on Free</span><LockKeyhole size={15}/></>:<ChevronRight size={15}/>}
    </button>;
  };
  return <section className="li-page le-page" aria-labelledby={id+"-title"}>
    <header className="li-header">
      <div className="workspace-page-title"><h1 id={id+"-title"}>Limits</h1><WorkspaceMenuButton/></div>
      {accountControl}
    </header>
    <div className="le-intro">
      <h2>Test a limit on your trades.</h2>
      <p>See which completed trades would be flagged. Your limits stay the same until you save.</p>
    </div>
    {current?<div className="le-layout">
      <div>
        <div className="le-line"><h3>Core limits</h3><span>{core.filter(r=>r.enabled).length} of {core.length} on</span></div>
        <div className="le-choices">{core.map(row)}</div>
        {advanced.length>0&&<details className="le-advanced">
          <summary>Advanced limits <ChevronDown size={17}/></summary>{advanced.map(row)}
        </details>}
        <p className="le-empty"><Info size={16}/>Cova checks completed trades. It can’t block an order.</p>
      </div>
      <div ref={detail} className="le-detail" id={id+"-detail"} tabIndex={-1}>
        <Detail key={JSON.stringify([current.id,current.enabled,current.limit,locked(current)])}
          saved={current} analysis={analysis} locked={locked(current)} upgradeToPro={upgradeToPro}
          apply={next=>{if(!locked(current))setRules(rules.map(r=>r.id===current.id?next:r));}}/>
      </div>
    </div>:<p className="le-empty">No limits configured.</p>}
  </section>;
}
