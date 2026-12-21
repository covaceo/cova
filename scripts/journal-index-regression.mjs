import assert from 'node:assert/strict';
import test from 'node:test';
import load from './helpers/load-ts.cjs';
const { listDailyJournalEntries } = load('src/lib/journalNavigation.ts');

test('session history uses a single scoped snapshot, including older notes, without a read per day', () => {
  const notes = {
    '2026-01-01': 'First day',
    '2026-01-02': { note: '', tradeId: 't' },
    invalid: 'skip',
  };
  const local = 'cova-daily-journal-v1:local:member';
  const aux = 'cova-workspace-aux-v1:member';
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    for (const synced of [false, true]) {
      const calls = [];
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: {
          getItem(k) {
            calls.push(k);
            if (k === aux && synced)
              return JSON.stringify({
                version: 1,
                notes: { local: notes, other: { '2026-02-02': { note: 'not ours' } } },
                names: {},
                cash: {},
              });
            return k === local ? JSON.stringify(notes) : null;
          },
        },
      });
      assert.deepEqual(listDailyJournalEntries('member', 'local'), [
        { date: '2026-01-02', note: '', tradeId: 't' },
        { date: '2026-01-01', note: 'First day', tradeId: null },
      ]);
      assert.deepEqual(calls, synced ? [aux] : [aux, local]);
    }
  } finally {
    if (prior) Object.defineProperty(globalThis, 'localStorage', prior);
    else delete globalThis.localStorage;
  }
});
