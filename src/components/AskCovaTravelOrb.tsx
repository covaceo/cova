import { useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CoveeFace } from './CoveeFace';
import type { GlassOrbState } from './glassOrb/renderer';
import { travelField } from './askCovaTravelField';
import {COVEE_FLIGHT_MS as duration} from './useCoveeHandoff';
import '../styles/askCovaTravelOrb.css';

type Pose = { x: number; y: number; size: number };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const homeSize = (width:number) => Math.min(96, Math.max(56, width * .62)) / .885;

export function AskCovaTravelOrb({state, dock, docked, animateDock = true, onDocked}: {
  state: GlassOrbState; dock?: HTMLElement | null; docked: boolean; animateDock?: boolean; onDocked?: () => void;
}) {
  // Keep the plane outside the clipped inbox throughout both flights. At
  // home it belongs to the inbox again, underneath its history and palette.
  const [atDock,setAtDock] = useState(docked);
  const toolbar = (docked || atDock) ? dock?.closest<HTMLElement>('.cm-top') : null;
  const source = useRef<HTMLSpanElement>(null);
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
    const root = source.current!.parentElement!;
    const anchor = docked ? dock ?? root.querySelector<HTMLElement>('[data-orb-dock]') : root.querySelector<HTMLElement>('[data-orb-home]');
    if (!anchor) {
      if (docked) settledCallback.current?.();
      return;
    }
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const style = body.current!.style, fx = material.current!.style;
    const read = (): Pose => {
      const rect = anchor.getBoundingClientRect();
      return {x:rect.left + rect.width / 2, y:rect.top + rect.height / 2, size:rect.width};
    };
    const place = ({x, y, size}: Pose, rasterSize: number, angle = 0) => {
      // Store viewport coordinates so a change of portal host cannot move the start point.
      last.current = {x, y, size};
      const origin = plane.getBoundingClientRect();
      style.width = `${rasterSize}px`;
      style.transform = `translate(${x - origin.left - rasterSize / 2}px,${y - origin.top - rasterSize / 2}px) scale(${size / rasterSize}) rotate(${angle}rad)`;
      style.setProperty('--ask-travel-counter', `${-angle}rad`);
    };
    const from = last.current;
    const fly = wasDocked.current !== docked && (docked || toolbar) && animateDock && !motion.matches;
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
      const margins = [t, window.innerWidth - l - dest.size, window.innerHeight - t - dest.size, l];
      move = new IntersectionObserver(align, {rootMargin:margins.map(n => `${-Math.floor(n)}px`).join(' '), threshold:1});
      move.observe(anchor);
    };
    const settle = () => {
      cancelAnimationFrame(frame); frame = 0;
      fx.filter = 'none'; fx.opacity = '1';
      warp.current!.setAttribute('scale', '0');
      blur.current!.setAttribute('stdDeviation', '0 0');
      align();
      setAtDock(docked);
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
      if (el === root || el === toolbar) break;
    }
    const preference = () => { if (motion.matches) settle(); };
    window.addEventListener('scroll', align, true);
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
        const direction = docked ? 1 : -1;
        const arc = direction * f * (1-f);
        const x = from.x + dx * (f + .96 * arc);
        const y = from.y + dy * (f - .46 * arc);
        const slope = direction * (1-2*f);
        const vx = dx * (1 + .96 * slope), vy = dy * (1 - .46 * slope);
        const angle = Math.atan2(vy, vx);
        const envelope = (4 * z * (1 - z)) ** 1.5;
        const size = mix(docked ? homeSize(from.size) : from.size, docked ? to.size : homeSize(to.size), f + .35 * arc);
        const speed = Math.hypot(vx,vy) * 6*z*(1-z) / duration;
        const exposure = speed * Math.min(18, z * duration, (1 - z) * duration);
        place({x,y,size}, docked ? from.size : to.size, angle);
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
      window.removeEventListener('scroll', align, true); window.removeEventListener('resize', align);
      motion.removeEventListener('change', preference);
    };
  }, [dock, docked, toolbar, animateDock, filterId]);
  const plane = <div className="ask-travel-plane" aria-hidden="true" ref={layer}>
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
  return <><span ref={source} hidden/>{toolbar ? createPortal(plane, toolbar) : plane}</>;
}
