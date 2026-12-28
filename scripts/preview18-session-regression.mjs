import assert from 'node:assert/strict';
import test from 'node:test';
import load from './helpers/load-ts.cjs';
const {analyze,defaultRules}=load('src/lib/risk.ts');
const {sessionPattern,intervalText}=load('src/lib/sessionPattern.ts');
const rules=defaultRules.map(rule=>rule.metric==='maxContracts'?{...rule,limit:2}:rule);

function row(id,start,end,contracts,pnl,accountId='71',market='MNQ',date='2026-10-01') {
  return {
    date,market,contracts,pnl,id:'tradovate-'+accountId+':'+id+':'+(id+1),side:'Long',
    risk:0,riskStatus:'missing',notes:'',setup:'Breakout',entry:21000,exit:21000+pnl/(2*contracts),
    source:{provider:'Tradovate',timeZone:'UTC',pnlBasis:'gross_before_fees',accountId,
      openedAt:date+'T'+start+':00.000Z',closedAt:date+'T'+end+':00.000Z'},
  };
}
const a=row(101,'09:45','09:58',1,-60),b=row(103,'10:04','10:24',3,270);
const result=(rows,limits=rules)=>sessionPattern(analyze(rows,limits));

test('a single verified loss and next entry show a six-minute gap and actual size breach',()=>{
  const r=result([b,a]);
  assert.ok(r.ordered);
  assert.equal(r.pair.gap,360000);
  assert.equal(intervalText(r.pair.gap),'6 minutes');
  assert.equal(r.focus.trade.id,b.id);
  assert.deepEqual(r.over.map(p=>p.trade.id),[b.id]);
  assert.equal(r.limit,2);
  assert.equal(r.peak.trade.contracts,3);
});
test('no cross-account, cross-instrument, cross-day or overlapping loss sequence',()=>{
  for(const next of [
    row(105,'10:00','10:08',3,250,'72'),
    row(107,'10:00','10:08',3,250,'71','ES'),
    row(109,'10:00','10:08',3,250,'71','MNQ','2026-10-02'),
    row(111,'09:56','10:01',3,200),
    row(113,'09:58','10:01',3,200),
  ]) assert.equal(result([a,next]).pair,undefined);
});
test('missing timestamps and single entries split across closes give row observations only',()=>{
  const split=row(105,'09:45','09:59',1,-10);
  split.id='tradovate-71:101:106';
  for(const rows of [[a,split,b],[{...a,source:undefined},b],[a,{...b,source:{...b.source,openedAt:null}}]]){
    const r=result(rows);
    assert.equal(r.ordered,false);
    assert.equal(r.losses.length,0);
    assert.equal(r.pair,undefined);
    assert.equal(r.points.length,rows.length);
  }
});
test('empty and all-winning sessions never assert a loss or an inactive size limit',()=>{
  assert.equal(result([]),null);
  const wins=result([{...a,pnl:60},b],rules.map(r=>({...r,enabled:false})));
  assert.equal(wins.losses.length,0);
  assert.equal(wins.limit,undefined);
  assert.deepEqual(wins.over,[]);
  assert.equal(intervalText(45000),'Less than a minute');
});
test('large histories use a bounded chart with the real largest row in view',()=>{
  const rows=Array.from({length:180},(_,i)=>({...a,source:undefined,id:'row-'+i,contracts:i===48?5:1}));
  const r=result(rows);
  assert.equal(r.shown.length,7);
  assert.equal(r.peak.index,48);
  assert.ok(r.shown.includes(r.peak));
  assert.equal(r.over.length,1);
});
