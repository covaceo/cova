import { ASK_COVA_QUESTIONS } from './askCova';
import { canonicalAskCovaData, freezeData } from './askCovaData';
import type { AskCovaQuery, AskCovaQueryPlan, AskCovaQueryResult } from './askCovaQuery';
import type { AskCovaQueryAnswer } from './askCovaQueryAnswer';

const label = (text: string) => text.trim().toLowerCase().replace(/\?$/, '');
export function askCovaStarterId(message: string) {
  const key = label(message);
  return ASK_COVA_QUESTIONS.find(question => label(question.label) === key)?.id;
}

export const drawdownQuery = freezeData<AskCovaQuery>({
  id: 'explain_drawdown', op: 'sequence', source: 'trades', where: [], metric: 'reported_drawdown',
  order: 'verified_close', mode: 'complete', limit: 1,
});

// The calculation-only response is never authority for a custom or filtered question.
export function isDrawdownStarterPlan(message: string, plan: AskCovaQueryPlan) {
  return askCovaStarterId(message) === drawdownQuery.id && plan.decision.kind === 'query'
    && canonicalAskCovaData(plan.decision.queries) === canonicalAskCovaData([drawdownQuery]);
}

const limitations: Record<string, string> = {
  empty_population: 'There are no saved trades for this account and date range.',
  ambiguous_chronology: 'Drawdown needs a clear closing order. Open Show trades to check for missing or identical closing times.',
  unknown_currency: 'Some trades have an unconfirmed currency, so there’s no reliable drawdown amount.',
  mixed_currencies: 'These trades use different currencies. Choose an account with a single currency to check drawdown.',
  invalid_money: 'Some saved P&L amounts can’t be used to calculate drawdown accurately.',
};

// Format only locally reissued facts. The normal renderer checks each reference,
// formats exact cents and currency, and derives Show trades from the same evidence.
export function drawdownCalculation(result: AskCovaQueryResult): AskCovaQueryAnswer | null {
  const observation = result.observations[0];
  if (result.observations.length !== 1 || observation?.query !== drawdownQuery.id) return null;
  const byField = (field: string) => result.cells.find(cell => cell.field === field);
  const decline = byField('reported_drawdown'), peak = byField('drawdown_peak'), trough = byField('drawdown_trough');
  if (!decline || !peak || !trough) return null;
  let text: string;
  if (decline.value === null) {
    const reason = decline.unavailableReason;
    if (!reason || !Object.prototype.hasOwnProperty.call(limitations, reason)) return null;
    text = limitations[reason];
  } else {
    const amount = '{{f:' + decline.id + '}}' + (decline.basis === 'gross, before fees' ? ' before fees' : '');
    text = observation.predicates.includes('no_decline')
      ? 'Your drawdown was ' + amount + '. Cumulative P&L never fell after a trade closed.'
      : 'Your largest drawdown was ' + amount + '. Cumulative P&L fell from {{f:' + peak.id + '}} to {{f:' + trough.id + '}}.';
  }
  return { version: 'ask-cova-answer-v2', paragraphs: [{ text, evidence: [observation.id] }], detail: [] };
}
