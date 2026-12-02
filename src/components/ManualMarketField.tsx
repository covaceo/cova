import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import '../styles/manualDeskControls.css';

// Suggestions, not an allowlist: the manual-trade validator remains authoritative.
const markets = [
  ['ES', 'E-mini S&P 500', 'Index futures', 'SPX'],
  ['NQ', 'E-mini Nasdaq-100', 'Index futures', 'NDX'],
  ['YM', 'E-mini Dow', 'Index futures', 'DJIA'],
  ['RTY', 'E-mini Russell 2000', 'Index futures'],
  ['MES', 'Micro E-mini S&P 500', 'Index futures', 'SPX'],
  ['MNQ', 'Micro E-mini Nasdaq-100', 'Index futures', 'NDX'],
  ['MYM', 'Micro E-mini Dow', 'Index futures', 'DJIA'],
  ['M2K', 'Micro E-mini Russell 2000', 'Index futures'],
  ['GC', 'Gold', 'Metals'], ['MGC', 'Micro Gold', 'Metals'],
  ['SI', 'Silver', 'Metals'], ['SIL', 'Micro Silver', 'Metals'], ['HG', 'Copper', 'Metals'],
  ['CL', 'WTI Crude Oil', 'Energy'], ['MCL', 'Micro WTI Crude Oil', 'Energy'], ['NG', 'Natural Gas', 'Energy'],
  ['ZB', 'U.S. Treasury Bond', 'Treasuries'], ['ZN', '10-Year U.S. Treasury Note', 'Treasuries'],
  ['ZF', '5-Year U.S. Treasury Note', 'Treasuries'], ['ZT', '2-Year U.S. Treasury Note', 'Treasuries'],
  ['', 'Enter another symbol', 'Other', 'custom manual'],
];

function matchingMarkets(query: string) {
  const symbol = query.trim().toUpperCase();
  if (!symbol) return markets;
  const matches = markets.filter(row => row.join(' ').toUpperCase().includes(symbol));
  const exact = matches.find(row => row[0] === symbol);
  if (exact) return [exact, ...matches.filter(row => row !== exact)];
  // Match appendManualTrade's symbol syntax, not broker instrument availability.
  if (/^[A-Z0-9][A-Z0-9./-]{0,19}$/.test(symbol)) matches.push([symbol, 'Use this symbol', 'Custom symbol']);
  return matches;
}

export function ManualMarketField() {
  const id = useId(), listId = `${id}-list`;
  const root = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null), search = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(''), [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(false);
  const [query, setQuery] = useState(''), [active, setActive] = useState(0);
  const visible = matchingMarkets(query);
  const optionId = (index:number) => `${id}-option-${index}`;
  function show(last = false) {
    const index = markets.findIndex(row => row[0] === value && value !== '');
    setQuery('');setActive(last ? markets.length - 1 : Math.max(0, index));setOpen(true);
  }
  function close() { setOpen(false); field.current?.focus({preventScroll:true}); }
  function select(row: string[]) { setValue(row[0]); setCustom(!row[0]); close(); }
  useLayoutEffect(() => { if (open) search.current?.focus(); }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const list = document.getElementById(listId), row = document.getElementById(`${id}-option-${active}`);
    if (!list || !row) return;
    const bounds = list.getBoundingClientRect(), target = row.getBoundingClientRect();
    if (target.bottom > bounds.bottom) list.scrollTop += target.bottom - bounds.bottom;
    else if (target.top < bounds.top) list.scrollTop += target.top - bounds.top;
  }, [id, listId, open, active, query]);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown',outside,true);
    return () => document.removeEventListener('pointerdown',outside,true);
  }, [open]);
  function navigate(e:KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const count = visible.length;
    if (e.key === 'Escape') { e.preventDefault();e.stopPropagation();close();return; }
    if (e.key === 'Enter') { e.preventDefault();if (visible[active]) select(visible[active]);return; }
    if (!(count && ['ArrowDown','ArrowUp','Home','End','PageDown','PageUp'].includes(e.key))) return;
    e.preventDefault();
    const index = e.key === 'Home' ? 0 : e.key === 'End' ? count-1 : e.key === 'PageDown' ? Math.min(count-1,active+8) : e.key === 'PageUp' ? Math.max(0,active-8) : (active+(e.key==='ArrowDown'?1:count-1))%count;
    setActive(index);
  }
  return <div className="manual-market" data-open={open} ref={root} onBlur={e=>{if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);}}>
    <div className="manual-market-field">
    <label htmlFor={id}>Market</label>
    <div className="manual-market-control">
      <input ref={field} id={id} name="market" required maxLength={20} autoComplete="off" spellCheck={false}
        role="combobox" aria-expanded={open} aria-controls={open ? listId : undefined} aria-haspopup="listbox" placeholder={custom ? 'Enter symbol' : 'Choose a market'} value={value}
        onChange={e=>{setValue(e.target.value);setCustom(true);}} onClick={()=>{if (!custom) show();}} onKeyDown={e=>{
          if (!e.nativeEvent.isComposing && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && ['Enter',' ','ArrowDown','ArrowUp'].includes(e.key)) { e.preventDefault();show(e.key==='ArrowUp'); }
        }}/>
      {value && <button className="manual-market-clear" type="button" aria-label="Clear Market" onClick={()=>{setValue('');setCustom(false);close();}}><X aria-hidden="true"/></button>}
      {custom ? <button type="button" className="manual-market-browse" aria-label="Browse markets" aria-expanded={open} onClick={()=>open ? close() : show()}><ChevronDown aria-hidden="true"/></button> : <ChevronDown aria-hidden="true" className="manual-market-chevron" data-open={open}/>}
    </div>
    </div>
    {open && <div className="manual-market-panel">
      <div className="manual-market-search"><Search aria-hidden="true"/><input ref={search} type="text" autoComplete="off" spellCheck={false} placeholder="Search markets or symbols" aria-label="Search markets or symbols" role="combobox" aria-autocomplete="list" aria-controls={listId} aria-expanded="true" aria-activedescendant={visible[active]?optionId(active):undefined} value={query} onChange={e=>{setQuery(e.target.value);setActive(0);}} onBlur={()=>setOpen(false)} onKeyDown={navigate}/></div>
      <div className="manual-market-list" id={listId} role="listbox" aria-label="Markets" tabIndex={-1}>
        {visible.map((row,i)=><div key={row[1]} role="presentation">
          {row[2]!==visible[i-1]?.[2] && <div className="manual-market-group" aria-hidden="true">{row[2]}</div>}
          <div id={optionId(i)} role="option" aria-selected={Boolean(value)&&row[0]===value} data-active={active===i}
            onPointerMove={e=>{if(e.pointerType!=='touch')setActive(i);}} onMouseDown={e=>e.preventDefault()} onClick={()=>select(row)}>
            {value && row[0]===value && <Check aria-hidden="true"/>}<span>{row[1]}</span>{row[0] && <small>{row[0]}</small>}
          </div></div>)}
      </div>
      {!visible.length && <p role="status">No matching markets.</p>}
    </div>}
  </div>;
}
