import type { buildEquityGeometry } from '../lib/dashboardPresentation';

type Geometry = ReturnType<typeof buildEquityGeometry>;
/** Show a companion only if every observation fits the actual P&L axis. Its
 * control points are projected from the running line, so won minus lost is
 * still the running result between closes (not just on the dots). */
export function deskCurveSeries(chart: Geometry, points: readonly {deltaCents?: number}[]) {
  if(chart.points.length<2 || chart.points[0].label!=='Start' || chart.points[0].value!==0) return [];
  if(points.length !== chart.points.length || points.some(p=>!Number.isSafeInteger(p.deltaCents))) return [];
  let won=0,lost=0;
  const totals=points.map(p=>{const delta=p.deltaCents!;
    won+=Math.max(0,delta);lost+=Math.max(0,-delta);return {won:won/100,lost:lost/100};});
  if(!Number.isSafeInteger(won)||!Number.isSafeInteger(lost)) return [];
  const intervals=chart.line.match(/[CL][^CLM]+/g)??[];
  if(intervals.length!==totals.length-1)return [];
  const scale=(chart.height-chart.bottom-chart.top)/(chart.max-chart.min);
  return (['won','lost'] as const).flatMap(key=>{
    if(totals.some(p=>p[key]>chart.max))return [];
    let line=`M${chart.left},${chart.zeroY}`;
    intervals.forEach((command,i)=>{
      const a=chart.points[i],b=chart.points[i+1],start=chart.zeroY-totals[i][key]*scale,end=chart.zeroY-totals[i+1][key]*scale;
      if(command[0]==='L'){line+=` L${b.x},${end}`;return;}
      const [x1,y1,x2,y2]=command.slice(1).trim().split(/[ ,]+/).map(Number);
      const ratio=b.y===a.y?0:(end-start)/(b.y-a.y);
      line+=` C${x1},${start+(y1-a.y)*ratio} ${x2},${start+(y2-a.y)*ratio} ${b.x},${end}`;
    });
    const last=chart.points[chart.points.length-1];
    return [{key,line,area:`${line} L${last.x},${chart.zeroY} L${chart.left},${chart.zeroY} Z`}];
  });
}
