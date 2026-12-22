import { useLayoutEffect, useRef } from 'react';

// Pointer positions are transient screen coordinates. Don't put them in React,
// analytics, the account preference, or the message request.
export function useCoveeEyes(state: string, saved: boolean) {
  const eyes = useRef<SVGGElement>(null);
  const previous = useRef({state, saved});
  useLayoutEffect(() => {
    const svg = eyes.current!.ownerSVGElement!;
    const old = previous.current;
    previous.current = {state, saved};
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    // A history restore also has 'success' state, but no new answer.
    if (old.state === 'pending' && state === 'success') svg.setAttribute('data-cheer','');
    if (state !== 'success') svg.removeAttribute('data-cheer');
    if (saved && !old.saved) svg.setAttribute('data-thanks','');
  }, [state, saved]);
  useLayoutEffect(() => {
    const gaze = eyes.current!, svg = gaze.ownerSVGElement!;
    const host = svg.closest<HTMLElement>('.ask-travel-body');
    // The header face can outlive the quick composer. Delegate its input
    // events to the workspace, but only react to Covee's own textarea.
    const inbox = svg.closest<HTMLElement>('[data-ask-cova],.cm-workspace');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let pointer: { x: number; y: number } | null = null;
    let x = 0, y = 0, nextX = 0, nextY = 0, prev = 0, frame = 0;
    let dirty = true, close = false, touchTimer = 0, keyTimer = 0;
    const draw = (now: number) => {
      frame = 0;
      if (motion.matches || document.hidden) return;
      if (dirty) {
        dirty = false;
        const r = svg.getBoundingClientRect();
        const dx = pointer ? pointer.x - r.left - r.width / 2 : 0;
        const dy = pointer ? pointer.y - r.top - r.height * .46 : 0;
        // Shorter response distance in the corner, where only a sliver of
        // screen is available left of the face. Clamp movement to an ellipse.
        const radius = Math.hypot(dx, dy);
        const d = Math.hypot(radius, Math.max(40, r.width * 1.24));
        nextX = 7.8 * dx / d;
        nextY = pointer ? 6.6 * dy / d : inbox?.querySelector('.ask-cova-composer textarea:focus') ? 3.1 : 0;
        const over = !!pointer && radius < r.width * (close ? .51 : .39);
        if (over !== close) { close = over; svg.toggleAttribute('data-wink', over); }
      }
      const k = 1 - Math.exp(-Math.min(42, prev ? now - prev : 16) / 44);
      x += (nextX - x) * k; y += (nextY - y) * k; prev = now;
      if (Math.hypot(x - nextX, y - nextY) < .025) { x = nextX; y = nextY; prev = 0; }
      else frame = requestAnimationFrame(draw);
      gaze.style.transform = `translate(${x.toFixed(3)}px,${y.toFixed(3)}px)`;
    };
    const refresh = () => {
      dirty = true;
      if (!frame && !motion.matches && !document.hidden) frame = requestAnimationFrame(draw);
    };
    const center = () => { pointer = null; refresh(); };
    const look = (e: PointerEvent) => {
      if (motion.matches || !e.isPrimary || (e.pointerType === 'touch' && e.type !== 'pointerdown')) return;
      clearTimeout(touchTimer);
      pointer = {x:e.clientX, y:e.clientY};
      if (e.pointerType === 'touch') touchTimer = window.setTimeout(center, 750);
      refresh();
    };
    const writing = (e: Event) => {
      if (motion.matches || !(e.target instanceof HTMLTextAreaElement) || !e.target.matches('.ask-cova-composer textarea')) return;
      svg.setAttribute('data-writing', '');
      clearTimeout(keyTimer); keyTimer = window.setTimeout(() => svg.removeAttribute('data-writing'), 780);
      refresh();
    };
    const exit = (e: PointerEvent) => { if (!e.relatedTarget && e.pointerType !== 'touch') center(); };
    const reset = () => {
      cancelAnimationFrame(frame); clearTimeout(touchTimer); clearTimeout(keyTimer);
      pointer = null; close = false; x = y = prev = frame = 0;
      svg.removeAttribute('data-wink'); svg.removeAttribute('data-writing');
      svg.removeAttribute('data-cheer'); svg.removeAttribute('data-thanks');
      gaze.style.removeProperty('transform');
    };
    // A stationary pointer still needs a fresh vector when the same face
    // travels to the header, the window resizes or the composer grows.
    const shift = new MutationObserver(refresh);
    if (host) shift.observe(host, {attributes:true, attributeFilter:['style']});
    const resize = new ResizeObserver(refresh); resize.observe(svg);
    const on = new AbortController();
    const opts = {capture:true, passive:true, signal:on.signal};
    svg.addEventListener('animationend', e => {
      if (e.animationName==='covee-smile') svg.removeAttribute('data-cheer');
      if (e.animationName==='covee-wink') svg.removeAttribute('data-thanks');
    }, opts);
    window.addEventListener('pointermove',look,opts);
    window.addEventListener('pointerdown',look,opts);
    window.addEventListener('pointerout',exit,opts);
    window.addEventListener('pointercancel',center,opts);
    window.addEventListener('blur',reset,{signal:on.signal});
    window.addEventListener('resize',refresh,opts);
    window.addEventListener('scroll',refresh,opts);
    inbox?.addEventListener('input',writing,opts);
    inbox?.addEventListener('focusin',refresh,opts);
    inbox?.addEventListener('focusout',refresh,opts);
    document.addEventListener('visibilitychange',reset,opts);
    motion.addEventListener('change',reset,opts);
    return () => { on.abort(); shift.disconnect(); resize.disconnect(); reset(); };
  }, []);
  return eyes;
}
