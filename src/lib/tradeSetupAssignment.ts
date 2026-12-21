import type { RiskRule, Trade } from './risk';

import { reviewTradeAccount } from './tradeReviewStore';
import { tradeAccountKey } from './tradovateHistory';

type Ledger = { trades: Trade[]; rules: RiskRule[]; tradeAccount: string };
type Scope = {
  owner: string; key: string; account: string; id: string;
  current: () => boolean; ledger: () => Ledger; publish: (trades: Trade[]) => void;
};
const changed = () => Error('The trade or workspace changed. Reopen the review before assigning a setup.');

// This is a ledger edit, not a review write or a library rename. Account mode
// uses the existing workspace synchronizer after the browser commit is verified.
export async function assignTradeSetup(scope: Scope, expected: string, name: string): Promise<void> {
  if (!scope.current()) throw changed();
  if (!scope.owner || scope.key !== 'cova-react-risk-os-v2:' + encodeURIComponent(scope.owner.trim().toLowerCase()) ||
      !scope.account || typeof expected !== 'string') throw changed();
  if (typeof name !== 'string' || !name || name !== name.trim() || name.length > 120 || /[\u0000\uD800-\uDFFF]/u.test(name)) {
    throw Error('Choose a valid setup name.');
  }
  if (!navigator.locks) throw Error('This browser cannot safely coordinate workspace edits.');
  await navigator.locks.request('cova-workspace:' + scope.owner, { mode: 'exclusive', ifAvailable: true }, lock => {
    if (!lock) throw Error('Another tab is saving this workspace. Retry after it finishes.');
    commit(scope, expected, name);
  });
}

function commit(scope: Scope, expected: string, name: string) {
  if (!scope.current()) throw changed();
  const mounted = scope.ledger();
  if (reviewTradeAccount(mounted.trades, scope.id, tradeAccountKey) !== scope.account) throw changed();
  const index = mounted.trades.findIndex(t => t.id === scope.id);
  if (mounted.trades[index].setup !== expected) throw changed();
  const raw = localStorage.getItem(scope.key);
  if (!raw) throw changed();
  const saved = JSON.parse(raw);
  // Never rebase a stale mounted workspace onto another tab’s snapshot. That
  // would feed foreign changes into this tab’s sync baseline. Fail closed.
  if (JSON.stringify(saved.trades) !== JSON.stringify(mounted.trades) ||
      JSON.stringify(saved.rules) !== JSON.stringify(mounted.rules) || saved.tradeAccount !== mounted.tradeAccount) throw changed();
  const next = mounted.trades.slice();
  next[index] = { ...next[index], setup: name };
  const serialized = JSON.stringify({ ...saved, trades: next });
  const stillMounted = () => {
    const now = scope.ledger();
    return scope.current() && now.trades === mounted.trades && now.trades[index]?.setup === expected &&
      now.rules === mounted.rules && now.tradeAccount === mounted.tradeAccount;
  };
  if (!stillMounted() || localStorage.getItem(scope.key) !== raw) throw changed();
  // Assigning a label must not evict fee confirmations or import receipts to make room.
  try { localStorage.setItem(scope.key, serialized); }
  catch { throw Error('Setup assignment was not saved. Check browser storage before retrying.'); }
  if (!stillMounted() || localStorage.getItem(scope.key) !== serialized) throw changed();
  scope.publish(next);
}
