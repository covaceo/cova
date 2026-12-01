import { moneyText } from './journalAccuracy';
import type { analyze } from './risk';

type Analysis = ReturnType<typeof analyze>;
export const COVA_SCORE_NAME = 'Cova Score';
export function covaScoreReading(score: number | null) {
  const available = typeof score === 'number' && Number.isFinite(score);
  return { value: available ? String(score) : '—', label: available ? `${COVA_SCORE_NAME} ${score} out of 100` : `${COVA_SCORE_NAME} unavailable` };
}

type Tone = 'ungraded' | 'negative' | 'watch' | 'positive' | 'neutral';
type Evidence = { status: string; tone: Tone; detail: string };
// Equal sectors are navigation topics. Only the three named score components
// carry model impacts; a separate rule or behavior observation is not a grade.
export function covaScoreTopics(analysis: Analysis) {
  const score = analysis.performanceScore;
  const ungraded = (detail: string): Evidence => ({ status: 'Not graded', tone: 'ungraded', detail });
  const component = (name: string, detail: string): Evidence => {
    const factor = analysis.scoreFactors.find(f => f.label === name);
    if (!factor) return ungraded('No score component is available.');
    return { status: { positive: 'Positive', negative: 'Negative', neutral: 'Neutral' }[factor.impact], tone: factor.impact, detail };
  };
  const observation = (ids: string[], fallback: string): Evidence => {
    const flag = analysis.behaviorFlags.find(f => ids.includes(f.id));
    if (!flag) return ungraded(fallback);
    const status = { critical: 'Needs review', warning: 'Watch', info: 'Observation', positive: 'Positive' }[flag.severity];
    const tone = ({ critical: 'negative', warning: 'watch', info: 'neutral', positive: 'positive' } as const)[flag.severity];
    return { status, tone, detail: `${flag.label}. ${flag.summary} ${flag.evidence[0] ?? ''}`.trim() };
  };
  const size = analysis.ruleStatuses.find(s => s.rule.metric === 'maxContracts' && s.evaluated && s.breached)
    ?? analysis.ruleStatuses.find(s => s.rule.metric === 'maxContracts' && s.evaluated);
  const dollars = (cents: string | null) => cents === null ? 'Unavailable' : moneyText(BigInt(cents));
  const fields: [string, () => Evidence][] = [
    ['Profitability', () => component('P&L balance', `${dollars(score.netCents)} over the recorded days. Basis: ${score.basis}.`)],
    ['Setups & timing', () => observation(['setup-concentration', 'weak-setup', 'stable-setup'], 'No setup or timing assessment is available for this history.')],
    ['Pace & behavior', () => observation(['size-up-after-loss', 'overtrading-session', 'loss-streak'], 'No pace or behavior assessment is available for this history.')],
    ['Consistency', () => component('Daily consistency', `${score.nonzeroDays} recorded ${score.nonzeroDays === 1 ? 'day has' : 'days have'} nonzero P&L. This component compares the direction and size of those results.`)],
    ['Risk & sizing', () => size ? { status: size.breached ? 'Needs review' : 'Within size limit', tone: size.breached ? 'negative' : 'positive', detail: `${size.summary} ${size.evidence[0] ?? ''}`.trim() } : observation(['size-drift', 'r-outlier-loss', 'missing-planned-risk'], 'No sizing assessment is available for this history.')],
    ['Drawdown & recovery', () => component('Drawdown recovery', `${dollars(score.maxDrawdownCents)} largest day-end decline. Intraday and open-position losses are not included.`)],
  ];
  return fields.map(([name, evidence]) => ({ name, ...(score.status === 'unavailable' ? ungraded(score.reason) : evidence()) }));
}
