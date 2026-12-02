import type { AskCovaDataSnapshot } from '../lib/askCovaData';
import type { AskCovaEvidenceSupport } from '../lib/askCovaQuery';
import type { RiskRule } from '../lib/risk';

type Entry = { title: string; fields: [string, string][] };
function entry(snapshot: AskCovaDataSnapshot, support: AskCovaEvidenceSupport): Entry[] {
  const record = snapshot.workspaceRecords.find(r => !r.deletedAt && r.kind === support.kind && r.recordId === support.recordId && r.accountId === support.accountId);
  if (support.kind === 'daily_note' && record) return [{ title: 'Daily note', fields: [
    ['Recorded date', String(record.payload.date)], ['Saved note', String(record.payload.note)],
    ['Linked trade', record.payload.tradeId === null ? 'No linked trade' : 'Saved trade link; not proof of a trade outcome'],
  ] }];
  if (support.kind === 'rules' && record) return (record.payload.rules as RiskRule[])
    .filter(rule => !support.field || rule.id === support.field).map(rule => ({ title: 'Current risk rule', fields: [
      ['Rule', rule.name], ['Measure', rule.metric], ['Limit', String(rule.limit)],
      ['Enabled', rule.enabled ? 'Yes' : 'No'], ['Severity', rule.severity],
      ['Scope', 'Owner-wide current configuration, not historical compliance'],
    ] }));
  if (support.kind === 'account' && record) return [{ title: 'Saved account', fields: [['Account name', String(record.payload.name)]] }];
  return [];
}
/** Captured, locally replayed support only. All saved text is a React text child. */
export function AskCovaDataEvidence({ snapshot, supports }: { snapshot: AskCovaDataSnapshot; supports: readonly AskCovaEvidenceSupport[] }) {
  const entries = supports.flatMap(support => entry(snapshot, support));
  return <div className="ask-cova-reply" data-cova-evidence aria-label="Saved data behind this answer">
    {entries.map((item, index) => <div key={index}><h3>{item.title}</h3><dl>{item.fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></div>)}
  </div>;
}
