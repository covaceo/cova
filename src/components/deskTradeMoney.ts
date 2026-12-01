import { cents, moneyText, type journalSummary } from '../lib/journalAccuracy';

export type DeskObservation = { label: string; value: number; deltaCents: number; cumulativeCents: number; rowId?: string };
export function signedCents(value: number | bigint) {
  return (value > 0 ? '+' : '') + moneyText(BigInt(value));
}

/** journalSummary has checked every row, running sum and gross subtotal in
 * this exact order. Keep minor units and identity alongside plot coordinates. */
export function deskTradeMoney({money, rows}: ReturnType<typeof journalSummary>) {
  if (money.status !== 'available') return money;
  let running = 0, high = 0, maxDrawdownCents = 0, atPeak = 0;
  const points: DeskObservation[] = [{label:'Start',value:0,deltaCents:0,cumulativeCents:0}];
  for (const row of rows) {
    const deltaCents = Number(cents(row.pnl));
    running += deltaCents;
    high = Math.max(high, running);
    if (running === high) atPeak++;
    maxDrawdownCents = Math.max(maxDrawdownCents, high - running);
    points.push({label:row.date, value:running / 100, deltaCents, cumulativeCents:running, rowId:row.id});
  }
  return {...money, points, atPeak, maxDrawdownCents};
}
export type DeskTradeMoney = ReturnType<typeof deskTradeMoney>;
