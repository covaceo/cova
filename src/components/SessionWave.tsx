import { memo, useMemo } from "react";

export const SessionWave=memo(function SessionWave({seed=2,count=56}:{seed?:number;count?:number}) {
  const paths=useMemo(()=>Array.from({length:count},(_,i)=>{
    const a=i/count;
    const d=Array.from({length:90},(_,j)=>{
      const v=j/89;
      const z=13*Math.sin(v*24+a*4+seed)+6*Math.cos(v*28+a*2+seed*1.4)+18*Math.cos(v*12-a*2-seed);
      const y=102+(i-count/2)*2.1+z*1.6+21*Math.cos(v*7+seed)+18*Math.sin(v*14+a*3);
      return (j?" L":"M")+(800*v).toFixed(1)+","+y.toFixed(1);
    });
    return <path key={i} d={d.join("")} opacity={.08+.38*Math.pow(Math.sin(a*Math.PI),1.35)}/>;
  }),[seed,count]);
  return <svg viewBox="0 0 800 220" preserveAspectRatio="none" className="waves" aria-hidden="true">{paths}</svg>;
});
