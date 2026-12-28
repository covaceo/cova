import {createPortal} from "react-dom";
import {SlidersHorizontal} from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CandlestickChart, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp, Download, EllipsisVertical, Eye, Plus } from 'lucide-react';
import type { Trade } from '../lib/risk';
import { tradeAccountKey } from '../lib/tradovateHistory';
import type { ReviewRange } from '../lib/dashboardRangePresentation';
import { moneyText, type JournalMoneyV1 } from '../lib/journalAccuracy';
import { downloadLedger, ledgerColumns, ledgerDisplay, ledgerSource, orderLedger, type LedgerSort } from '../lib/recentTradesLedger';
import '../styles/recentTradesLedger.css';

type Props = {
  exportSlot?: HTMLDivElement|null;
  trades: readonly Trade[]; range: ReviewRange; money: JournalMoneyV1; countRows: boolean;
  onView: (trade: Trade) => void; onHistory: () => void; onAdd?: () => void; onImport: () => void; importLabel: string;
};
const rangeNames: Record<ReviewRange,string> = { all:'All trades', week:'Last 7 days', today:'Latest session' };
const rowKey = (trade: Trade) => JSON.stringify([tradeAccountKey(trade), trade.id]);

function compactPnl(value: string) {
  const suffix = value.indexOf(" (");
  return suffix < 0 ? value : <>{value.slice(0, suffix)} <small className="ledger-unit">{value.slice(suffix+1)}</small></>;
}
function formatR(value:string){return /^[+-]?\d+(?:\.\d+)?$/.test(value)?`${Number(value)>0?'+':''}${value}R`:value}
function RowActions({trade,onView}: Pick<Props,'onView'> & {trade: Trade}) {
  const trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<'first'|'last'|null>(null);
  const close = useCallback((restore = false) => {
    setOpen(null);
    if (restore) trigger.current?.focus({preventScroll:true});
  }, []);
  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) return;
    const panel = menu.current, button = trigger.current;
    panel.showPopover?.();
    const place = () => {
      const r = button.getBoundingClientRect(), viewport = button.closest('.ledger-scroll')?.getBoundingClientRect();
      if (viewport && (r.right <= viewport.left || r.left >= viewport.right || r.bottom < 0 || r.top > innerHeight)) { close(); return; }
      const d = panel.getBoundingClientRect();
      panel.style.left = Math.max(6, Math.min(innerWidth-d.width-6,r.right-d.width))+'px';
      panel.style.top = Math.max(6,r.bottom+d.height+6<=innerHeight ? r.bottom+4 : r.top-d.height-4)+'px';
    };
    const outside = (e: Event) => { if (e.target instanceof Node && !panel.contains(e.target) && !button.contains(e.target)) close(); };
    place(); panel.querySelector<HTMLButtonElement>(open==='last'?'button:last-child':'button')?.focus({preventScroll:true});
    const controller = new AbortController(); const {signal}=controller;
    document.addEventListener('pointerdown',outside,{capture:true,signal});document.addEventListener('focusin',outside,{signal});
    document.addEventListener('scroll',place,{capture:true,signal});window.addEventListener('resize',place,{signal});
    return () => { controller.abort(); if(panel.isConnected) panel.hidePopover?.(); };
  },[open,close]);
  return <><button ref={trigger} className="ledger-more" type="button" aria-label={`Actions for ${trade.market} trade on ${trade.date}`} aria-haspopup="menu" aria-expanded={!!open}
    onClick={()=>open?close(true):setOpen('first')} onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setOpen(e.key==='ArrowUp'?'last':'first');}}}><EllipsisVertical /></button>
    {open && <div ref={menu} {...{popover:'manual'}} role="menu" aria-label={`${trade.market} trade actions`} className="ledger-menu" onKeyDown={e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return;}
      if(e.key==='Tab'){close(true);return;}
      const buttons=Array.from(e.currentTarget.querySelectorAll('button'));
      if(['Home','End','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();buttons[e.key==='Home'?0:e.key==='End'?1:document.activeElement===buttons[0]?1:0]?.focus();}
    }}><button role="menuitem" tabIndex={-1} type="button" onClick={()=>{close(true);onView(trade);}}><Eye />View trade</button>
      <button role="menuitem" tabIndex={-1} type="button" onClick={()=>{close(true);downloadLedger([trade]);}}><Download />Export trade</button></div>}
  </>;
}

