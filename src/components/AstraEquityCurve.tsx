import { useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type PointerEvent, type MouseEvent, type KeyboardEvent, type CSSProperties } from "react";
import { buildEquityGeometry, signedMoney } from "../lib/dashboardPresentation";

import { ChevronRight, TriangleAlert } from 'lucide-react';
import type { Trade } from '../lib/risk';
import { signedCents, type DeskObservation } from './deskTradeMoney';
import { deskCurveSeries } from './deskCurveSeries';

type Point = Pick<DeskObservation,'label'|'value'> & Partial<DeskObservation>;
function money(value: number) { return signedMoney(value, false, false); }
function tickMoney(value: number) { return Math.abs(value) >= 1000 ? `${value < 0 ? "−" : ""}$${(Math.abs(value) / 1000).toFixed(1)}k` : money(value); }
function dateLabel(value: string) {
  if (value === "Start") return "Start";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-US", { month: "short", day: "2-digit", timeZone: "UTC" });
}

type Props = {compact?: boolean; points: Point[]; basis?: 'trades' | 'daily-net'; accountPnlCents?: number | null;
  sizeLimit?: number; onOpenRow?: (row: Trade) => void;
  desk?: boolean; rows?: readonly Trade[]; verifiedRows?: boolean; matchedRows?: boolean; grouped?: boolean};
