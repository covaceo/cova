import {askCovaDataAuthority, dataInstant, ASK_COVA_UNAVAILABLE, type AskCovaDataContext} from './askCovaData';
import {validatedSetup, insightGroups, sumAskCovaMoney} from './askCovaInsights';
import {currency,basis} from './askCova';
import {cents} from './journalAccuracy';
import type {Trade} from './risk';
import {queryDecimal, ASK_COVA_QUERY_FIELDS} from './askCovaQueryFields';
export type AskCovaEvidenceSupport={kind:'trade'|'daily_note'|'rules'|'account';recordId:string;accountId:string;field?:string};
export type QueryValue={value:string|boolean|null;reason:string|null;currency:string|null;basis:string|null;ratio?:{n:bigint;d:bigint}};
export type QueryRow={values:Record<string,QueryValue>;support:AskCovaEvidenceSupport[]};
export const value=(v:string|boolean|null,reason:string|null=null,currency:string|null=null,basis:string|null=null):QueryValue=>({value:v,reason:v===null?(reason??'missing'):null,currency,basis});
export function decimalNumber(n:unknown):QueryValue{return typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER&&queryDecimal(String(n))?value(String(n)):value(null,'unsupported_decimal');}
export function instantValue(raw:unknown):QueryValue{if(!dataInstant(raw))return value(null,'missing_or_invalid_timestamp');const fraction=(/\.(\d+)/.exec(raw)?.[1]??'').padEnd(9,'0');const base=raw.replace(/\.\d+(?=Z|[+-]\d\d:\d\d$)/,'');const ms=Date.parse(base),n=BigInt(ms)*1000000n+BigInt(fraction);return {...value(new Date(ms).toISOString().replace(/\.000Z$/,'.'+fraction+'Z')),ratio:{n,d:1n}};}
export function spanValue(open:string,close:string):QueryValue{const a=instantValue(open),b=instantValue(close);if(!a.ratio||!b.ratio||b.ratio.n<=a.ratio.n)return value(null,'missing_or_invalid_pair');const n=b.ratio.n-a.ratio.n,d=60000000000n;return {...value(fixed(n,d,9).replace(/\.?0+$/,'')),ratio:{n,d}};}
export function moneyValue(n:unknown,code:string|null,b:string):QueryValue{try{if(typeof n!=='number'||!Number.isFinite(n))throw Error();const v=cents(n);return code===null?value(null,'unknown_currency',code,b):value(fixed(v,100n,2),null,code,b);}catch{return value(null,'invalid_money',code,b);}}
export function rational(text:string):{n:bigint;d:bigint}{const [whole,fraction='']=text.replace(/^-/,'').split('.');const d=10n**BigInt(fraction.length);return {n:(text.startsWith('-')?-1n:1n)*(BigInt(whole)*d+BigInt(fraction||'0')),d};}
export function fixed(n:bigint,d:bigint,digits:number):string{const sign=n<0n?-1n:1n,a=n<0n?-n:n,scale=10n**BigInt(digits),rounded=(a*scale+d/2n)/d;return `${sign<0n&&rounded!==0n?'-':''}${rounded/scale}${digits?'.'+String(rounded%scale).padStart(digits,'0'):''}`;}
export function compareValues(a:QueryValue,b:QueryValue,numeric=false):number{
 if(a.value===null||b.value===null)return a.value===b.value?0:a.value===null?1:-1;
 if(numeric){const x=a.ratio??rational(String(a.value)),y=b.ratio??rational(String(b.value)),delta=x.n*y.d-y.n*x.d;return delta<0n?-1:delta>0n?1:0;}
 return a.value<b.value?-1:a.value>b.value?1:0;
}
export function askCovaQueryRows(context:AskCovaDataContext):Record<string,QueryRow[]>{
 const a=askCovaDataAuthority(context),records=[...a.records].sort((a,b)=>JSON.stringify([a.kind,a.recordId])<JSON.stringify([b.kind,b.recordId])?-1:1),trades=records.filter(r=>r.kind==='trade');
 const accounts=[...new Set(records.map(r=>r.accountId))].sort(),alias=(id:string)=>'account_'+accounts.indexOf(id);
 const stamp=instantValue;
 const weekday=(day:string)=>value(['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(day+'T00:00:00Z').getUTCDay()]);
 const meta=(r:typeof records[number])=>({record_ref:value('record_'+records.indexOf(r)),account_alias:value(alias(r.accountId)),revision:decimalNumber(r.revision),created_at:stamp(r.createdAt),updated_at:stamp(r.updatedAt)});
 const support=(r:typeof records[number]):AskCovaEvidenceSupport[]=>[{kind:r.kind as AskCovaEvidenceSupport['kind'],recordId:r.recordId,accountId:r.accountId}];
 const clock=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const tables:Record<string,QueryRow[]>={trades:trades.map(r=>{const t=r.payload as unknown as Trade,code=currency(t),b=basis(t),pnl=moneyValue(t.pnl,code,b),s=t.source;
  const open=s?.provider==='Tradovate'?s.openedAt:undefined,close=s?.provider==='Tradovate'?s.closedAt:undefined;
  const openValid=s?.provider==='Tradovate'&&s.timeZone==='UTC'&&dataInstant(open),closeValid=s?.provider==='Tradovate'&&s.timeZone==='UTC'&&dataInstant(close)&&new Date(close).toISOString().slice(0,10)===t.date.slice(0,10);
  const parts=openValid?clock.formatToParts(new Date(open)):[],minutes=parts.length?Number(parts.find(p=>p.type==='hour')!.value)*60+Number(parts.find(p=>p.type==='minute')!.value):null;
  const riskAvailable=t.risk>0&&t.riskStatus!=='missing';
  return {support:support(r),values:{...meta(r),date:value(t.date.slice(0,10)),recorded_date_text:value(t.date),recorded_weekday:weekday(t.date.slice(0,10)),market:value(t.market),side:value(t.side),contracts:decimalNumber(t.contracts),entry_price:decimalNumber(t.entry),exit_price:decimalNumber(t.exit),reported_pnl:pnl,currency:value(code,'unsupported_currency'),pnl_basis:value(b),outcome:pnl.value===null?value(null,'invalid_money'):value(t.pnl>0?'win':t.pnl<0?'loss':'breakeven'),planned_risk:riskAvailable?moneyValue(t.risk,code,'self-reported planned risk'):value(null,'risk_unavailable',code,'self-reported planned risk'),risk_value:moneyValue(t.risk,code,'stored risk value; zero does not establish planned risk'),risk_status:value(t.riskStatus??null,'legacy_risk_provenance'),risk_available:value(riskAvailable),setup_text:value(t.setup),analytic_setup:value(validatedSetup(t),'invalid_or_placeholder_setup'),note_text:value(t.notes),has_note:value(!!t.notes.trim()),source_provider:value(s?.provider??(t.manual?'Manual':'unattributed')),source_currency:value(s?.provider==='Rithmic'?s.currency:t.manual?.currency??null),source_pnl_basis:value(s?.provider==='Tradovate'?s.pnlBasis??null:t.manual?.pnlBasis??null),source_time_zone:value(s?.provider==='Tradovate'?s.timeZone??null:null),opened_at:openValid?stamp(open):value(null,'missing_or_invalid_timestamp'),closed_at:closeValid?stamp(close):value(null,'missing_or_invalid_timestamp'),opened_at_text:value(open??null),closed_at_text:value(close??null),entry_clock_ny:minutes===null?value(null):decimalNumber(minutes),source_span_minutes:openValid&&closeValid?spanValue(open,close):value(null,'missing_or_invalid_pair')}};
 }),daily_notes:records.filter(r=>r.kind==='daily_note').map(r=>{const p=r.payload,linked=trades.find(t=>t.recordId===p.tradeId&&t.accountId===r.accountId);return {support:support(r),values:{...meta(r),date:value(p.date as string),note_text:value(p.note as string),has_note:value(!!String(p.note).trim()),linked_trade_ref:linked?value('record_'+records.indexOf(linked)):value(null,p.tradeId===null?'not_linked':'outside_scope_or_missing'),link_status:value(p.tradeId===null?'not_linked':linked?'in_scope':'outside_scope_or_missing')}};}),
 rules:records.filter(r=>r.kind==='rules').flatMap(r=>(r.payload.rules as any[]).map((p,i)=>({support:[{...support(r)[0],field:p.id}],values:{...meta(r),rule_ref:value('rule_'+i),rule_name:value(p.name),rule_metric:value(p.metric),rule_limit:decimalNumber(p.limit),rule_enabled:value(p.enabled),rule_severity:value(p.severity),rule_scope:value('owner_global_current_not_historical')}}))),
 accounts:records.filter(r=>r.kind==='account').map(r=>({support:support(r),values:{...meta(r),account_name:value(r.payload.name as string),source_provider:value(r.accountId.startsWith('Tradovate:')?'Tradovate':r.accountId.startsWith('Rithmic:')?'Rithmic':'Manual')}})),
 capabilities:Object.entries(ASK_COVA_UNAVAILABLE).map(([capability,reason])=>({support:[],values:{capability:value(capability),status:value('unavailable'),reason:value(reason)}}))};
 // Fail closed on recognizable credential material; this is not a perfect secret detector.
 for(const [source,rows] of Object.entries(tables))for(const row of rows)for(const [field,v] of Object.entries(row.values))if(ASK_COVA_QUERY_FIELDS[source][field]?.untrusted&&typeof v.value==='string'&&sensitiveAskCovaText(v.value))row.values[field]=value(null,'sensitive_text_withheld');
 const byId=new Map(tables.trades.map(r=>[r.support[0].recordId,r]));
 const completeGroups=insightGroups(a.snapshot.workspaceRecords.filter(r=>r.kind==='trade'&&!r.deletedAt&&(context.scope.account==='all'||r.accountId===context.scope.account)).map(r=>r.payload as unknown as Trade));
 const boundary=new Set<string>();for(const g of completeGroups)if(g.rows.some(r=>!byId.has(r.id)))for(const r of g.rows)boundary.add(r.id);
 tables.journal_groups=insightGroups(trades.map(r=>r.payload as unknown as Trade)).sort((a,b)=>a.rows.map(r=>r.id).sort().join('|')<b.rows.map(r=>r.id).sort().join('|')?-1:1).map((g,i)=>{
  const members=g.rows.map(r=>byId.get(r.id)!);const homogeneous=(field:string)=>{const vals=members.map(r=>r.values[field]??value(null));return vals.every(v=>v.value===vals[0].value)?vals[0]:value(null,'ambiguous_group');};
  const v:Record<string,QueryValue>={record_ref:value('group_'+i),record_count:value(String(members.length)),boundary_censored:value(g.rows.some(r=>boundary.has(r.id)))};
  for(const f of ['account_alias','date','recorded_weekday','market','side','currency','pnl_basis','setup_text','analytic_setup','source_provider'])v[f]=homogeneous(f);
  try{const total=sumAskCovaMoney(g.rows.map(r=>r.pnl));v.reported_pnl=value(fixed(total,100n,2),null,v.currency.value as string|null,v.pnl_basis.value as string|null);v.outcome=value(total>0n?'win':total<0n?'loss':'breakeven');}catch{v.reported_pnl=value(null,'invalid_money',v.currency.value as string|null,v.pnl_basis.value as string|null);v.outcome=value(null,'invalid_money');}
  if(v.pnl_basis.value===null)v.reported_pnl=value(null,'ambiguous_group');
  else if(v.currency.value===null)v.reported_pnl=value(null,'unknown_currency',null,v.pnl_basis.value as string);
  const quantities=members.map(r=>r.values.contracts);if(quantities.every(v=>v.value!==null)){const scale=1000000000n,total=quantities.map(v=>rational(String(v.value))).reduce((s,v)=>s+v.n*(scale/v.d),0n);v.contracts=value(fixed(total,scale,9).replace(/\.?0+$/,''));}else v.contracts=value(null,'incomplete_field');
  return {values:v,support:members.flatMap(r=>r.support)};
 });
 return tables;
}
export function sensitiveAskCovaText(text:string):boolean{return /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----|\b(?:authorization|proxy-authorization)\s*:|\b(?:bearer)\s+[A-Za-z0-9._~+\/-]{8,}|\b(?:api[ _-]?key|access[ _-]?token|refresh[ _-]?token|client[ _-]?secret|password|passwd)\s*[:=]\s*\S+|\bsk-[A-Za-z0-9_-]{16,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/i.test(text);}
