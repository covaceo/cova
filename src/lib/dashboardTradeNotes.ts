import { tradeAccountKey } from "./tradovateHistory";
import type { Trade } from "./risk";
import { isImportPrincipalCurrent, type ImportPrincipal } from "./importGuard";

/** A provider ID can recur in a sibling account, or even be duplicated within the current ledger. */
export function findDashboardTrade(trades: readonly Trade[], id: string, account: string) {
  const matches = trades.filter(t => t.id === id && tradeAccountKey(t) === account);
  return matches.length === 1 ? matches[0] : null;
}

/** Notes share the ledger's account boundary, never the broker transport. */
export function saveDashboardTradeNote(trades: Trade[], id: string, notes: string, openedBy: ImportPrincipal | null, current: ImportPrincipal | null, account: string): Trade[] | null {
  if (!isImportPrincipalCurrent(openedBy, current)) return null;
  const target = findDashboardTrade(trades,id,account);
  if (!target) return null;
  return trades.map(trade => trade === target ? { ...trade, notes } : trade);
}