export function AstraEquityCurve(props: Props) {
  if (props.desk && props.basis==='daily-net' && !props.points.length) {
    return <p className="desk-curve-empty" role="status">No trading cash movements in this period.</p>;
  }
  if (props.desk && ((!props.verifiedRows && props.basis !== 'daily-net') || !props.points.length ||
      props.points.some(p => !Number.isSafeInteger(p.deltaCents) || !Number.isSafeInteger(p.cumulativeCents)))) {
    return <p className="desk-curve-empty" role="status">Curve unavailable: missing verified monetary observations.</p>;
  }
  return <EquityChart {...props}/>;
}
function EquityChart({ points, basis = "trades", accountPnlCents = null, compact = false, desk = false, rows, verifiedRows, matchedRows, grouped, sizeLimit, onOpenRow }: Props) {
  const dailyNet = basis === "daily-net";
  const endpoint = points[points.length - 1];
  const result = Number.isSafeInteger(accountPnlCents) ? endpoint?.cumulativeCents ?? Math.round((endpoint?.value ?? 0) * 100) : null;
  const tone = result === null || result === 0 ? "neutral" : result < 0 ? "loss" : "profit";

  const svgRef = useRef<SVGSVGElement>(null);
  const rowRef = useRef<HTMLButtonElement>(null);
  const tooltipRef = useRef<HTMLOutputElement>(null);
  const [width, setWidth] = useState(680);
  // Keep the approved plot's type and padding proportions at its *card* width;
  // geometry stays continuous on resize, with no viewport/snapshot lookup.
  const chart = useMemo(() => buildEquityGeometry(points, desk ? width / (width < 420 ? .9 : .875) : width, compact, desk && compact ? Math.min(312,Math.max(203,Math.round(width*.245+42))) : undefined), [points, width, compact, desk]);
  useEffect(() => {
    if (!svgRef.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => {
      const next = entries[0]?.contentRect.width;
      if (next && next >= 240) setWidth(next);
    });
    observer.observe(svgRef.current);
    return () => observer.disconnect();
  }, []);
  const gradient = `astra-equity-${useId().replace(/:/g, "")}`;
  const [selected, setSelected] = useState<number | null>(null);
  const [pinned, setPinned] = useState(false);
  const pointerType = useRef("");
  const gesture = useRef<{ id: number; x: number; y: number; axis: 'pending' | 'x' | 'y' } | null>(null);
  const ignoreTouchClick = useRef(false);
  const [touchSelection, setTouchSelection] = useState(false);
  useEffect(() => { gesture.current = null; setSelected(null); setPinned(false); }, [points, basis]);
  useEffect(() => {
    function dismissOutside(event: globalThis.PointerEvent) {
      if (event.target instanceof Node && !svgRef.current?.contains(event.target) && !rowRef.current?.contains(event.target)) {
        setSelected(null); setPinned(false);
      }
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    return () => document.removeEventListener("pointerdown", dismissOutside, true);
  }, []);
  const active = selected === null ? null : chart.points[selected];
  const companions = useMemo(()=>desk && !dailyNet && verifiedRows ? deskCurveSeries(chart,points) : [],[desk,dailyNet,verifiedRows,chart,points]);
  const tooltipTop = active ? Math.max(5, Math.min(25, active.y / chart.height * 100 - 20)) : 5;
  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    const parent = tooltip?.offsetParent;
    if (!active || !tooltip || !(parent instanceof HTMLElement)) return;
    const rect = parent.getBoundingClientRect();
    if(desk){
      if(window.matchMedia('(max-width:600px)').matches){tooltip.style.removeProperty('left');tooltip.style.removeProperty('top');return;}
      const dot=svgRef.current?.querySelector(`[data-observation-index="${selected}"]`)?.getBoundingClientRect();
      if(!dot)return;
      const x=dot.left+dot.width/2-rect.left,y=dot.top+dot.height/2-rect.top;
      const w=tooltip.offsetWidth,h=tooltip.offsetHeight;
      tooltip.style.left=`${Math.max(2,Math.min(rect.width-w-2,x+w+14<=rect.width?x+12:x-w-12))}px`;
      tooltip.style.top=`${Math.max(2,Math.min(rect.height-h-2,y-h/2))}px`;return;
    }
    const viewport = window.visualViewport;
    const top = (viewport?.offsetTop ?? 0) + 8;
    const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - 8;
    const preferred = rect.top + rect.height * tooltipTop / 100;
    // Keep the existing chart placement unless a partially visible plot clips the card.
    tooltip.style.top = `${Math.max(top, Math.min(preferred, bottom - tooltip.offsetHeight)) - rect.top}px`;
  }, [active, tooltipTop, touchSelection, desk, selected, pinned]);
  const last = chart.points[chart.points.length - 1];
  const endpointLabel = desk ? signedCents(endpoint.cumulativeCents!) : signedMoney(last.value);
  const endpointText = useRef<SVGTextElement>(null);
  const [endpointBox, setEndpointBox] = useState<{ width: number; height: number; y: number } | null>(null);
  useLayoutEffect(() => {
    if (!compact) return;
    let cancelled = false;
    const measure = () => {
      if (cancelled || !endpointText.current?.isConnected) return;
      const { width, height, y } = endpointText.current.getBBox();
      if (width > 0 && height > 0) setEndpointBox({ width, height, y });
    };
    measure();
    void document.fonts.ready.then(measure);
    return () => { cancelled = true; };
  }, [compact, endpointLabel, width]);
  const endpointY = Math.max(chart.top + 5 - (endpointBox?.y ?? -15), Math.min(last.y - 22, chart.height - chart.bottom - 5 - ((endpointBox?.y ?? -15) + (endpointBox?.height ?? 18))));
  // Color and axis share the selected range's displayed $0 P&L baseline.
  // Account evidence gates availability only; older profits cannot recolor this range.
  const historicalCents = (value: number) => result === null ? null : Math.round(value * 100);
  const pointAccent = (value: number) => {
    const cents = historicalCents(value);
    return cents === null || cents === 0 ? "#4f7dff" : cents < 0 ? "#e57c89" : "#52c79a";
  };
  const hasLoss = chart.points.some(point => (historicalCents(point.value) ?? 0) < 0);
  const hasProfit = chart.points.some(point => (historicalCents(point.value) ?? 0) > 0);
  const historyTone = hasLoss && hasProfit ? "split" : hasLoss ? "loss" : hasProfit ? "profit" : "neutral";
  const boundary = Math.max(0, Math.min(1, chart.max / (chart.max - chart.min)));
  const historicalAccent = historyTone === "loss" ? "#e57c89" : historyTone === "profit" ? "#52c79a" : "#4f7dff";
  const linePaint = historyTone === "split" ? `url(#${gradient}-line)` : historicalAccent;
  const observation = selected === null ? undefined : points[selected];
  const selectedDelta = !desk && active ? (Math.round(active.value * 100) - Math.round((chart.points[(selected ?? 0) - 1]?.value ?? 0) * 100)) / 100 : 0;
  // Both arrays come from the same ordered analysis (or the journal's ordered
  // rows). Never infer identity by searching the ledger for a matching amount.
  const row = selected && !dailyNet && rows?.length===points.length-1 ? rows[selected-1] : undefined;
  const trade = row && row.id && row.id === observation?.rowId && row.date === observation.label ? row : undefined;
  const observationName = matchedRows ? 'Row' : grouped ? 'Close' : 'Trade';
  // Keep the selected row tied to exactly the same identity and order as the
  // curve. Daily broker totals cannot be attributed to one trade.
  const featured = useMemo(() => {
    if (!desk || dailyNet || !onOpenRow || !verifiedRows || !rows?.length || rows.length + 1 !== points.length) return 0;
    if (sizeLimit !== undefined) {
      for (let i = rows.length - 1; i >= 0; i--) {
        if (rows[i].contracts > sizeLimit) return i + 1;
      }
    }
    return rows.length;
  }, [desk, dailyNet, onOpenRow, verifiedRows, rows, points.length, sizeLimit]);
  const pick = pinned && trade ? selected! : featured;
  const pickRow = pick && featured ? rows?.[pick-1] : undefined;
  const pickPoint = points[pick];
  const linked = pickRow && pickRow.id && pickRow.id === pickPoint?.rowId && pickRow.date === pickPoint.label ? pickRow : null;
  const overSize = linked && sizeLimit !== undefined && linked.contracts > sizeLimit;
  const marker = linked && !active ? chart.points[pick] : null;
  const baseline = active?.label==='Start';
  const showObservationLabels = dailyNet && chart.points.length > 1 && (chart.width - chart.left - chart.right) / (chart.points.length - 1) >= 85;
  const fallbackIndices = showObservationLabels ? chart.points.map((_, index) => index) : [...new Set(chart.points.length <= 2 ? [0, chart.points.length - 1] : [dailyNet ? 0 : 1, Math.floor((chart.points.length - 1) / 2), chart.points.length - 1])];
  const dateIndices=(()=>{
    if(dailyNet||!desk||chart.points.length<3) return fallbackIndices;
    const dates=chart.points.map((point,i)=>i>0&&point.label!==chart.points[i-1].label?i:-1).filter(i=>i>=0);
    if(dates.length<2) return dates.length?dates:fallbackIndices;
    const last=dates[dates.length-1];
    const out=[dates[0]];let edge=chart.left+95;
    for(const i of dates.slice(1,-1)){
      const x=chart.points[i].x;
      if(x>=edge&&x<chart.width-chart.right-105){out.push(i);edge=x+85}
    }
    return [...out,last];
  })();

  function pointIndex(event: PointerEvent<SVGSVGElement> | MouseEvent<SVGSVGElement>) {
    const svg = event.currentTarget;
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    const matrix = svg.getScreenCTM();
    const x = matrix ? point.matrixTransform(matrix.inverse()).x : chart.left;
    return Math.max(0, Math.min(chart.points.length - 1, Math.round((x - chart.left) / (chart.width - chart.left - chart.right) * (chart.points.length - 1))));
  }
  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End", "Escape", "Enter", " "].includes(event.key)) return;
    event.preventDefault();
    setTouchSelection(false);
    if (event.key === "Escape") { setSelected(null); setPinned(false); return; }
    if (event.key === "Enter" || event.key === " ") { setSelected(desk && pinned ? null : selected ?? chart.points.length - 1); setPinned(!pinned); return; }
    setPinned(true);
    setSelected(event.key === "Home" ? 0 : event.key === "End" ? chart.points.length - 1 : Math.max(0, Math.min(chart.points.length - 1, (selected ?? 0) + (event.key === "ArrowRight" ? 1 : -1))));
  }
  return <><div className="astra-chart-main" data-curve-basis={basis} data-equity-tone={tone} data-equity-history={historyTone} style={{ "--astra-equity-accent": linePaint } as CSSProperties} data-chart-selected={selected ?? ""} data-chart-pinned={pinned} data-show-closes={!!linked && points.length<=32 || undefined}>
    <svg ref={svgRef} className="astra-chart-svg" style={{ touchAction: "pan-y" }} viewBox={`0 0 ${chart.width} ${chart.height}`} role="img" tabIndex={0}
      aria-label={`${dailyNet ? "Daily cumulative net P&L" : "Cumulative reported P&L equity curve"}, ending ${desk ? endpointLabel.replace(/^\+/,'') : money(last.value)}. Curve interpolated between recorded results. ${result === null ? "Account color unavailable." : "Red below the displayed zero P&L baseline for the selected range; green above. Dots mark recorded results."} Arrow keys explore ${dailyNet ? "days" : matchedRows ? "matched rows" : grouped ? "individual closes" : "trades"}, Enter pins a point, Escape clears.`}
      onPointerDown={event => {
        if (!event.isPrimary) return;
        pointerType.current = event.pointerType;
        ignoreTouchClick.current = false;
        gesture.current = event.pointerType === 'touch' ? { id: event.pointerId, x: event.clientX, y: event.clientY, axis: 'pending' } : null;
      }}
      onPointerUp={event => {
        const drag = gesture.current;
        if (drag?.id !== event.pointerId) return;
        if (drag.axis === 'x') { setSelected(pointIndex(event)); setPinned(true); }
        // Some browsers deliver a compatibility click after a drag. Only taps toggle.
        ignoreTouchClick.current = drag.axis !== 'pending';
        gesture.current = null;
      }}
      onPointerCancel={event => {
        if (!event.isPrimary) return;
        gesture.current = null; ignoreTouchClick.current = true; setSelected(null); setPinned(false);
      }}
      onKeyDown={onKeyDown}
      onPointerMove={event => {
        if (event.pointerType !== 'touch') {
          if (!pinned) { setTouchSelection(false); setSelected(pointIndex(event)); }
          return;
        }
        const drag = gesture.current;
        if (!drag || drag.id !== event.pointerId) return;
        if (drag.axis === 'pending') {
          const dx = Math.abs(event.clientX - drag.x), dy = Math.abs(event.clientY - drag.y);
          if (Math.max(dx, dy) < 8) return; // Allow normal tap jitter.
          drag.axis = dx > dy ? 'x' : 'y';
          if (drag.axis === 'x') event.currentTarget.setPointerCapture(event.pointerId);
        }
        if (drag.axis === 'x') { setTouchSelection(true); setSelected(pointIndex(event)); setPinned(false); }
      }}
      onPointerLeave={event => { if (event.pointerType !== "touch" && !pinned) setSelected(null); }}
      onClick={event => {
        const index = pointIndex(event);
        const touch = pointerType.current === "touch";
        if (touch && ignoreTouchClick.current) return;
        setTouchSelection(touch);
        // Touch has no hover to leave: a second tap must clear both states.
        if ((touch || desk && pinned) && selected === index) { setSelected(null); setPinned(false); return; }
        setSelected(index); setPinned(selected === index ? !pinned : true);
      }}>
      <defs>
        <linearGradient id={`${gradient}-line`} data-equity-line-gradient="true" gradientUnits="userSpaceOnUse" x1="0" y1={chart.top} x2="0" y2={chart.height - chart.bottom}>
          <stop offset={boundary} stopColor="#52c79a" /><stop offset={boundary} stopColor="#e57c89" />
        </linearGradient>
        <linearGradient id={gradient} gradientUnits="userSpaceOnUse" x1="0" y1={chart.top} x2="0" y2={chart.height - chart.bottom}>
          {historyTone === "split" ? <><stop offset="0" stopColor="#52c79a" stopOpacity=".21" /><stop offset={boundary} stopColor="#52c79a" stopOpacity=".025" /><stop offset={boundary} stopColor="#e57c89" stopOpacity=".025" /><stop offset="1" stopColor="#e57c89" stopOpacity=".21" /></> : <><stop offset="0" stopColor={historicalAccent} stopOpacity={historyTone === "loss" ? ".025" : ".21"} /><stop offset="1" stopColor={historicalAccent} stopOpacity={historyTone === "loss" ? ".21" : "0"} /></>}
        </linearGradient>
      </defs>
      {chart.ticks.map((tick, index) => <g key={index}><line x1={chart.left} x2={chart.width - chart.right} y1={tick.y} y2={tick.y} className="astra-chart-grid" /><text x={compact ? chart.left - 12 : chart.width - chart.right + 12} textAnchor={compact ? 'end' : undefined} y={tick.y + (compact ? 5 : 3)}>{desk ? tickMoney(tick.value).replace(/\.00$/, '') : tickMoney(tick.value)}</text></g>)}
      {compact ? <line className="astra-chart-axis" x1={chart.left} x2={chart.left} y1={chart.top} y2={chart.height - chart.bottom} /> : [0, .25, .5, .75, 1].map(fraction => <line key={fraction} x1={chart.left + fraction * (chart.width - chart.left - chart.right)} x2={chart.left + fraction * (chart.width - chart.left - chart.right)} y1={chart.top} y2={chart.height - chart.bottom} className="astra-chart-vertical" />)}
      {chart.min < 0 && <line x1={chart.left} x2={chart.width - chart.right} y1={chart.zeroY} y2={chart.zeroY} className="astra-chart-zero" />}
      {companions.map(s=><g className={`desk-series desk-series-${s.key}`} aria-hidden="true" pointerEvents="none" key={s.key}>
        <defs><linearGradient id={`${gradient}-${s.key}`} x1="0" y1="0" x2="0" y2="1"><stop stopColor="currentColor" stopOpacity=".09"/><stop offset="1" stopColor="currentColor" stopOpacity=".005"/></linearGradient></defs>
        <path d={s.area} fill={`url(#${gradient}-${s.key})`}/><path d={s.line} fill="none" stroke="currentColor" strokeWidth="1.75" vectorEffect="non-scaling-stroke"/>
      </g>)}
      <path d={chart.area} fill={`url(#${gradient})`} />
      <path className="dashboard-equity-path astra-curve" d={chart.line} fill="none" stroke={linePaint} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {chart.points.map((point, index) => <circle className="astra-observation" data-observation-index={index} key={index} cx={point.x} cy={point.y} r="2.5" fill={pointAccent(point.value)} stroke="#0c1118" strokeWidth="1" />)}
      <circle cx={last.x} cy={last.y} r="4" fill={pointAccent(last.value)} stroke={pointAccent(last.value)} strokeOpacity=".25" strokeWidth="5" />
      {compact && <g transform={`translate(${last.x} ${endpointY})`} pointerEvents="none">
        {endpointBox && <rect className="astra-chart-endpoint-badge" x={-endpointBox.width - 16} y={endpointBox.y - 5} width={endpointBox.width + 16} height={endpointBox.height + 10} rx="7" fill="#0f1011" stroke={pointAccent(last.value)} strokeOpacity=".65" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
        <text ref={endpointText} className="astra-chart-endpoint" x={-8} y={0} textAnchor="end" style={{ fill: pointAccent(last.value) }}>{endpointLabel}</text>
      </g>}
      {dateIndices.map((index, position) => <text key={index} x={position === 0 ? chart.left : position === dateIndices.length - 1 ? chart.width - chart.right : chart.points[index].x} y={chart.height - 3} textAnchor={position === 0 ? "start" : position === dateIndices.length - 1 ? "end" : "middle"}>{dateLabel(chart.points[index].label)}</text>)}

      {marker && <g aria-hidden="true" pointerEvents="none" stroke={overSize ? "#f4b968" : pointAccent(marker.value)}>
        <line x1={marker.x} x2={marker.x} y1={marker.y} y2={chart.height - chart.bottom} strokeDasharray="3 4" opacity=".72"/>
        <circle cx={marker.x} cy={marker.y} r="7" strokeWidth="2" fill="#141518"/>
        <circle cx={marker.x} cy={marker.y} r="3" fill={overSize ? "#f4b968" : pointAccent(marker.value)}/>
      </g>}
      {active && <g aria-hidden="true" pointerEvents="none"><line x1={active.x} x2={active.x} y1={chart.top} y2={chart.height - chart.bottom} className="astra-crosshair" /><circle cx={active.x} cy={active.y} r="4" fill="#e8eeff" /></g>}
    </svg>
    {active && desk && observation && <output ref={tooltipRef} className="astra-chart-tooltip desk-tip" aria-live="polite" data-trade-id={trade?.id}>
      <span className="desk-tip-head"><b>{baseline?'Range start':dailyNet?`${dateLabel(active.label)} · UTC`:trade?.market||`${observationName} ${selected}`}</b>
        {trade && <span className={`desk-tip-side ${trade.side.toLowerCase()}`}>{trade.side}</span>}{pinned&&<small>Pinned</small>}</span>
      <span className="desk-tip-meta">{baseline?'Before the first close':dailyNet?'Daily net · fees included':`${observationName} ${selected} · ${dateLabel(active.label)}`}</span>
      {!baseline&&<><span className="desk-tip-label">{dailyNet?'Day net':`${observationName} P&L`}</span><strong className="desk-tip-amount" data-sign={observation.deltaCents!<0?'loss':observation.deltaCents!>0?'gain':'flat'}>{signedCents(observation.deltaCents!)}</strong></>}
      <span className="desk-tip-total"><span>{dailyNet?'Cumulative net':'Cumulative P&L'}</span><b>{signedCents(observation.cumulativeCents!)}</b></span>
      <small className="sr-only">{touchSelection?'Tap again to dismiss':pinned?'Escape to clear':'Click to pin'}</small>
    </output>}
    {active && !desk && <output ref={tooltipRef} className="astra-chart-tooltip" aria-live="polite" style={{ left: `clamp(95px, ${active.x / chart.width * 100}%, calc(100% - 95px))`, top: `${tooltipTop}%` }}>
      <span>{active.label === "Start" ? "Range start · $0 P&L" : dailyNet ? `${dateLabel(active.label)} · UTC` : `Trade ${selected} · ${active.label}`}</span>
      <strong>{active.label === "Start" ? money(0) : signedMoney(selectedDelta)}</strong>
      {active.label !== "Start" && <small>{dailyNet ? "Day net" : "Trade P&L"}</small>}
      <small>{dailyNet ? "Cumulative net" : "Cumulative P&L"} {signedMoney(active.value)}</small>
      <small>{touchSelection ? "Tap again to dismiss" : pinned ? "Pinned · Escape to clear" : "Click to pin"}</small>
    </output>}
  </div>{desk && <div className="desk-legend" aria-label="Chart series"><span data-key="net" data-tone={historyTone}>{dailyNet?'Daily net P&L':'Running P&L'}</span>
    {companions.map(s=><span key={s.key} data-key={s.key}>{s.key==='won'?'Total won':'Total lost'}</span>)}
  </div>}
  {linked && onOpenRow && <button ref={rowRef} type="button" className="curve-trade" data-over={overSize || undefined}
    onClick={() => { onOpenRow(linked); setPinned(false); setSelected(null); }}>
    <span className="curve-number"><span className="sr-only">Open {observationName} </span>{String(pick).padStart(2,"0")}</span>
    <span className="curve-id"><strong>{dateLabel(linked.date)}</strong> <span>{linked.market} · {linked.side}</span></span>
    <span className="curve-size">{overSize && <TriangleAlert aria-hidden="true" size={15}/>}
      {linked.contracts} contract{linked.contracts===1?"":"s"}{overSize && <span className="sr-only">, over the limit of {sizeLimit}</span>}
    </span>
    <strong className="curve-delta" data-sign={Math.sign(pickPoint.deltaCents!)}>{signedCents(pickPoint.deltaCents!)}</strong>
    <ChevronRight size={16} aria-hidden="true"/>
  </button>}</>;
}
