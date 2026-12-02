import { useId, useRef, useState, type CSSProperties } from 'react';
import type { analyze } from '../lib/risk';
import { COVA_SCORE_NAME, covaScoreReading, covaScoreTopics } from '../lib/covaScorePresentation';
import '../styles/fractureScore.css';

type Analysis = ReturnType<typeof analyze>;
const order = [4, 3, 2, 1, 0, 5];
const polar = (a: number, r: number) => [100 + r * Math.cos(a * Math.PI / 180), 100 + r * Math.sin(a * Math.PI / 180)].join(',');
const sliceLift = 2.25; // SVG units; only the painted face moves, never its hit region.
const sectors = Array.from({ length: 6 }, (_, i) => {
  const start = -90 + i * 60, middle = (start + 30) * Math.PI / 180;
  return { d: `M100,100 L${polar(start, 89)} A89,89 0 0 1 ${polar(start + 60, 89)} Z`, style: { '--dx': `${sliceLift * Math.cos(middle)}px`, '--dy': `${sliceLift * Math.sin(middle)}px` } as CSSProperties };
});

export function FractureScore({ analysis }: { analysis: Analysis }) {
  const topics = covaScoreTopics(analysis), reading = covaScoreReading(analysis.score);
  const pattern = useId(), buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const [chosen, setChosen] = useState(order[0]), [hover, setHover] = useState<number | null>(null);
  const active = hover ?? chosen;
  function select(i: number) { setHover(null); setChosen(i); }
  const statuses = Array.from(new Map(topics.map(t => [t.status, t])).values());
  return <div className="fx-content" data-factor={topics[active].name} onPointerLeave={() => setHover(null)}>
    <header className="fx-head"><div><h2 id="astra-discipline-title">{COVA_SCORE_NAME}</h2><small>{analysis.score === null ? 'Unavailable' : 'out of 100'}</small></div><span>{analysis.performanceScore.basis === 'Sample P&L' ? 'Sample history' : 'All account history'}</span></header>
    <div className="fx-body"><div className="fx-chart"><svg viewBox="0 0 200 200" role="img" aria-label={reading.label}>
      <defs><pattern id={pattern} width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#44484b"/><path d="M-1,1L1,-1M0,5L5,0M4,6L6,4" stroke="#777b7e" strokeWidth="1"/></pattern></defs>
      {sectors.map(({ d, style }, i) => <path key={i} d={d} style={style} data-tone={topics[i].tone} fill={topics[i].tone === 'ungraded' ? `url(#${pattern})` : 'var(--tone)'} className={`fx-face${i === active ? ' fx-active' : ''}`} />)}
      <path d="M78 94 L84 87 H116 L122 94 V106 L116 113 H84 L78 106 Z" fill="#171717"/><text x="100" y="101" dominantBaseline="middle" textAnchor="middle">{reading.value}</text>
      {sectors.map(({ d }, i) => <path key={i} className="fx-hit" d={d} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(i); }} onClick={() => select(i)} />)}
    </svg></div><div className="fx-work">
      <div className="fx-evidence" aria-live="polite" aria-atomic="true">{topics.map((topic, i) => <div key={topic.name} aria-hidden={i !== active}>
        <span className="fx-status"><i className="fx-dot" data-tone={topic.tone}/>{topic.status}</span><h3>{topic.name}</h3><p>{topic.detail}</p>
      </div>)}</div>
      <div className="fx-options" role="group" aria-label="Explore trading factors">{order.map((i, index) => <button key={i} type="button" ref={el => { buttons.current[index] = el; }} aria-label={`${topics[i].name}: ${topics[i].status}`} aria-pressed={i === active} onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(i); }} onFocus={() => select(i)} onClick={() => select(i)} onKeyDown={e => {
        const dir = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : 0;
        if (dir) { e.preventDefault(); buttons.current[(index + dir + order.length) % order.length]?.focus(); }
      }}><i className="fx-dot" data-tone={topics[i].tone}/>{topics[i].name}</button>)}</div>
    </div></div>
    <div className="fx-key" aria-label="Evidence legend">{statuses.map(t => <span key={t.status}><i className="fx-dot" data-tone={t.tone}/>{t.status}</span>)}</div>
  </div>;
}
