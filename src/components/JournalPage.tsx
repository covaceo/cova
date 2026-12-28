import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CornerDownRight,
  PencilLine,
  ArrowUpRight,
  Eye,
  MousePointer2,
  RotateCcw,
  NotebookPen,
  History,
  ImagePlus,
  Link2,
  Search,
  Expand,
} from 'lucide-react';
import { groupJournalEntries, type Trade } from '../lib/risk';
import { tradeAccountKey } from '../lib/tradovateHistory';
import type { JournalActions } from './MiniJournal';
import { ledgerDisplay } from '../lib/recentTradesLedger';
import { ScreenshotZoom, TradeJournalReview } from './TradeJournalReview';
import type { TradeReviewAccess, TradeReview } from '../lib/tradeReviewStore';
import { WorkspaceMenuButton } from './WorkspaceShell';
import { SessionEntry } from './SessionEntry';
import { validJournalDate } from '../lib/manualTrades';
import { readJournalEditorDate, rememberJournalEditorDate } from '../lib/journalNavigation';
import { journalSummary, moneyText } from '../lib/journalAccuracy';
import { SessionWave } from './SessionWave';
import './journalPage.css';
import '../styles/sessionJournal.css';
const formatDate = (s: string, long = false) =>
  new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', {
    month: long ? 'long' : 'short',
    day: 'numeric',
    ...(long ? { weekday: 'long' as const } : { year: 'numeric' as const }),
    timeZone: 'UTC',
  });
const price = (trade: Trade, field: 'entry' | 'exit') => {
  const n = trade[field];
  return !Number.isFinite(n) || (!trade.manual && n === 0)
    ? '—'
    : n.toLocaleString('en-US', { maximumFractionDigits: 12 });
};
const prompts = [
  ['saw', 'What I saw'],
  ['did', 'What I did'],
  ['change', 'What I’d change'],
] as const;
const stamp = (d: Date) => d.toISOString().slice(0, 10);
const midnight = (d: string) => new Date(`${d}T12:00:00Z`);
function offsetDay(value: string, n: number) {
  const d = midnight(value);
  d.setUTCDate(d.getUTCDate() + n);
  return stamp(d);
}
const monthLabel = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});
const sign = (trade: Trade) =>
  !Number.isFinite(trade.pnl) || trade.pnl === 0 ? 'flat' : trade.pnl > 0 ? 'up' : 'down';
