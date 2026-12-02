import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import ts from 'typescript';
import load from './helpers/load-ts.cjs';
import {restorePerformanceScoreSource as restore} from './helpers/approved-performance-score.mjs';
const approved=JSON.parse(readFileSync(new URL('./fixtures/performance-score-approved.json',import.meta.url),'utf8'));
const sha=s=>createHash('sha256').update(s.replaceAll('\r\n','\n')).digest('hex');
const current=load('src/lib/risk.ts');
const source=readFileSync('src/lib/risk.ts','utf8');
const before={exports:{}};
new Function('module','exports',ts.transpileModule(restore('src/lib/risk.ts',source),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(before,before.exports);

test('only declared score seams change; original monetary/rule/owner calculations stay exact',()=>{
 assert.equal(sha(restore('src/lib/risk.ts',source)),approved['src/lib/risk.ts'].sha256,'src/lib/risk.ts');
 for(const[from,to]of [['sum + trade.pnl','sum + trade.pnl + 1'],['if (existingAccount !== incomingAccount)','if (false)'],['policy.balance','policy.recovery']]){
  assert(source.includes(from),'mutation target exists');const altered=source.replace(from,to);
  assert.throws(()=>assert.equal(sha(restore('src/lib/risk.ts',altered)),approved['src/lib/risk.ts'].sha256),'Unrelated accounting, account or formula changes cannot hide in the adapter');
 }
});
test('all non-score analytics and limits equal the pre-change engine across deterministic histories',()=>{
 const omit=new Set(['score','performanceScore','scoreFactors','evidenceQuality','nextSessionBrief']);
 const withoutCopy=v=>Array.isArray(v)?v.map(withoutCopy):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).filter(([k])=>!['label','summary','headline','watchlist','guardrails','evidence','caveats','reason'].includes(k)).map(([k,x])=>[k,withoutCopy(x)])):v;
 const project=a=>withoutCopy(Object.fromEntries(Object.entries(a).filter(([k])=>!omit.has(k))));
 let seed=173;
 for(let k=0;k<100;k++){
  const rows=Array.from({length:k%37},(_,i)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return {...current.sampleTrades[i%current.sampleTrades.length],id:`manual-qa-${i}`,date:new Date(Date.UTC(2026,0,1+Math.floor(i/3))).toISOString().slice(0,10),pnl:(seed%200001-100000)/100,manual:{accountKey:'local',currency:'USD',pnlBasis:'reported_net'}};});
  for(const rules of [current.defaultRules,[]]){
   const held=structuredClone(rows);const a=current.analyze(rows,rules),b=before.exports.analyze(rows,rules);
   assert.deepEqual(project(a),project(b));assert.deepEqual(rows,held);
   assert.equal(a.score,current.calculatePerformanceScore(rows).score);
   if(b.nextSessionBrief.status==='locked')assert.equal(a.nextSessionBrief.status,'locked','Critical warnings must survive');
  }
 }
});
test('retained Rules and Insights logic remains byte-exact after removing the Passport CTA',()=>{
 // launch-seven: RulesEngine, Coach (minus its share footer), and friendlyRuleMetric.
 const sections=readFileSync('src/components/WorkspaceSections.tsx','utf8');
 const start=sections.indexOf('export function RulesEngine(');
 assert.notEqual(start,-1);assert.equal(sha(sections.slice(start)),'08f0cf70c9cb75b8d991b29e67231b28687fb0e4ebe04455b64acbaef2c7b63f');
});
test('workspace analysis exposes the measured score, never zero for unavailable history',()=>{
 for(const [rows,available] of [[[],false],[current.sampleTrades,true],[current.sampleTrades.map(t=>({...t,id:'untyped-'+t.id})),false]]){
  const a=current.analyze(rows,[]), calculated=current.calculatePerformanceScore(rows);
  assert.equal(calculated.status,available?'available':'unavailable');
  assert.equal(a.score,calculated.score);assert.equal(a.performanceScore.score,a.score);
  if(!available)assert.equal(a.score,null);
 }
});
