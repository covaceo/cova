import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, X } from 'lucide-react';
import { CoveeFace } from './CoveeFace';
import type { GlassOrbState } from './glassOrb/renderer';
import '../styles/coveeQuickChat.css';

type Props = {
  dock: HTMLElement;
  state: GlassOrbState;
  account?: string;
  range: string;
  editable: boolean;
  onOpenFull: () => void;
  children: ReactNode;
};

// Only disclosure state belongs to the popover. Closing it or changing pages
// cannot destroy the conversation, draft, or an already dispatched request.
export function CoveeQuickChat({ dock, state, account, range, editable, onOpenFull, children }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const close = () => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!open) return;
    const field = panel.current?.querySelector<HTMLTextAreaElement>('textarea:enabled');
    (field ?? panel.current?.querySelector('button'))?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      close();
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [open]);

  return <>
    {createPortal(<button type="button" ref={trigger} data-covee-active data-covee-quick-toggle
      title="Quick chat" aria-label="Quick chat with Covee" aria-haspopup="dialog" aria-expanded={open}
      aria-controls={open ? id : undefined} disabled={!editable} onClick={() => setOpen(value => !value)}>
      <CoveeFace state={state} />
    </button>, dock)}
    {open && editable && <section ref={panel} id={id} data-covee-quick className="ask-cova" role="dialog" aria-label="Quick chat with Covee">
      <header>
        <h2>Covee</h2>
        <button type="button" onClick={onOpenFull}>Open full chat <ArrowUpRight aria-hidden="true" /></button>
        <button type="button" aria-label="Close quick chat" onClick={close}><X aria-hidden="true" /></button>
      </header>
      <div className="covee-quick-scope"><span title={account}>{account}</span><span>·</span>{range}</div>
      {children}
    </section>}
  </>;
}
