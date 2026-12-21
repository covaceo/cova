import {useRef,useState} from 'react';
import {CalendarDays,ChevronDown,X,Check} from 'lucide-react';
import {reviewPeriod,type ReviewRange} from '../lib/dashboardRangePresentation';
import type {CashSummary} from '../lib/brokerCash';
type Props = { trades: readonly {date:string}[]; range:ReviewRange; onChange:(range:ReviewRange)=>void; cash:CashSummary|null };
const presets=[['today','Latest session','1D'],['week','Last 7 days','7D'],['all','All trades','All']] as const;
const compactDate=(date:string)=>date.replace(/^(\w+) (\d+) – \1 (\d+),/,'$1 $2 – $3,');
export function PeriodButton({trades,range,onChange}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const [next,setNext]=useState(range);
  const current=reviewPeriod(trades,range);
  return <div className="cm-date-slot"><button type="button" className="cm-period" aria-label={`Date range: ${current.dates}`} title={`${current.dates} · ${current.anchor}`} aria-haspopup="dialog" onClick={()=>{setNext(range);ref.current?.showModal()}}><CalendarDays aria-hidden="true"/><span>{compactDate(current.dates)}</span><ChevronDown aria-hidden="true"/></button>
    <dialog className="cm-date-dialog" ref={ref} aria-labelledby="cm-period-title" onClick={e=>{if(e.target!==e.currentTarget)return;const b=e.currentTarget.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)ref.current?.close()}}>
      <div className="cm-date-head"><h2 id="cm-period-title">Date range</h2><button type="button" aria-label="Close date range" onClick={()=>ref.current?.close()}><X/></button></div>
      <p>Ranges end on your latest trade date.</p>
      {presets.map(([id,label])=><button key={id} type="button" aria-pressed={next===id} className="cm-option" onClick={()=>setNext(id)}><span>{label}</span><small>{compactDate(reviewPeriod(trades,id).dates)}</small>{next===id&&<Check/>}</button>)}
      <div className="cm-date-foot"><button type="button" onClick={()=>ref.current?.close()}>Cancel</button><button type="button" onClick={()=>{ref.current?.close();onChange(next)}}>Apply range</button></div>
    </dialog></div>;
}
export function DashboardReviewRange({trades,range,onChange,cash}:Props){
 const period=reviewPeriod(trades,range);
 return <div className="cm-ranges" role="group" aria-label="Dashboard review range">{presets.map(([id,label,short])=><button key={id} type="button" aria-label={label} title={label} aria-pressed={range===id} onClick={()=>onChange(id)}>{short}</button>)}<span className="sr-only" aria-live="polite">{period.dates} · {period.anchor}</span>{cash?.status==='available'&&<span className="cm-cash">Cash report: {cash.startDate} to {cash.endDate} · UTC, end exclusive</span>}</div>
}
