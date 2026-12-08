import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ArrowLeft, Search, X } from 'lucide-react';
import type { Section } from '../lib/appRoutes';
import type { Trade } from '../lib/risk';
import { rowMoneyText } from '../lib/journalAccuracy';
import { tradeAccountKey } from '../lib/tradovateHistory';
import { buildWorkspaceSearchIndex, deskSearchTargets, type DeskTarget, readWorkspaceSearchJournals, searchWorkspace, tradeSearchFields, type WorkspaceSearchResult } from '../lib/workspaceSearch';
import '../styles/workspaceSearch.css';

export type WorkspaceSearchSource = {
  askCovaEnabled?: boolean;
  owner: string;
  scopeKey: string;
  trades: readonly Trade[];
  names: Record<string, string>;
  isCurrent: () => boolean;
};
export type WorkspaceSearchHandle = { open: (edge?: 'first' | 'last', button?: HTMLElement) => void; revoke: () => void };
const PAGE_SIZE = 30;
const resultGroup = { Action:'Actions', Section:'Sections', Page: 'Pages', Trade: 'Trades', 'Journal note': 'Journal notes' };

function highlighted(text: string, query: string) {
  const words = [...new Set(query.trim().split(/\s+/u).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!words.length || query.length > 512) return text;
  const pattern = new RegExp(`(${words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'giu');
  return text.split(pattern).map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part);
}

// Ignore paint-only closing drawers and invisible breakpoint variants.
function visibleButton(selector: string) {
  return [...document.querySelectorAll<HTMLButtonElement>(selector)].find(button => button.checkVisibility() && !button.closest('[inert],dialog:not([open])'));
}
function deskElement(key: DeskTarget) {
  const el = document.querySelector<HTMLElement>(`.astra-dashboard ${deskSearchTargets[key].selector}`);
  return el && el.checkVisibility() && !el.matches(':disabled') ? el : null;
}
function headerAnchor() { return visibleButton('[data-workspace-find="header"]') || visibleButton('.workspace-menu-trigger,.operator-mobile-menu-toggle'); }
function defaultAnchor() { return visibleButton('[data-workspace-find="inline"]') || headerAnchor(); }
function allowed(anchor: HTMLElement, ownDetail?: HTMLDialogElement) {
  if (anchor.closest('[inert]') || [...document.querySelectorAll<HTMLElement>('[aria-modal="true"]:not(dialog)')].some(el=>el.checkVisibility())) return false;
  return [...document.querySelectorAll('dialog:modal')].every(modal => modal === ownDetail || (modal.matches('.workspace-menu-dialog') && modal.contains(anchor)));
}
/** Query and selection live only in the authorized, mounted finder. */
export const WorkspaceSearch = forwardRef<WorkspaceSearchHandle, { source?: WorkspaceSearchSource; section: Section; go: (section: Section) => void; closeMenus: () => void }>(function WorkspaceSearch({source, section, go, closeMenus}, ref) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const scrollActive = useRef(false);
  const [revision, refresh] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const authority = useRef<string | null>(null);
  const current = useRef({source, go}); current.current = {source, go};
  const originSection = useRef(section);
  const liveSection = useRef(section); liveSection.current = section;
  const ready = Boolean(source?.isCurrent());
  const namesKey = JSON.stringify(source?.names || {});
  const index = useMemo(() => {
    if (!open || !ready || !source) return [];
    return buildWorkspaceSearchIndex({owner: source.owner, trades: source.trades, names: source.names,
      journals: readWorkspaceSearchJournals(source.owner, [...new Set([...source.trades.map(tradeAccountKey), ...Object.keys(source.names)])])}, source.owner, section === 'dashboard' ? (Object.keys(deskSearchTargets) as DeskTarget[]).filter(id => deskElement(id)) : [], source.askCovaEnabled);
  }, [open, ready, source?.askCovaEnabled, source?.owner, source?.scopeKey, source?.trades, namesKey, revision, section]);
  const results = useMemo(() => {
    const grouped = new Map<WorkspaceSearchResult['kind'], WorkspaceSearchResult[]>();
    for (const item of searchWorkspace(index, query, section)) {
      const list=grouped.get(item.kind);
      if(list) list.push(item); else grouped.set(item.kind,[item]);
    }
    return [...grouped.values()].flat();
  }, [index, query, section]);
  const currentIndex = useRef(index); currentIndex.current = index;
  const selected = selectedKey ? index.find(item => item.key === selectedKey) : undefined;
  const activeIndex = active < 0 ? Math.max(0, results.length - 1) : Math.min(active, Math.max(0, results.length - 1));
  const page = Math.floor(activeIndex / PAGE_SIZE);
  const visible = results.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  // Page through the grouped results without dropping or duplicating identities.
  const groups: { kind: WorkspaceSearchResult['kind']; start: number; items: WorkspaceSearchResult[] }[] = [];
  visible.forEach((item, offset) => {
    const last = groups[groups.length - 1];
    if (last?.kind === item.kind) last.items.push(item);
    else groups.push({ kind: item.kind, start: page * PAGE_SIZE + offset, items: [item] });
  });
  const valid = () => !!current.current.source?.isCurrent() && authority.current === current.current.source.scopeKey;
  function close(restore = false) {
    authority.current = null;
    const original = opener.current;
    opener.current = null;
    dialogRef.current?.close();
    setOpen(false); setQuery(''); setSelectedKey(null); setActive(0);
    if (restore) {
      const target = original?.isConnected && original.checkVisibility() && !original.closest('[inert],dialog:not([open])') ? original
        : original?.dataset.workspaceFind === 'inline' ? visibleButton('.workspace-menu-trigger,.operator-mobile-menu-toggle') : defaultAnchor();
      if (target && allowed(target)) target.focus({preventScroll:true});
    }
  }
  function back() {
    const panel = dialogRef.current;
    if (!panel?.matches(':modal') || !allowed(panel, panel)) return;
    // The inline menu closed on activation; its replacement may also have changed at a breakpoint.
    const original = opener.current;
    const target = original?.isConnected && original.checkVisibility() && !original.closest('[inert],dialog:not([open])') ? original : headerAnchor();
    if (!target || !allowed(target, panel)) { close(); return; }
    opener.current = target;
    scrollActive.current = true; setSelectedKey(null);
  }
  function reveal(edge: 'first' | 'last' = 'first', button?: HTMLElement) {
    const live = current.current.source;
    const anchor = button || defaultAnchor();
    if (!live?.isCurrent() || !anchor || !allowed(anchor)) return;
    if (!button && !anchor.closest('#operator-mobile-menu,dialog:modal')) anchor.scrollIntoView({block:'nearest',behavior:'instant'});
    if (authority.current && opener.current === anchor && button) { close(true); return; }
    opener.current = anchor;
    originSection.current = liveSection.current;
    authority.current = live.scopeKey;
    scrollActive.current = true; setActive(edge === 'last' ? -1 : 0);
    refresh(value => value + 1); setOpen(true);
  }
  useImperativeHandle(ref, () => ({open: reveal, revoke: () => flushSync(() => close())}));
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) return;
      const panel = dialogRef.current;
      if (panel?.matches(':modal') && !allowed(panel, panel)) return;
      if (event.key === 'Escape' && panel?.open && (panel.matches(':modal') || (opener.current && allowed(opener.current)))) {
        event.preventDefault(); event.stopPropagation(); close(true); return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.altKey) {
        if (panel?.matches(':modal')) { event.preventDefault(); back(); return; }
        const anchor = defaultAnchor();
        if (!anchor || !allowed(anchor)) return;
        event.preventDefault();
        if (panel?.open) inputRef.current?.focus(); else reveal();
      }
    };
    const request = (event: Event) => reveal('first',event instanceof CustomEvent && event.detail instanceof HTMLButtonElement ? event.detail : undefined);
    // Opening always rebuilds the index. Only an open reader needs immediate
    // invalidation; account-name hydration also emits during React's commit.
    const update = () => { if (dialogRef.current?.open) flushSync(() => refresh(value => value + 1)); };
    window.addEventListener('keydown', keyboard, true);
    window.addEventListener('cova:open-workspace-search', request);
    for (const name of ['storage','cova:workspace-local-change','cova:account-names']) window.addEventListener(name, update);
    return () => {
      window.removeEventListener('keydown', keyboard, true); window.removeEventListener('cova:open-workspace-search', request);
      for (const name of ['storage','cova:workspace-local-change','cova:account-names']) window.removeEventListener(name, update);
    };
  }, []);
  useLayoutEffect(() => { if (open && (!ready || authority.current !== source?.scopeKey || originSection.current !== section)) close(); }, [open, ready, source?.scopeKey, section]);
  const detail = Boolean(selectedKey);
  const anchor = opener.current;
    const inline = !detail && anchor?.dataset.workspaceFind === 'inline';
    useLayoutEffect(() => {
      const dialog = dialogRef.current;
    if (!open || !dialog || !anchor) return;
    if (detail) {
      const previous = document.body.style.overflow;
      dialog.showModal(); document.body.style.overflow = 'hidden';
      dialog.querySelector<HTMLButtonElement>('.workspace-search-back')?.focus();
      return () => {dialog.close();document.body.style.overflow = previous;};
    }
    dialog.show();
    // Only the opener of a mounted listbox exposes a listbox relationship.
    if (anchor.dataset.workspaceFind) {
      anchor.setAttribute('aria-expanded', 'true');
      anchor.setAttribute('aria-controls', 'workspace-search-results');
    }
    function place() {
      if (!anchor || !dialog) return;
      if (!anchor.isConnected || !anchor.checkVisibility() || anchor.closest('[inert],dialog:not([open])')) {close(true); return;}
      if (!allowed(anchor)) {close(); return;}
      if (inline) return;
      const rect=anchor.getBoundingClientRect(), viewport=window.visualViewport;
      const height=viewport?.height ?? innerHeight, width=viewport?.width ?? innerWidth;
      const x=viewport?.offsetLeft ?? 0,y=viewport?.offsetTop ?? 0;
      const top=y+Math.max(8,Math.min(rect.bottom-y+6,height-160)), panelWidth=Math.min(384,width-24);
      Object.assign(dialog.style,{width:`${panelWidth}px`,left:`${Math.max(x+12,Math.min(rect.left,x+width-panelWidth-12))}px`,top:`${top}px`,maxHeight:`${Math.min(510,Math.max(80,height+y-top-10))}px`});
    }
    const outside = (e: PointerEvent) => { if (e.target instanceof Node && !dialog.contains(e.target) && !anchor.contains(e.target)) close(); };
    place(); inputRef.current?.focus({preventScroll:true});
    const observer=new MutationObserver(place);observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['inert','open','aria-modal']});
    window.addEventListener('resize',place);window.addEventListener('scroll',place,true);window.visualViewport?.addEventListener('resize',place);window.visualViewport?.addEventListener('scroll',place);document.addEventListener('pointerdown',outside,true);
    return () => {
      if (anchor.dataset.workspaceFind) {
        anchor.setAttribute('aria-expanded', 'false');
        anchor.removeAttribute('aria-controls');
      }
      observer.disconnect();dialog.close();window.removeEventListener('resize',place);window.removeEventListener('scroll',place,true);window.visualViewport?.removeEventListener('resize',place);window.visualViewport?.removeEventListener('scroll',place);document.removeEventListener('pointerdown',outside,true);};
  }, [open, detail, inline, anchor]);
  useLayoutEffect(() => {
    if (selectedKey || !scrollActive.current) return;
    scrollActive.current = false;
    const option = dialogRef.current?.querySelector<HTMLElement>(`#workspace-search-option-${activeIndex}`), list = option?.closest('ul[role="listbox"]');
    if(option && list) {const row=option.getBoundingClientRect(),box=list.getBoundingClientRect();if(row.bottom>box.bottom)list.scrollTop+=row.bottom-box.bottom;else if(row.top<box.top)list.scrollTop-=box.top-row.top;}
  }, [open, active, activeIndex, page, selectedKey, query]);
  function moveTo(index: number) {
    if (index === activeIndex) return;
    scrollActive.current = true; setActive(index);
  }
  function activate(item: WorkspaceSearchResult) {
    if (!valid()) { close(); return; }
    // Resolve by identity in the current index, never a captured record object.
    const live = currentIndex.current.find(row => row.key === item.key);
    if (!live) return;
    if (live.kind === 'Action' || live.kind === 'Section') {
      const el=deskElement(live.target), principal=current.current.source;
      if (!el || !principal?.isCurrent() || liveSection.current!=='dashboard') {close(); return;}
      flushSync(() => {close();closeMenus();});
      if (!principal.isCurrent() || !el.isConnected || !allowed(el)) return;
      el.focus({preventScroll:true});
      if (live.kind==='Action') el.click();
      else {el.tabIndex=-1;el.focus({preventScroll:true});el.scrollIntoView({block:'center',behavior:'instant'});}
    } else if (live.kind === 'Page') { close(); current.current.go(live.section); }
    else {
      if (opener.current?.dataset.workspaceFind === 'inline') {
        flushSync(closeMenus); opener.current = headerAnchor() || null;
      }
      setSelectedKey(live.key);
    }
  }

  const snippet = (text: string) => {
    const token = query.trim().split(/\s+/u).find(word => text.toLocaleLowerCase().includes(word.toLocaleLowerCase()));
    const start = token ? Math.max(0, text.toLocaleLowerCase().indexOf(token.toLocaleLowerCase()) - 45) : 0;
    return (start ? '…' : '') + text.slice(start, start + 180) + (text.length > start + 180 ? '…' : '');
  };
  if (!open || !ready || authority.current !== source?.scopeKey) return null;
  const host = inline ? opener.current?.nextElementSibling : document.body;
  if (!host) return null;
  return createPortal(<dialog key={detail ? 'detail' : 'finder'} data-finder-mode={detail ? 'detail' : inline ? 'inline' : 'floating'} id="cova-workspace-search" ref={dialogRef} className="workspace-search-dialog" aria-labelledby="workspace-search-title" aria-describedby="workspace-search-scope"
    onCancel={event => {event.preventDefault();close(true);}}
    onPointerDown={event => {
      if (!detail || event.target !== event.currentTarget) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close();
    }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      if (!detail) { if ((event.shiftKey && document.activeElement === inputRef.current) || (!event.shiftKey && document.activeElement === [...event.currentTarget.querySelectorAll('input,button:not([disabled])')].pop())) close(true); return; }
      const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]),input,[tabindex="0"]')].filter(el => el.tabIndex >= 0 && el.checkVisibility());
      const first = controls[0], last = controls[controls.length-1];
      if (event.shiftKey && document.activeElement === first) {event.preventDefault();last?.focus();}
      else if (!event.shiftKey && document.activeElement === last) {event.preventDefault();first?.focus();}
    }}>
    <header className={detail ? "workspace-search-header" : "sr-only"}><div><h2 id="workspace-search-title">Search workspace</h2><p id="workspace-search-scope">Pages, trades & notes · All loaded accounts</p></div>{detail && <button type="button" onClick={() => close(true)} aria-label="Close search"><X aria-hidden="true" /></button>}</header>
    {selectedKey ? <section className="workspace-search-detail" aria-label="Search result details" tabIndex={0}>
      <button type="button" className="workspace-search-back" onClick={back}><ArrowLeft aria-hidden="true" />Back to results</button>
      {selected ? <><p className="workspace-search-meta">{selected.kind} · Read only</p><h3>{selected.title}</h3><p className="workspace-search-meta">{selected.context}</p>
        {selected.kind === 'Trade' && <dl>{tradeSearchFields(selected.trade).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
        {selected.kind === 'Journal note' && <><p className="workspace-search-note">{selected.journal.note || 'No note text.'}</p>{selected.journal.tradeId && <div className="workspace-search-attachment"><p>Attached trade</p>{(() => {
          const matches = index.filter(item => item.kind === 'Trade' && item.trade.id === selected.journal.tradeId && (selected.journal.account === 'all' || item.account === selected.journal.account));
          return matches.length === 1 ? <button type="button" onClick={() => activate(matches[0])}>{matches[0].title} · {matches[0].context}</button> : <p>Attached trade is no longer available or its identity is ambiguous.</p>;
        })()}</div>}</>}
      </> : <p role="status">This result is no longer available. Search again for current records.</p>}
    </section> : <>
      <div className="workspace-search-field"><Search aria-hidden="true" /><input ref={inputRef} type="text" role="combobox" aria-label="Search workspace" aria-autocomplete="list" aria-expanded="true" aria-controls="workspace-search-results" aria-activedescendant={results.length ? `workspace-search-option-${activeIndex}` : undefined} autoComplete="off" spellCheck={false} placeholder="Search trades or pages" value={query}
        onChange={event => {scrollActive.current=true;setQuery(event.target.value);setActive(0);}}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          // Home/End belong to the editable query, including native text selection.
          if (results.length && ['ArrowDown','ArrowUp','PageDown','PageUp'].includes(event.key)) {
            event.preventDefault();
            const last = results.length - 1;
            if (event.key === 'PageDown') moveTo(Math.min(last,activeIndex+8));
            else if (event.key === 'PageUp') moveTo(Math.max(0,activeIndex-8));
            else moveTo((activeIndex+(event.key==='ArrowDown'?1:-1)+results.length)%results.length);
          }
          if (event.key === 'Enter') {event.preventDefault();if(results[activeIndex])activate(results[activeIndex]);}
        }} />{query && <button type="button" aria-label="Clear search" onClick={() => {scrollActive.current=true;setQuery('');setActive(0);inputRef.current?.focus();}}><X aria-hidden="true" /></button>}</div>
      <p className="workspace-search-count" role="status">{query.trim() ? `${results.length} ${results.length===1?'result':'results'}` : 'Find a page, trade or journal note'}</p>
      <ul id="workspace-search-results" className="workspace-search-results" role="listbox" aria-label="Workspace results">
        {groups.map(({kind,start,items}) => <li role="presentation" key={start}>
          <span className="workspace-search-group-label" aria-hidden="true">{kind === 'Trade' && !query.trim() ? 'Latest trades' : resultGroup[kind]}</span>
          <ul role="group" aria-label={resultGroup[kind]}>{items.map((item,i) => <li role="option" id={`workspace-search-option-${start+i}`} key={item.key} aria-selected={activeIndex===start+i} data-active={activeIndex===start+i || undefined} onMouseMove={() => {scrollActive.current=false;setActive(start+i);}} onMouseDown={event => event.preventDefault()} onClick={() => activate(item)}>
            <span className="workspace-search-result-heading"><strong>{highlighted(!query.trim() && item.kind === 'Trade' ? `${item.trade.market} · ${item.trade.side}` : item.title,query)}</strong>
              <small data-sign={item.kind==='Trade' ? Math.sign(item.trade.pnl) : undefined}>{item.kind === 'Trade' ? rowMoneyText(item.trade,item.trade.pnl) : item.kind === 'Journal note' ? 'Note' : '→'}</small></span>
            <span className="workspace-search-meta">{highlighted(!query.trim() && item.kind==='Trade' ? `${item.trade.date} · ${item.trade.setup || 'No setup'} · ${source?.names[item.account] || item.account}` : item.context,query)}</span>{query.trim() && (item.kind === 'Trade' || item.kind === 'Journal note') && item.text && <span className="workspace-search-snippet">{highlighted(snippet(item.text),query)}</span>}
          </li>)}</ul>
        </li>)}
      </ul>
      {!results.length && <p className="workspace-search-empty">No matches in your loaded workspace. Try a market, setup, date or words from a note.</p>}
      {results.length > PAGE_SIZE && <nav className="workspace-search-pagination" aria-label="Search result pages"><button type="button" disabled={page===0} onClick={() => moveTo((page-1)*PAGE_SIZE)}>Previous</button><span>{page*PAGE_SIZE+1}–{Math.min((page+1)*PAGE_SIZE,results.length)} of {results.length}</span><button type="button" disabled={(page+1)*PAGE_SIZE>=results.length} onClick={() => moveTo((page+1)*PAGE_SIZE)}>Next</button></nav>}
      <p className="workspace-search-help"><span><kbd>↑</kbd> <kbd>↓</kbd> select</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></p>
    </>}
  </dialog>,host);
});