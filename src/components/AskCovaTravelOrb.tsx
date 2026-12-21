import { useId, useLayoutEffect, useRef } from 'react';
import { CoveeFace } from './CoveeFace';
import type { GlassOrbState } from './glassOrb/renderer';
import { travelField } from './askCovaTravelField';
import {COVEE_FLIGHT_MS as duration} from './useCoveeHandoff';
import '../styles/askCovaTravelOrb.css';

type Pose = { x: number; y: number; size: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function AskCovaTravelOrb({state, docked, animateDock = true, onDocked}: {
  state: GlassOrbState; docked: boolean; animateDock?: boolean; onDocked?: () => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const material = useRef<HTMLDivElement>(null);
  const warp = useRef<SVGFEDisplacementMapElement>(null);
  const blur = useRef<SVGFEGaussianBlurElement>(null);
  const last = useRef<Pose | null>(null);
  const wasDocked = useRef(docked);
  const settledCallback = useRef(onDocked);
  useLayoutEffect(() => { settledCallback.current = onDocked; }, [onDocked]);
  const filterId = 'ask-shutter-' + useId().replace(/:/g, '');
  useLayoutEffect(() => {
    const plane = layer.current!;
    const root = plane.parentElement!;
    const anchor = root.querySelector<HTMLElement>(docked ? '[data-orb-dock]' : '[data-orb-home]')!;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const style = body.current!.style, fx = material.current!.style;
    const read = (): Pose => {
      const rect = anchor.getBoundingClientRect(), origin = plane.getBoundingClientRect();
      return {x:rect.left - origin.left + rect.width / 2, y:rect.top - origin.top + rect.height / 2, size:rect.width};
    };
    const place = ({x, y, size}: Pose, rasterSize: number, angle = 0) => {
      last.current = {x, y, size};
      style.width = `${rasterSize}px`;
      style.transform = `translate(${x - rasterSize / 2}px,${y - rasterSize / 2}px) scale(${size / rasterSize}) rotate(${angle}rad)`;
      style.setProperty('--ask-travel-counter', `${-angle}rad`);
    };
    const from = last.current;
    const fly = from && !wasDocked.current && docked && animateDock && !motion.matches;
    wasDocked.current = docked;
    let frame = 0, disposed = false;
    let resting: Pose | null = null;
    let move: IntersectionObserver | undefined;
    const align = () => {
      if (frame || disposed) return;
      const dest = read();
      if (dest.size <= 0 || (resting && dest.x === resting.x && dest.y === resting.y && dest.size === resting.size)) return;
      place(dest, dest.size);
      resting = dest;
      // A tight intersection box detects position-only shifts, e.g. loading a
      // font or sliding a panel without resizing either host. No idle rAF loop.
      move?.disconnect();
      const l = dest.x - dest.size / 2, t = dest.y - dest.size / 2;
      const margins = [t, plane.clientWidth - l - dest.size, plane.clientHeight - t - dest.size, l];
      move = new IntersectionObserver(align, {root, rootMargin:margins.map(n => `${-Math.floor(n)}px`).join(' '), threshold:1});
      move.observe(anchor);
    };
    const settle = () => {
      cancelAnimationFrame(frame); frame = 0;
      fx.filter = 'none'; fx.opacity = '1';
      warp.current!.setAttribute('scale', '0');
      blur.current!.setAttribute('stdDeviation', '0 0');
      align();
      if (docked) settledCallback.current?.();
    };
    const resize = new ResizeObserver(align);
    // Opening the privacy disclosure or growing a draft shifts the idle orb
    // without resizing its anchor or ancestors. Observe that sibling directly.
    const composerArea = !docked && root.querySelector('.ask-cova-bottom');
    if (composerArea) resize.observe(composerArea);
    const attributes = new MutationObserver(align);
    for (let el: HTMLElement | null = anchor; el; el = el.parentElement) {
      resize.observe(el);
      attributes.observe(el, {attributes:true, childList:true});
      if (el === root) break;
    }
    const preference = () => { if (motion.matches) settle(); };
    root.addEventListener('scroll', align, true);
    window.addEventListener('resize', align);
    motion.addEventListener('change', preference);
    if (fly && from) {
      const start = performance.now();
      let to = read(), previousZ = 0;
      fx.filter = `url(#${filterId})`;
      const draw = (now: number) => {
        const z = Math.max(0, (now - start) / duration);
        if (z >= 1 || motion.matches) { settle(); return; }
        // Retarget a resize without a position jump or restarting the clock.
        const target = read();
        const follow = 1 - Math.exp(-(z - previousZ) * duration / 90) * (1 - z) / (1 - previousZ);
        if (target.size > 0) to = {x:mix(to.x,target.x,follow), y:mix(to.y,target.y,follow), size:mix(to.size,target.size,follow)};
        previousZ = z;
        const dx = to.x - from.x, dy = to.y - from.y;
        // Ease left first, then land from below. A straight diagonal used
        // to paint over the name on a wide, short window. Keep the face up.
        const f = z * z * (3 - 2*z);
        const arc = f * (1-f);
        const x = from.x + dx * (f + .96 * arc);
        const y = from.y + dy * (f - .46 * arc);
        const vx = dx * (1 + .96 * (1-2*f)), vy = dy * (1 - .46 * (1-2*f));
        const angle = Math.atan2(vy, vx);
        const envelope = (4 * z * (1 - z)) ** 1.5;
        const idleSize = Math.min(96, Math.max(56, from.size * .62)) / .885;
        const size = mix(idleSize, to.size, f + .35 * arc);
        const speed = Math.hypot(vx,vy) * 6*z*(1-z) / duration;
        const exposure = speed * Math.min(18, z * duration, (1 - z) * duration);
        place({x,y,size}, from.size, angle);
        warp.current!.setAttribute('scale', String(.26 * envelope));
        // A Gaussian of the same variance as the reference's 18ms box shutter.
        blur.current!.setAttribute('stdDeviation', `${exposure * .18 / Math.sqrt(12) / size} ${.55 * envelope / size}`);
        fx.opacity = String(1 - .10 * envelope);
        frame = requestAnimationFrame(draw);
      };
      draw(start);
    } else settle();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame); move?.disconnect(); resize.disconnect(); attributes.disconnect();
      root.removeEventListener('scroll', align, true); window.removeEventListener('resize', align);
      motion.removeEventListener('change', preference);
    };
  }, [docked, animateDock, filterId]);
  return <div className="ask-travel-plane" aria-hidden="true" ref={layer}>
    <svg width="0" height="0" className="ask-travel-defs" focusable="false"><defs>
      <filter id={filterId} x="-.5" y="-.25" width="2" height="1.5" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
        <feImage href={travelField} x="-.5" y="-.25" width="2" height="1.5" preserveAspectRatio="none" result="field"/>
        {/* The face only contracts across the travel axis. Ignore the filter
            image's transparent sampling edge outside that material band. */}
        <feDisplacementMap ref={warp} in="SourceGraphic" in2="field" x="-.45" y="0" width="1.9" height="1"
          xChannelSelector="R" yChannelSelector="G" scale="0"/>
        <feGaussianBlur ref={blur} stdDeviation="0 0"/>
      </filter>
    </defs></svg>
    <div className="ask-travel-body" ref={body}><div className="ask-travel-material" ref={material}>
      <div className="ask-travel-upright"><CoveeFace state={state}/></div>
    </div></div>
  </div>;
}