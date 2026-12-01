import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, CandlestickChart, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, ChevronUp, Download, EllipsisVertical, Eye, Plus, Upload } from 'lucide-react';
import type { Trade } from '../lib/risk';
import type { ReviewRange } from '../lib/dashboardRangePresentation';
import { moneyText, type JournalMoneyV1 } from '../lib/journalAccuracy';
import { downloadLedger, ledgerColumns, ledgerDisplay, ledgerSource, orderLedger, type LedgerSort } from '../lib/recentTradesLedger';
import '../styles/recentTradesLedger.css';

type Props = {
  trades: readonly Trade[]; range: ReviewRange; money: JournalMoneyV1; countRows: boolean;
  onView: (id: string) => void; onHistory: () => void; onAdd?: () => void; onImport: () => void; importLabel: string;
};
const rangeNames: Record<ReviewRange,string> = { all:'All trades', week:'Last 7 days', today:'Latest session' };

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
    }}><button role="menuitem" tabIndex={-1} type="button" onClick={()=>{close(true);onView(trade.id);}}><Eye />View trade</button>
      <button role="menuitem" tabIndex={-1} type="button" onClick={()=>{close(true);downloadLedger([trade]);}}><Upload />Export trade</button></div>}
  </>;
}

export function RecentTradesLedger({trades,range,money,countRows,onView,onHistory,onAdd,onImport,importLabel}: Props) {
  const [sort,setSort]=useState<LedgerSort|null>(null), [page,setPage]=useState(0), [size,setSize]=useState(4);
  const [selected,setSelected]=useState<ReadonlySet<string>>(()=>new Set());
  const list = useMemo(()=>orderLedger(trades,sort),[trades,sort]);
  const chosen = useMemo(()=>list.filter(t=>selected.has(t.id)),[list,selected]);
  const checked = chosen.length>0 && chosen.length===list.length;
  const allBox = useRef<HTMLInputElement>(null);
  useLayoutEffect(()=>{ if(allBox.current) allBox.current.indeterminate=chosen.length>0 && !checked;
    if (chosen.length < selected.size) setSelected(new Set(chosen.map(t=>t.id)));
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
  return <section className="astra-recent-trades ledger-frame" aria-labelledby="astra-recent-title" id="recent-trades"><div className="ledger-card">
    <header className="ledger-head"><div><div className="ledger-title"><h2 id="astra-recent-title">Recent trades</h2><span>{rangeNames[range]}</span></div>
      <div className="ledger-summary"><strong>{list.length} {unit}{list.length===1?'':'s'}</strong><span title={money.status==='unavailable'?money.reason:undefined}><strong>{money.status==='available'?`${money.totalCents>0n?'+':''}${moneyText(money.totalCents)}`:'Unavailable'}</strong> reported P&amp;L</span></div></div>
      <div className="ledger-actions">{onAdd && <button className="ledger-primary" type="button" aria-haspopup="dialog" onClick={onAdd}><Plus />Add trade</button>}
        <button type="button" onClick={onImport}><Download />{importLabel}</button>
        <button type="button" disabled={!list.length} aria-label={chosen.length?`Export ${chosen.length} selected trades as CSV`:'Export trades as CSV'} onClick={()=>downloadLedger(chosen.length?chosen:list)}><Upload />Export{chosen.length?` (${chosen.length})`:''}</button></div></header>
    <div className="ledger-scroll" role="region" aria-label="Recent trades, scroll for all columns" tabIndex={0}><table aria-labelledby="astra-recent-title"><thead><tr>
      <th scope="col"><input type="checkbox" ref={allBox} checked={checked} disabled={!list.length} aria-label="Select all trades in this range" onChange={e=>setSelected(new Set(e.target.checked?list.map(t=>t.id):[]))}/></th>
      {ledgerColumns.map(([field,label])=><th scope="col" key={field} data-field={field} aria-sort={sort?.field===field?(sort.direction===1?'ascending':'descending'):undefined}>
        <button type="button" aria-label={label} onClick={()=>{setSort(s=>({field,direction:s?.field===field&&s.direction===1?-1:1}));setPage(0);}}><span>{label}</span>{field==='pnl'&&<span className="ledger-short">P&amp;L</span>}{sort?.field!==field?<ChevronsUpDown />:sort.direction===1?<ChevronUp />:<ChevronDown />}</button></th>)}<th scope="col" aria-label="Trade actions" /></tr></thead>
      <tbody>{list.slice(start,start+size).map(t=><tr key={t.id} data-recent-trade={t.id} data-selected={selected.has(t.id)||undefined}>
        <td><input type="checkbox" checked={selected.has(t.id)} aria-label={`Select ${t.market} trade for ${t.date}`} onChange={e=>{const on=e.target.checked;setSelected(prev=>{const next=new Set(prev);if(on)next.add(t.id);else next.delete(t.id);return next;});}}/></td>
        {ledgerColumns.map(([field])=><td key={field} data-field={field} data-sign={field==='pnl'?(t.pnl>0?'positive':t.pnl<0?'negative':undefined):undefined}>
          {field==='market'?<button className="ledger-market astra-trade-link" type="button" onClick={()=>onView(t.id)} aria-label={`Review ${t.market} trade from ${t.date}`}><i aria-hidden="true"><CandlestickChart /></i><strong>{t.market}</strong><small className={t.manual ? 'astra-manual-tag' : undefined}>{ledgerSource(t)}</small></button>
            :field==='side'?<span className="ledger-side" data-side={t.side}>{t.side || '—'}</span>
            :field==='date'?<time dateTime={t.date}>{ledgerDisplay(t,field)}</time>:ledgerDisplay(t,field)}</td>)}
        <td><RowActions trade={t} onView={onView}/></td></tr>)}{!list.length&&<tr><td colSpan={11}>No trades in this range.</td></tr>}</tbody></table></div>
    <footer className="ledger-foot"><label className="ledger-size"><span aria-live="polite">{list.length?`Showing ${start+1}–${Math.min(start+size,list.length)} of ${list.length}`:'Showing 0 of 0'}</span><ChevronDown />
      <select aria-label="Trades per page" value={size} onChange={e=>{setSize(Number(e.target.value));setPage(0);}}>{[2,4].map(n=><option value={n} key={n}>{n} trades per page</option>)}</select></label>
      <button type="button" className="ledger-history astra-text-link" aria-haspopup="dialog" onClick={onHistory}>View all trades <ArrowRight /></button>
      <nav ref={pager} aria-label="Trade pages"><button type="button" aria-label="Previous page" disabled={!current} onClick={()=>goToPage(current-1)}><ChevronLeft /></button>
        {visiblePages.map(p=><button type="button" key={p} aria-label={`Page ${p+1}`} aria-current={p===current?'page':undefined} className="ledger-page-number" onClick={()=>goToPage(p)}>{p+1}</button>)}
        <button type="button" aria-label="Next page" disabled={current===pages-1} onClick={()=>goToPage(current+1)}><ChevronRight /></button></nav></footer>
  </div></section>;
}
