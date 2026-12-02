import { useEffect, useRef } from 'react';
import { mountGlassOrb, type GlassOrbState } from './glassOrb/renderer';
import '../styles/glassOrb.css';

/** Decorative only: the caller supplies the real state and its accessible text. */
export function GlassOrb({ state }: { state: GlassOrbState }) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<ReturnType<typeof mountGlassOrb> | null>(null);
  const initial = useRef(state);
  useEffect(() => {
    if (!host.current) return;
    const instance = mountGlassOrb(host.current, initial.current);
    renderer.current = instance;
    return () => { instance.dispose(); renderer.current = null; };
  }, []);
  useEffect(() => { renderer.current?.setState(state); }, [state]);
  return <div className="cova-glass-orb" ref={host} aria-hidden="true" data-orb-state={state} data-orb-renderer="fallback" />;
}
