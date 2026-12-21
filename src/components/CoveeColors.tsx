import {createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {Check, Palette} from 'lucide-react';
import {colorKeys, colors, type CoveeColor, type CoveeColors} from '../lib/coveeColors';
import '../styles/coveeColors.css';

type Phase = 'loading' | 'ready' | 'saving' | 'load-error' | 'save-error';
type Preference = {
  selected: CoveeColor; shown: CoveeColor; phase: Phase; saved: boolean;
  preview: (value: CoveeColor | null) => void;
  choose: (value: CoveeColor) => void; reload: () => void;
};
const ColorContext = createContext<Preference | null>(null);
export function useFaceColor() {
  const value = useContext(ColorContext);
  return {color:colors[value?.shown ?? 'sky'].hex, saved:!!value?.saved};
}

// Keyed by member, outside the account/range-keyed chat. Neither a color nor
// a preview ever rekeys a conversation or changes its data snapshot.
export function CoveeColorProvider({owner, repository, current, children}: {
  owner:string; repository:CoveeColors; current:()=>boolean; children:ReactNode;
}) {
  const [selected, setSelected] = useState<CoveeColor>('sky');
  const [sample, preview] = useState<CoveeColor | null>(null);
  const [pending, setPending] = useState<CoveeColor | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [saved, setSaved] = useState(false);
  const live = useRef(current), active = useRef(false), confirmed = useRef(false);
  const job = useRef<AbortController | null>(null), timer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => { live.current = current; });
  const permitted = () => { try { return active.current && live.current(); } catch { return false; } };
  async function run(value?: CoveeColor) {
    if (job.current || !permitted()) return;
    const op = new AbortController(); job.current = op;
    clearTimeout(timer.current); setSaved(false);
    if (value) { preview(null); setPending(value); setPhase('saving'); }
    else { preview(null); setPhase('loading'); }
    try {
      // Bound session lookup too, not just the fetch. An expired save can
      // never dispatch later or become a local-only success.
      const deadline = AbortSignal.timeout(value ? 24000 : 12000);
      const signal = AbortSignal.any([deadline, op.signal]);
      const next = await Promise.race([
        value ? repository.save(owner, value, signal).then(()=>value) : repository.load(owner, signal),
        new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), {once:true})),
      ]);
      if (op.signal.aborted || !permitted()) return;
      confirmed.current = true;
      setSelected(next); setPhase('ready');
      if (value) {
        setSaved(true);
        timer.current = window.setTimeout(() => setSaved(false), 1550);
      }
    } catch {
      if (op.signal.aborted || !permitted()) return;
      setPhase(value ? 'save-error' : 'load-error');
    } finally {
      if (job.current === op) { job.current = null; setPending(null); }
    }
  }
  useLayoutEffect(() => {
    active.current = true;
    const restore = (event?: Event) => {
      if (event?.type === 'pageshow' && !(event as PageTransitionEvent).persisted) return;
      if (!document.hidden) void run();
    };
    restore();
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', restore);
    return () => {
      active.current = false; clearTimeout(timer.current);
      job.current?.abort(); job.current = null;
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', restore);
    };
  }, [owner, repository]);
  const choose = (value:CoveeColor) => {
    if (!confirmed.current || job.current || (value===selected && phase==='ready')) return;
    void run(value);
  };
  return <ColorContext.Provider value={{selected, shown:pending ?? sample ?? selected, phase, saved, preview, choose, reload:()=>void run()}}>
    {children}
  </ColorContext.Provider>;
}

export function CoveePalette({current}: {current:()=>boolean}) {
  const preference = useContext(ColorContext);
  const trigger = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const [open,setOpen] = useState(false), keyboard = useRef(false);
  const id = useId(), sample = preference?.preview;
  const canChoose = preference?.phase==='ready' || preference?.phase==='save-error';
  const dismiss = () => { sample?.(null); setOpen(false); };
  useLayoutEffect(() => {
    if (!open) return;
    if (keyboard.current) box.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true],button[data-retry]')?.focus({preventScroll:true});
    const outside = (e:Event) => {
      const node=e.target;
      if (node instanceof Node && !trigger.current?.contains(node) && !box.current?.contains(node)) dismiss();
    };
    const escape = (e:KeyboardEvent) => {
      if (e.key!=='Escape' || e.defaultPrevented) return;
      e.preventDefault(); dismiss(); trigger.current?.focus({preventScroll:true});
    };
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('focusin',outside,true);
    document.addEventListener('keydown',escape);
    return () => {
      sample?.(null);
      document.removeEventListener('pointerdown',outside,true);
      document.removeEventListener('focusin',outside,true);
      document.removeEventListener('keydown',escape);
    };
  },[open,sample]);
  useEffect(()=>{
    if(open && keyboard.current && preference?.phase==='ready' && document.activeElement===trigger.current)
      box.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
  },[open,preference?.phase]);
  if (!preference) return null;
  const {phase,selected,shown,preview,saved} = preference;
  const info = phase==='loading'?'Loading…':phase==='saving'?'Saving…':saved && shown===selected?'Saved':colors[shown].label;
  return <>
    <button type="button" ref={trigger} className="ask-icon covee-paint" title="Change Covee color" aria-label="Change Covee color"
      aria-controls={open?id:undefined} aria-expanded={open} data-status={phase}
      onClick={e=>{ if (!current()) return; keyboard.current=e.detail===0; if (open) dismiss(); else setOpen(true); }}>
      <Palette aria-hidden="true" />
    </button>
    {open && <div className="covee-colors" ref={box} id={id} role="group" aria-label="Covee color"
      onKeyDown={e=>{
        const items=Array.from(box.current!.querySelectorAll<HTMLButtonElement>('[aria-pressed]'));
        if (!items.length) return;
        const i=items.indexOf(document.activeElement as HTMLButtonElement);
        const pos=({ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:items.length-1} as Record<string,number>)[e.key];
        if (typeof pos!=='number') return;
        e.preventDefault(); items[(pos+items.length)%items.length].focus();
      }}>
      <div className="covee-colors-head"><strong>Covee color</strong>{phase!=='load-error' && <span role="status">{info}</span>}</div>
      {phase==='load-error' ? <div className="covee-colors-retry"><span role="alert">Couldn’t load color.</span><button data-retry type="button" onClick={()=>{if(current()){trigger.current?.focus();preference.reload();}}}>Retry</button></div> :
        <div className="covee-swatches" onPointerLeave={()=>preview(null)}>
          {colorKeys.map(k=><button key={k} type="button" title={colors[k].label} aria-label={colors[k].label}
            aria-pressed={selected===k} aria-disabled={!canChoose}
            onPointerEnter={e=>{if(e.pointerType==='mouse' && phase==='ready')preview(k);}}
            onFocus={e=>{if(e.currentTarget.matches(':focus-visible') && phase==='ready') preview(k);}}
            onBlur={()=>preview(null)}
            onClick={()=>{if(current() && canChoose){preview(null);preference.choose(k);}}}>
              <span style={{backgroundColor:colors[k].hex}}>{k===selected && <Check aria-hidden="true"/>}</span>
          </button>)}
        </div>}
      {phase==='save-error' && <p role="alert">Couldn’t confirm the color. Try again.</p>}
    </div>}
  </>;
}