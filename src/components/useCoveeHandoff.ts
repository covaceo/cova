import {useLayoutEffect, useRef} from 'react';

export const COVEE_FLIGHT_MS = 680;
const reduce = '(prefers-reduced-motion: reduce)';
const ease = 'cubic-bezier(.2,.74,.19,1)';
const glide = 'cubic-bezier(.42,0,.16,1)';
const translate = (x:number,y:number) => `translate3d(${x}px,${y}px,0)`;

// Read before React clears a multiline draft or collapses the welcome layout.
// Keep only geometry, never a second composer, question or copy of the draft.
function measure(root:HTMLElement) {
  const box = (s:string) => root.querySelector<HTMLElement>(s)?.getBoundingClientRect();
  return {form:box('.ask-cova-composer')!, greeting:box('.ask-cova-stage .ask-cova-state'),
    scope:box('.ask-cova-scope'), privacy:box('.ask-cova-privacy'), send:box('.ask-cova-composer button'), field:box('textarea')};
}

function startGlide(root:HTMLElement, from:ReturnType<typeof measure>, play:Play) {
  const to = measure(root);
  const form = root.querySelector<HTMLElement>('.ask-cova-composer')!;
  const tray = form.parentElement!;
  const duration = COVEE_FLIGHT_MS - 56;
  const timing = {duration, easing:glide};
  // Keep the final scrollport and tray height fixed. Only the form changes
  // height: cancel its extra space in flow, carrying the disclosure below it.
  // This also works when an open disclosure has hit the tray's max-height.
  const extra = from.form.height - to.form.height;
  play(tray,[{transform:translate(0,from.form.top-to.form.top)},{transform:'none'}],timing);
  if (Math.abs(extra) > .25) {
    play(form,[{height:`${from.form.height}px`,marginBottom:`${-extra}px`},
      {height:`${to.form.height}px`,marginBottom:'0px'}],timing);
  }
  // The compact layout moves Send onto the first row. Its vertical anchor
  // changes from the foot to the top of the field, unlike the scope label.
  const compact = getComputedStyle(form.querySelector('button')!).gridRowStart==='1';
  for (const [key, selector] of [['send','button'],['scope','.ask-cova-scope'],['field','textarea'],['privacy','.ask-cova-privacy']] as const) {
    const a=from[key], b=to[key];
    if (!a || !b) continue;
    const anchor = key==='scope' || (key==='send' && !compact) ? 'bottom' : 'top';
    const dx = (a.left-from.form.left) - (b.left-to.form.left);
    const dy = (a.top-from.form[anchor]) - (b.top-to.form[anchor]);
    const node = (key==='privacy'?tray:form).querySelector(selector);
    if (Math.abs(dx)+Math.abs(dy)>.25) play(node,[{transform:translate(dx,dy)},{transform:'none'}],timing);
  }
  const word = root.querySelector<HTMLElement>('.ask-inbox-brand h1')!;
  play(word,[{transform:translate(-parseFloat(getComputedStyle(word).paddingLeft),0)},{transform:'none'}],
    {delay:88,duration:410,easing:glide,fill:'backwards'});
  if (from.greeting && to.greeting) {
    const y=from.greeting.top-to.greeting.top;
    play(root.querySelector('.ask-cova-stage .ask-cova-state'),[
      {opacity:1,transform:translate(0,y)}, {opacity:0,transform:translate(0,y-14)}
    ],{duration:225,easing:'cubic-bezier(.32,0,.34,1)'});
  }
}

type Play = (node:Element|null, frames:Keyframe[], options:KeyframeAnimationOptions)=>void;

export function useCoveeHandoff(visible:boolean, firstId:number|undefined, arriving:boolean,
  turnId:number|undefined, answered:boolean, busy:boolean) {
  const root = useRef<HTMLElement>(null);
  const origin = useRef<ReturnType<typeof measure> | null>(null);
  const queued = useRef<number|null>(null);
  const pending = useRef<number|undefined>(undefined);
  const running = useRef(new Set<Animation>());
  const play:Play = (el,frames,options) => {
    if (!el?.animate) return;
    const animation = el.animate(frames,options);
    const animations = running.current;
    animations.add(animation);
    animation.onfinish = animation.oncancel = () => animations.delete(animation);
  };
  const cancel = () => {
    for (const animation of running.current) animation.cancel();
    running.current.clear();
  };
  useLayoutEffect(() => {
    const preference=matchMedia(reduce);
    const stop=()=>{ if(preference.matches) cancel(); };
    preference.addEventListener('change',stop);
    return () => { preference.removeEventListener('change',stop); cancel(); };
  },[]);
  useLayoutEffect(() => {
    const el=root.current;
    const wasPending=pending.current;
    pending.current=busy && visible && !arriving ? turnId : undefined;
    if (!el || !visible || !firstId || matchMedia(reduce).matches) {
      origin.current=null; queued.current=null; cancel(); return;
    }
    if (origin.current && arriving) startGlide(el,origin.current,play);
    origin.current=null;
    if (arriving) return; // Only the face's real landing reveals this turn.
    const latest=el.querySelector('.ask-cova-exchange:last-child');
    if (queued.current!==null && latest?.getAttribute('data-turn')===String(queued.current)) {
      if (queued.current===firstId) play(el.querySelector('.ask-thread-head h2'),[
        {opacity:0,transform:translate(-6,0)}, {opacity:1,transform:'none'}
      ],{duration:300,easing:ease});
      play(latest.querySelector('.ask-cova-question'),[
        {opacity:0,transform:'translateY(22px) scale(.965)'}, {opacity:1,transform:'none'}
      ],{duration:325,easing:ease});
      queued.current=null;
    }
    if (busy && turnId!==wasPending) {
      play(el.querySelector('.ask-cova-typing'),[
        {opacity:.48,transform:'translateY(7px) scale(.92)'},{opacity:1,transform:'none'}
      ],{duration:295,easing:ease});
    }
    if (turnId!==undefined && wasPending===turnId && answered) {
      const reply=el.querySelector(`[data-cova-reply="${turnId}"]`);
      if (!reply) return;
      // Unfold from the exact typing footprint; never reflow the real text.
      play(reply,[
        {clipPath:'inset(0 calc(100% - 64px) calc(100% - 40px) 0 round 20px 20px 20px 6px)'},
        {clipPath:'inset(0 0 0 0 round 22px 22px 22px 7px)'}
      ],{duration:265,easing:'cubic-bezier(.22,.82,.21,1)'});
      for (const part of reply.children) play(part,[
        {opacity:0,transform:translate(0,5)},{opacity:1,transform:'none'}
      ],{duration:210,delay:part.classList.contains('ask-cova-actions')?145:92,fill:'backwards',easing:ease});
    }
  },[visible,firstId,arriving,turnId,answered,busy]);
  function prepare(id:number, first:boolean) {
    const el=root.current;
    if (!visible || !el || matchMedia(reduce).matches) return;
    queued.current=id;
    if (first) origin.current=measure(el);
  }
  return {root,prepare};
}