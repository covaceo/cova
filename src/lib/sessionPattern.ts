import type { analyze, Trade } from "./risk";
import { tradeAccountKey } from "./tradovateHistory";

type Review = Pick<ReturnType<typeof analyze>,"trades"|"ruleStatuses"|"entryGroups">;
const clock=(row:Trade,field:"openedAt"|"closedAt")=>{
  const s=row.source;
  if(s?.provider!=="Tradovate"||s.timeZone!=="UTC"||!s[field])return NaN;
  return Date.parse(s[field]!);
};

// A sequence claim requires identified single entries, unambiguous timestamps
// and no overlapping positions. CSV file order alone cannot establish it.
export function sessionPattern({trades,ruleStatuses,entryGroups}:Review) {
  if(!trades.length)return null;
  const limit=ruleStatuses.find(s=>s.rule.metric==="maxContracts"&&s.rule.enabled)?.rule.limit;
  const byId=new Set(entryGroups.filter(g=>g.entryIdentified&&g.rows.length===1).map(g=>g.rows[0]));
  const points=trades.map((trade,index)=>({trade,index,start:clock(trade,"openedAt"),end:clock(trade,"closedAt")}));
  const ordered=points.every((p,i)=>
    byId.has(p.trade)&&Number.isFinite(p.start)&&Number.isFinite(p.end)&&p.start<p.end&&
    (!i||points[i-1].end<p.start));
  const losses=ordered?points.flatMap((point,i)=>{
    const next=points[i+1];
    if(!next||point.trade.pnl>=0||point.trade.date!==next.trade.date||
       tradeAccountKey(point.trade)!==tradeAccountKey(next.trade)||point.trade.market!==next.trade.market)return [];
    return [{loss:point,next,gap:next.start-point.end}];
  }):[];
  const peak=points.reduce((a,b)=>b.trade.contracts>=a.trade.contracts?b:a);
  const over=limit===undefined?[]:points.filter(p=>p.trade.contracts>limit);
  const pair=losses.find(({loss,next})=>next.trade.contracts>loss.trade.contracts)??losses[0];
  const focus=pair?.next??peak;
  const offset=Math.max(0,Math.min(focus.index-3,points.length-7));
  return {points,ordered,peak,limit,over,pair,losses,focus,shown:points.slice(offset,offset+7)};
}

export function intervalText(ms:number) {
  const seconds=Math.floor(ms/1000);
  if(seconds<60)return "Less than a minute";
  const minutes=Math.floor(seconds/60);
  const duration=minutes<60?minutes+" minute"+(minutes===1?"":"s"):Math.floor(minutes/60)+"h "+minutes%60+"m";
  return (ms%60000===0?"":"about ")+duration;
}

export function sizeText(n:number) {
  return n.toLocaleString("en-US")+" contract"+(n===1?"":"s");
}