export function RecentTradesLedger({exportSlot,trades,range,money,countRows,onView,onHistory,onAdd,onImport,importLabel}: Props) {
  const [sort,setSort]=useState<LedgerSort|null>(null), [page,setPage]=useState(0), [size,setSize]=useState(4);
  const [selected,setSelected]=useState<ReadonlySet<string>>(()=>new Set());
  const list = useMemo(()=>orderLedger(trades,sort),[trades,sort]);
  const chosen = useMemo(()=>list.filter(t=>selected.has(rowKey(t))),[list,selected]);
  const checked = chosen.length>0 && chosen.length===list.length;
  const allBox = useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{ if(allBox.current) allBox.current.indeterminate=chosen.length>0 && !checked;
    if (chosen.length < selected.size) setSelected(new Set(chosen.map(rowKey)));
  },[chosen,checked,selected.size]);
  const pages=Math.max(1,Math.ceil(list.length/size)),current=Math.min(page,pages-1),start=current*size;
  const pager = useRef<HTMLElement>(null), focusPage = useRef(false);
  function goToPage(next: number) { if(next!==current) { focusPage.current=true; setPage(next); } }
  useLayoutEffect(()=>{
    if(focusPage.current) pager.current?.querySelector<HTMLElement>('[aria-current="page"]')?.focus({preventScroll:true});
    focusPage.current=false;
  },[current]);
  const visiblePages=Array.from({length:Math.min(3,pages)},(_,i)=>Math.max(0,Math.min(current-1,pages-3))+i);
  const unit=countRows?'row':'trade';
  const [expanded,setExpanded]=useState(false);
  const mixed = useMemo(()=>new Set(list.map(ledgerSource)).size>1,[list]);
  const yearVaries=list.length>1&&list.some(t=>t.date.slice(0,4)!==list[0].date.slice(0,4));
  const visibleColumns=expanded?ledgerColumns:[ledgerColumns[0],ledgerColumns[1],ledgerColumns[4],ledgerColumns[3],ledgerColumns[8],ledgerColumns[2]];
  const exportAction=<button type="button" className="qd-export" disabled={!list.length} aria-label={chosen.length?`Export ${chosen.length} selected trades as CSV`:'Export trades as CSV'} onClick={()=>downloadLedger(chosen.length?chosen:list)}><Download/>Export CSV{chosen.length?` (${chosen.length})`:''}</button>;
  return <section data-expanded={expanded} className="astra-recent-trades ledger-frame" aria-labelledby="astra-recent-title" id="recent-trades"><div className="ledger-card">
    <header className="ledger-head"><div><div className="ledger-title"><h2 id="astra-recent-title">Recent trades</h2><span className="qd-count" title={`${list.length} ${unit}${list.length===1?'':'s'} · ${rangeNames[range]}`}>{list.length}</span></div>
      {(expanded||money.status==='unavailable')&&<div className="ledger-summary"><strong>{list.length} {unit}{list.length===1?'':'s'}</strong><span title={money.status==='unavailable'?money.reason:undefined}><strong>{money.status==='available'?`${money.totalCents>0n?'+':''}${moneyText(money.totalCents)}`:'Unavailable'}</strong> reported P&amp;L</span></div>}</div>
      <div className="ledger-actions"><button type="button" className="cm-fields" aria-pressed={expanded} onClick={()=>{if(expanded){setPage(0);setSize(4);setSelected(new Set());}setExpanded(x=>!x)}} aria-label="Show all columns" title="Show all columns"><SlidersHorizontal/></button>{onAdd && <button className="ledger-primary" type="button" aria-haspopup="dialog" onClick={onAdd}><Plus />Add trade</button>}
        <button type="button" onClick={onImport}><Download />{importLabel}</button>
        <button type="button" aria-label="View all trades" className="qd-history" aria-haspopup="dialog" onClick={onHistory}>View all <ArrowRight/></button>
        {exportSlot?createPortal(exportAction,exportSlot):exportAction}</div></header>
    <div className="ledger-scroll" role="region" aria-label="Recent trades, scroll for all columns" tabIndex={0}><table aria-labelledby="astra-recent-title"><thead><tr>
      <th scope="col"><input type="checkbox" ref={allBox} checked={checked} disabled={!list.length} aria-label="Select all trades in this range" onChange={e=>setSelected(new Set(e.target.checked?list.map(rowKey):[]))}/></th>
      {visibleColumns.map(([field,label])=><th scope="col" key={field} data-field={field} aria-sort={sort?.field===field?(sort.direction===1?'ascending':'descending'):undefined}>
        <button type="button" aria-label={label} onClick={()=>{setSort(s=>({field,direction:s?.field===field&&s.direction===1?-1:1}));setPage(0);}}><span>{field==='pnl'&&!expanded?'P&L':label}</span>{field==='pnl'&&<span className="ledger-short">P&amp;L</span>}{sort?.field!==field?<ChevronsUpDown />:sort.direction===1?<ChevronUp />:<ChevronDown />}</button></th>)}<th scope="col" aria-label="Trade actions" /></tr></thead>
      <tbody>{list.slice(start,start+size).map(t=><tr key={rowKey(t)} data-recent-trade={t.id} data-selected={selected.has(rowKey(t))||undefined}>
        <td><input type="checkbox" checked={selected.has(rowKey(t))} aria-label={`Select ${t.market} trade for ${t.date}`} onChange={e=>{const on=e.target.checked,key=rowKey(t);setSelected(prev=>{const next=new Set(prev);if(on)next.add(key);else next.delete(key);return next;});}}/></td>
        {visibleColumns.map(([field])=><td key={field} data-field={field} data-sign={field==='pnl'?(t.pnl>0?'positive':t.pnl<0?'negative':undefined):undefined}>
          {field==='market'?<button className="ledger-market astra-trade-link" data-symbol={t.market} type="button" onClick={()=>onView(t)} title={ledgerSource(t)} aria-label={`Review ${t.market} trade from ${t.date}, ${ledgerSource(t)}`}><i aria-hidden="true"><CandlestickChart /></i><strong>{t.market}</strong>{(expanded||mixed)&&<small className={t.manual ? 'astra-manual-tag' : undefined}>{ledgerSource(t)}</small>}</button>
            :field==='side'?<span className="ledger-side" data-side={t.side}>{t.side || '—'}</span>
            :field==='date'?<time dateTime={t.date} title={ledgerDisplay(t,field)}>{expanded||yearVaries?ledgerDisplay(t,field):ledgerDisplay(t,field).replace(/, \d{4}$/, '')}</time>:field==='r'&&!expanded?formatR(ledgerDisplay(t,field)):field==='pnl'&&!expanded?compactPnl(ledgerDisplay(t,field)):ledgerDisplay(t,field)}</td>)}
        <td><RowActions trade={t} onView={onView}/></td></tr>)}{!list.length&&<tr><td colSpan={11}>No trades in this range.</td></tr>}</tbody></table></div>
    <footer className="ledger-foot" hidden={!expanded}><label className="ledger-size"><span aria-live="polite">{list.length?`Showing ${start+1}–${Math.min(start+size,list.length)} of ${list.length}`:'Showing 0 of 0'}</span><ChevronDown />
      <select aria-label="Trades per page" value={size} onChange={e=>{setSize(Number(e.target.value));setPage(0);}}>{[2,4].map(n=><option value={n} key={n}>{n} trades per page</option>)}</select></label>
      <nav ref={pager} aria-label="Trade pages"><button type="button" aria-label="Previous page" disabled={!current} onClick={()=>goToPage(current-1)}><ChevronLeft /></button>
        {visiblePages.map(p=><button type="button" key={p} aria-label={`Page ${p+1}`} aria-current={p===current?'page':undefined} className="ledger-page-number" onClick={()=>goToPage(p)}>{p+1}</button>)}
        <button type="button" aria-label="Next page" disabled={current===pages-1} onClick={()=>goToPage(current+1)}><ChevronRight /></button></nav></footer>
  </div></section>;
}