function SessionCalendar({
  day,
  today,
  choose,
  records,
}: {
  day: string;
  today: string;
  choose: (value: string) => boolean;
  records: ReadonlyMap<string, ReadonlyArray<{ t: Trade }>>;
}) {
  const [view, setView] = useState(day);
  const [full, setFull] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setView(day);
  }, [day]);
  const first = view.slice(0, 8) + '01';
  const month = midnight(first);
  const start = offsetDay(first, -((month.getUTCDay() + 6) % 7));
  const next = new Date(month);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const prev = new Date(month);
  prev.setUTCMonth(prev.getUTCMonth() - 1);
  const weeks = Math.ceil((next.getTime() - midnight(start).getTime()) / (7 * 86400000));
  const step = (delta: number) => {
    const dest = offsetDay(view, delta);
    if (!validJournalDate(dest)) return;
    setView(dest);
    requestAnimationFrame(() =>
      grid.current
        ?.querySelector<HTMLButtonElement>(`button[data-day="${dest}"]`)
        ?.focus({ preventScroll: true }),
    );
  };
  function go(date: string) {
    if (choose(date)) {
      setView(date);
      setFull(false);
    }
  }
  return (
    <section className="jw-month" data-expanded={full} aria-label="Session calendar">
      <div className="jw-month-head">
        <h3 aria-live="polite">{monthLabel.format(month)}</h3>
        <button
          type="button"
          className="jw-week-toggle"
          aria-label={full ? 'Show one week' : 'Show full month'}
          aria-expanded={full}
          onClick={() => setFull((x) => !x)}
        >
          <ChevronDown size={16} />
        </button>
        <div className="jw-calendar-arrows">
          <button
            type="button"
            aria-label="Previous month"
            disabled={!validJournalDate(stamp(prev))}
            onClick={() => {
              setView(stamp(prev));
              setFull(true);
            }}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            aria-label="Next month"
            disabled={!validJournalDate(stamp(next))}
            onClick={() => {
              setView(stamp(next));
              setFull(true);
            }}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div aria-hidden="true" className="jw-weekdays">
        {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div
        ref={grid}
        className="jw-calendar-grid"
        onKeyDown={(e) => {
          const n = (
            { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>
          )[e.key];
          if (!n || !(e.target instanceof HTMLButtonElement)) return;
          e.preventDefault();
          step(n);
        }}
      >
        {Array.from({ length: weeks }, (_, w) => {
          const week = Array.from({ length: 7 }, (_, i) => offsetDay(start, w * 7 + i));
          return (
            <div key={week[0]} className="jw-calendar-week" data-current={week.includes(view)}>
              {week.map((d) => {
                const fills = records.get(d) ?? [],
                  count = fills.length;
                const outcomes = fills
                  .slice(0, 4)
                  .map(
                    ({ t }) =>
                      ({ up: 'Win', down: 'Loss', flat: Number.isFinite(t.pnl) ? 'Flat' : 'Unknown' })[
                        sign(t)
                      ],
                  );
                const title = [
                  dayLabel.format(midnight(d)),
                  count === 0 ? 'No trades' : count === 1 ? '1 trade' : `${count} trades`,
                  ...outcomes,
                  count > 4 ? `and ${count - 4} more` : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <button
                    type="button"
                    key={d}
                    data-day={d}
                    data-adjacent={d.slice(0, 7) !== first.slice(0, 7)}
                    data-today={d === today}
                    aria-current={d === day ? 'date' : undefined}
                    tabIndex={view === d ? 0 : -1}
                    disabled={!validJournalDate(d)}
                    title={title}
                    aria-label={title}
                    onFocus={() => {
                      if (d.slice(0, 7) === first.slice(0, 7)) setView(d);
                    }}
                    onClick={() => go(d)}
                  >
                    <span>{Number(d.slice(-2))}</span>
                    <span aria-hidden="true" className="jw-pips">
                      {fills.slice(0, 4).map(({ t }) => (
                        <i key={t.id} data-outcome={sign(t)} />
                      ))}
                      {count > 4 && <b>+</b>}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="jw-calendar-foot">
        <span>
          <i data-outcome="up" />
          Win
        </span>
        <span>
          <i data-outcome="down" />
          Loss
        </span>
        <button type="button" onClick={() => go(today)} aria-label="Go to today">
          Today
          <CornerDownRight size={13} />
        </button>
      </div>
    </section>
  );
}
function TradeFacts({ trade }: { trade: Trade }) {
  return (
    <dl className="jw-figures">
      <div>
        <dt>Entry</dt>
        <dd>{ledgerDisplay(trade, 'entry')}</dd>
      </div>
      <div>
        <dt>Exit</dt>
        <dd>{ledgerDisplay(trade, 'exit')}</dd>
      </div>
      <div>
        <dt>Reported P&L</dt>
        <dd data-outcome={sign(trade)}>{ledgerDisplay(trade, 'pnl')}</dd>
      </div>
    </dl>
  );
}
function Chart({
  access,
  title,
  open,
}: {
  access: TradeReviewAccess;
  title: string;
  open: (button: HTMLButtonElement) => void;
}) {
  const [review, setReview] = useState<TradeReview | null>(null),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [frame, setFrame] = useState(0),
    [zoom, setZoom] = useState(false);
  const ref = useRef(access);
  ref.current = access;
  useEffect(() => {
    const bound = ref.current;
    let alive = true;
    setReview(null);
    setError(false);
    bound.read().then(
      (v) => {
        if (alive && bound.current()) setReview(v.review);
      },
      () => {
        if (alive && bound.current()) setError(true);
      },
    );
    return () => {
      alive = false;
    };
  }, [access.key, access.mode, retry]);
  if (!access.current()) return <small>Review unavailable.</small>;
  if (error)
    return (
      <button type="button" data-tj-action="go" onClick={() => setRetry((v) => v + 1)}>
        Retry review
      </button>
    );
  if (!review) return <small role="status">Loading review…</small>;
  const index = frame < review.images.length ? frame : 0;
  const src = review.images[index]?.data;
  const notes = prompts.filter(([key]) => review[key].trim());
  return (
    <div className="jw-proof" data-image={!!src}>
      {src ? (
        <div className="jw-gallery">
          <button
            className="jw-chart"
            type="button"
            onClick={() => setZoom(true)}
            aria-label={`Open chart for ${title}`}
          >
            <img src={src} decoding="async" alt={`Saved chart for ${title}`} />
            <span aria-hidden="true">
              <Expand size={16} />
            </span>
          </button>
          {review.images.length > 1 && (
            <div className="jw-filmstrip" role="group" aria-label="Screenshots">
              {review.images.map((im, i) => (
                <button
                  key={im.id}
                  type="button"
                  aria-pressed={i === index}
                  aria-label={`Show screenshot ${i + 1}`}
                  onClick={() => setFrame(i)}
                >
                  <img src={im.data} alt="" />
                </button>
              ))}
              <span>
                {index + 1} / {review.images.length}
              </span>
            </div>
          )}
          {zoom && <ScreenshotZoom data={src} number={index + 1} close={() => setZoom(false)} />}
        </div>
      ) : (
        <button
          className="jw-add"
          type="button"
          aria-label="Add chart"
          onClick={(e) => open(e.currentTarget)}
        >
          <span className="jw-photo-icon">
            <ImagePlus size={25} />
          </span>
          <strong>Add chart</strong>
          <small>Attach up to 3 screenshots to this trade.</small>
        </button>
      )}
      <div className="jw-debrief">
        <div className="jw-comment-head">
          <h4>Trade review</h4>
          <button
            type="button"
            className="jw-open"
            onClick={(e) => open(e.currentTarget)}
            aria-label="Open trade review"
          >
            {notes.length || src ? (
              <>
                <PencilLine size={15} />
                Edit review
              </>
            ) : (
              <>
                Write review
                <ArrowUpRight size={15} />
              </>
            )}
          </button>
        </div>
        {notes.length ? (
          <dl>
            {notes.map(([field, label]) => {
              const Icon = { saw: Eye, did: MousePointer2, change: RotateCcw }[field];
              return (
                <div key={field}>
                  <dt>
                    <span>
                      <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
                    </span>
                    {label}
                  </dt>
                  <dd>{review[field]}</dd>
                </div>
              );
            })}
          </dl>
        ) : (
          <div className="jw-unwritten">
            <NotebookPen size={22} strokeWidth={1.5} />
            <p>What stood out on this trade?</p>
            <small>Write down what you saw, what you did and what you’d change.</small>
          </div>
        )}
      </div>
    </div>
  );
}
export function JournalPage({
  trades,
  actions,
  accountControl,
  initialDay,
  accountName,
  sizeLimit,
}: {
  trades: Trade[];
  actions: JournalActions;
  accountControl?: ReactNode;
  initialDay?: string;
  accountName?: string;
  sizeLimit?: number;
}) {
  const today = new Date().toLocaleDateString('en-CA'),
    scope = actions.draftKey ? `session-page:${actions.draftKey}` : undefined;
  const [day, setDay] = useState(() => readJournalEditorDate(scope,
    initialDay && validJournalDate(initialDay) && !actions.read(today) ? initialDay : today)),
    [query, setQuery] = useState(''),
    [limit, setLimit] = useState(8),
    [rowLimit, setRowLimit] = useState(12),
    [selected, setSelected] = useState<{id:string;account:string}|null>(null),
    [modal, setModal] = useState(false),
    [, refresh] = useState(0);
  const [history, setHistory] = useState(false);
  const exhibitTitle = useRef<HTMLHeadingElement>(null);
  const inspectTrade = (trade: Trade) => {
    setSelected({id:trade.id,account:tradeAccountKey(trade)});
    requestAnimationFrame(() => {
      const title = exhibitTitle.current;
      if (!title) return;
      const phone = window.matchMedia('(max-width:820px)').matches;
      if (phone) title.focus({ preventScroll: true });
      if (phone || title.getBoundingClientRect().top > window.innerHeight - 130)
        title.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  };
  const dayHeading = useRef<HTMLHeadingElement>(null),
    historyHeading = useRef<HTMLHeadingElement>(null),
    historyButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (history) historyHeading.current?.focus();
  }, [history]);
  const exitHistory = () => {
    setHistory(false);
    requestAnimationFrame(() => historyButton.current?.focus());
  };
  const changeDay = (next: string) => {
    if (!validJournalDate(next)) return false;
    if (next === day) return true;
    if (!window.dispatchEvent(new Event('cova:before-account-change', { cancelable: true })))
      return false;
    rememberJournalEditorDate(scope, next);
    setDay(next);
    setSelected(null);
    setRowLimit(12);
    return true;
  };
  const visitHistoryDay = (date: string) => {
    if (!changeDay(date)) return;
    setSelected(null);
    setHistory(false);
    requestAnimationFrame(() => {
      dayHeading.current?.focus({ preventScroll: true });
      dayHeading.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
    });
  };
  const groups = useMemo(() => groupJournalEntries(trades), [trades]);
  const entries = useMemo(() => {
    const rows = groups.flatMap((g) =>
      g.rows.map((t, i) => ({
        t,
        part: g.rows.length > 1 ? `Partial ${i + 1} of ${g.rows.length}` : '',
      })),
    );
    const counts = new Map<string, number>(),
      labels = new Map<string, number>();
    const ident = (r: (typeof rows)[number]) =>
      JSON.stringify([r.t.date, r.t.market, r.t.side, r.t.setup, r.t.entry, r.t.exit, r.part]);
    for (const r of rows) {
      counts.set(r.t.id, (counts.get(r.t.id) ?? 0) + 1);
      labels.set(ident(r), (labels.get(ident(r)) ?? 0) + 1);
    }
    return rows
      .filter(
        (r) =>
          r.t.id &&
          !r.t.id.startsWith('demo-') &&
          counts.get(r.t.id) === 1 &&
          validJournalDate(r.t.date),
      )
      .map((r) => ({ ...r, collision: labels.get(ident(r))! > 1 }));
  }, [groups]);
  const notes = history ? (actions.list?.() ?? []) : [],
    byDay = new Map(notes.map((n) => [n.date, n]));
  const grouped = useMemo(() => {
    const days = new Map<string, typeof entries>();
    for (const row of entries) {
      const items = days.get(row.t.date);
      if (items) items.push(row);
      else days.set(row.t.date, [row]);
    }
    return days;
  }, [entries]);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const dates = history ? [...new Set([...byDay.keys(), ...grouped.keys()])].sort().reverse() : [];
  const results =
    terms.length === 0
      ? dates
      : dates.filter((d) => {
          const hay = [
            d,
            formatDate(d),
            byDay.get(d)?.note,
            ...(grouped.get(d) ?? []).map((r) =>
              [r.t.market, r.t.side, r.t.setup, r.t.id, r.part].join(' '),
            ),
          ]
            .join(' ')
            .toLowerCase();
          return terms.every((t) => hay.includes(t));
        });
  const dayRows = grouped.get(day) ?? [],
    linkId = actions.readEntry?.(day)?.tradeId ?? null;
  const linked = linkId ? entries.find((r) => r.t.id === linkId) : undefined;
  // A link created on Risk Desk may reference a different date. Keep its real date visible.
  const rows = linked && linked.t.date !== day ? [linked, ...dayRows] : dayRows;
  // A linked trade from another date can be inspected, but never enters this day's totals.
  const daySummary = useMemo(() => {
    const items = (grouped.get(day) ?? []).map(row=>row.t);
    const {money}=journalSummary(items);
    const warnings = sizeLimit == null ? [] : items.filter(t=>t.contracts>sizeLimit);
    return {
      pnl: money.status==="available" ? money.totalCents : null,
      warnings,
      hasParts: dayRows.some(r=>Boolean(r.part)),
    };
  }, [grouped,day,sizeLimit]);
  // Never imply that an unlinked entry belongs to the first or most recent trade.
  const chosen = rows.find(({t}) => t.id === selected?.id && tradeAccountKey(t) === selected.account) ?? linked;
  const calendar = <SessionCalendar day={day} today={today} choose={changeDay} records={grouped} />;
  const visible = rows.slice(0, rowLimit);
  if (chosen && !visible.includes(chosen)) visible.push(chosen);
  const access = chosen && !history && !modal ? actions.reviewFor?.(chosen.t.id) : null;
  const choiceFor = ({ t, part, collision }: (typeof entries)[number]) => ({
    id: t.id,
    account: tradeAccountKey(t),
    label: [
      t.date !== day ? formatDate(t.date) : '',
      t.market,
      t.side,
      t.setup,
      part,
      `${price(t, 'entry')} → ${price(t, 'exit')}`,
      collision ? t.id : '',
    ]
      .filter(Boolean)
      .join(' · '),
  });
  // An unsaved Risk Desk attachment belongs in the picker, not the session rows or chart.
  const draftChoice = (id: string, account: string) => {
    const row = entries.find(({ t }) => t.id === id);
    return row && tradeAccountKey(row.t) === account ? choiceFor(row) : undefined;
  };
  return (
    <section
      className="journal-workspace"
      aria-labelledby="journal-page-title"
      onKeyDown={(e) => {
        if (history && e.key === 'Escape') {
          e.preventDefault();
          exitHistory();
        }
      }}
    >
      <header className="jw-header">
        <div className="workspace-page-title">
          <h1 id="journal-page-title">Journal</h1>
          <WorkspaceMenuButton />
        </div>
        <div className="jw-head-tools">
          {accountControl}
          <button
            ref={historyButton}
            data-tj-action="go"
            type="button"
            aria-label={history ? 'Back to entry' : 'Session history'}
            aria-expanded={history}
            aria-controls="jw-history-view"
            onClick={() => (history ? exitHistory() : setHistory(true))}
          >
            {history ? (
              <>
                <ArrowLeft aria-hidden="true" />
                Back to entry
              </>
            ) : (
              <>
                <History aria-hidden="true" />
                <span>
                  <span className="jw-long-title">Session </span>History
                </span>
              </>
            )}
          </button>
        </div>
      </header>
      <article className="jw-day" data-trades={!!(rows.length && actions.reviewFor)} hidden={history}>
        <div className="jw-writing" data-cover="ridge">
          <div className="jw-engraving" aria-hidden="true"><SessionWave count={48}/></div>
          <div className="jw-session-label">Session entry{accountName && <> · {accountName}</>}</div>
          <header className="jw-date-head">
            <h2 ref={dayHeading} tabIndex={-1}>
              <label className="jw-date" title="Change session date">
                <time dateTime={day}>
                  {formatDate(day, true)}
                  {day.slice(0, 4) !== today.slice(0, 4) && `, ${day.slice(0, 4)}`}
                </time>
                <ChevronDown size={19} aria-hidden="true" />
                <input
                  aria-label="Session date"
                  type="date"
                  value={day}
                  onClick={(e) => {
                    try {
                      e.currentTarget.showPicker?.();
                    } catch {
                      /* Editable native fallback. */
                    }
                  }}
                  onChange={(e) => changeDay(e.target.value)}
                />
              </label>
            </h2>
            {day !== today && (
              <button type="button" data-tj-action="quiet" onClick={() => changeDay(today)}>
                Today
              </button>
            )}
          </header>
          {dayRows.length>0&&<div className="jw-session-stats">
            {daySummary.pnl!==null&&<><span data-outcome={daySummary.pnl<0?"loss":daySummary.pnl>0?"win":"flat"}>
              {daySummary.pnl>0?"+":""}{moneyText(daySummary.pnl)}</span><i/></>}
            <span>{dayRows.length} {daySummary.hasParts?"row":"trade"}{dayRows.length!==1?"s":""}</span>
            {daySummary.warnings.length>0&&<><i/><button className="jw-size-alert" type="button" onClick={()=>inspectTrade(daySummary.warnings[0])}
              title="Review the first trade over your size limit">{daySummary.warnings.length} size warning{daySummary.warnings.length===1?"":"s"}</button></>}
          </div>}
          <SessionEntry
            prompt={daySummary.warnings.length?"What led you to change your size?":dayRows.length?"What stood out about this session?":"What’s on your mind today?"}
            key={JSON.stringify([actions.draftKey, day])}
            day={day}
            actions={actions}
            choices={rows.map(choiceFor)}
            draftChoice={draftChoice}
            onSaved={() => {
              setSelected(null);
              refresh((x) => x + 1);
            }}
          />
        </div>
        {rows.length > 0 && actions.reviewFor ? (
          <section className="jw-day-trades" aria-label="Trades and charts">
            <TradeJournalReview
              key={day}
              groups={groups}
              initialTrade={chosen?.t.id ?? null}
              reviewFor={actions.reviewFor}
              onOpenChange={setModal}
              launcher={(open) => (
                <div className="jw-evidence" data-detail={!!chosen}>
                  <div className="jw-rail">
                    <div className="jw-index">
                      <div className="jw-index-head">
                        <h3>Session trades</h3>
                        <span className="jw-trade-count">{rows.length}</span>
                      </div>
                      <p className="jw-index-help">Select a trade to see its notes and chart.</p>
                      <ul className="jw-trades">
                        {visible.map(({ t, part, collision }) => (
                          <li key={t.id}>
                            <button
                              type="button"
                              data-journal-id={t.id}
                              aria-pressed={chosen?.t.id === t.id}
                              onClick={() => inspectTrade(t)}
                            >
                              <span className="jw-row-main">
                                <span className="jw-identity">
                                  <strong>{t.market}</strong>
                                  <span className="ledger-side" data-side={t.side}>
                                    {t.side}
                                  </span>
                                  {part && <span>{part}</span>}
                                </span>
                                <span className="jw-context">
                                  {t.date !== day ? `${formatDate(t.date)} · ` : ''}
                                  {t.source?.provider==="Tradovate"&&t.source.timeZone==="UTC"&&t.source.openedAt&&Number.isFinite(Date.parse(t.source.openedAt))?
                                    new Date(t.source.openedAt).toISOString().slice(11,16)+" UTC · ":""}
                                  {t.setup||"Untagged"}
                                </span>
                                {collision && <small>{t.id}</small>}
                              </span>
                              <span className="jw-prices">
                                <span
                                  data-outcome={sign(t)}
                                  aria-label={`Reported P&L ${ledgerDisplay(t, 'pnl')}`}
                                >
                                  {ledgerDisplay(t, 'pnl')}
                                </span>
                                <span className="jw-path">
                                  {price(t, 'entry')} → {price(t, 'exit')}
                                </span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      {rows.length > rowLimit && (
                        <button
                          type="button"
                          data-tj-action="go"
                          onClick={() => setRowLimit((n) => n + 12)}
                        >
                          Show more trades
                        </button>
                      )}
                    </div>
                    {calendar}
                  </div>
                  {!chosen && (
                    <div className="jw-browse-hint">
                      <ArrowLeft size={16} aria-hidden="true" />
                      Choose a session trade to view its chart and review.
                    </div>
                  )}
                  {chosen && (
                    <div className="jw-exhibit">
                      <div className="jw-evidence-head">
                        <div className="jw-asset">
                          <h3 ref={exhibitTitle} tabIndex={-1}>
                            {chosen.t.market}
                            <span className="ledger-side" data-side={chosen.t.side}>
                              {chosen.t.side}
                            </span>
                          </h3>
                          <div className="jw-asset-sub">
                            {(chosen.t.setup || chosen.part) && (
                              <span className="jw-setup-name">
                                {[chosen.t.setup, chosen.part].filter(Boolean).join(' · ')}
                              </span>
                            )}
                            {chosen.t.date !== day && <span>{formatDate(chosen.t.date)}</span>}
                            {chosen.t.id === linkId && (
                              <span className="jw-link-mark">
                                <Link2 size={14} aria-hidden="true" />
                                Linked to entry
                              </span>
                            )}
                          </div>
                        </div>
                        <TradeFacts trade={chosen.t} />
                      </div>
                      {chosen.t.notes?.trim() && (
                        <div className="jw-record-note">
                          <h4>Trade note</h4>
                          <p>{chosen.t.notes.trim()}</p>
                        </div>
                      )}
                      {access ? (
                        <Chart
                          key={JSON.stringify([chosen.t.id, access.key, access.mode])}
                          access={access}
                          title={[chosen.t.market, chosen.t.side, chosen.part].filter(Boolean).join(' ')}
                          open={(button) => open(chosen.t.id, button)}
                        />
                      ) : (
                        !modal && <small>Review unavailable.</small>
                      )}
                    </div>
                  )}
                </div>
              )}
            />
          </section>
        ) : (
          <div className="jw-rail">{calendar}</div>
        )}
      </article>
      <section
        className="jw-archive"
        id="jw-history-view"
        aria-labelledby="jw-archive"
        hidden={!history}
      >
        <h2 id="jw-archive" ref={historyHeading} tabIndex={-1}>
          Session history
        </h2>
        <label className="jw-find">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Find a session"
            placeholder="Notes, setups or symbols"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(8);
            }}
          />
        </label>
        <ul className="jw-days">
          {results.slice(0, limit).map((d) => (
            <li key={d}>
              <button
                type="button"
                aria-current={day === d ? 'date' : undefined}
                data-session-date={d}
                onClick={() => visitHistoryDay(d)}
              >
                <time dateTime={d}>{formatDate(d)}</time>
                <span>
                  {byDay.get(d)?.note.trim() ||
                    (grouped.get(d) ?? [])
                      .map((r) => r.t.market)
                      .filter((v, i, a) => a.indexOf(v) === i)
                      .join(' · ')}
                </span>
                <ArrowRight size={14} />
              </button>
            </li>
          ))}
        </ul>
        {!results.length && (
          <p className="jw-empty">
            {terms.length
              ? 'No sessions match this search.'
              : 'Saved entries and trading days will appear here.'}
          </p>
        )}
        {results.length > limit && (
          <button type="button" data-tj-action="go" onClick={() => setLimit((v) => v + 8)}>
            Show more sessions
          </button>
        )}
      </section>
    </section>
  );
}
