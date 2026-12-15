import { describe, expect, test } from 'bun:test';
import { healthModel } from './health.ts';
import type { HealthFacts } from './health-data.ts';

describe('the Health room (VAN-5048 point 4)', () => {
  test('the index says how far it is from the database, and the stores their growth', () => {
    const facts: HealthFacts = {
      lanes: [{ name: 'rest', kinds: ['render', '*'], slots: 2, due: 40, waitSeconds: 400 }],
      workers: [],
      lost: [],
      failed: [],
      retrying: 0,
      index: { target: 'search', parity: [{ collection: 'documents', vantage: 1000, ledger: 1000, held: 1000, checkedAt: new Date() }, { collection: 'work', vantage: 1000, ledger: 990, held: 980, checkedAt: new Date() }], waiting: 3, failing: 1 },
    };
    const census = { day: '2026-12-10', database: 2 * 1024 ** 3, databaseWeekAgo: 1024 ** 3, store: { used: 95, size: 100 }, named: 1024 } as unknown as Parameters<typeof healthModel>[1];
    const m = healthModel(facts, census, 'UTC');
    expect([m.lanes[0]?.kinds, m.lanes[0]?.tone]).toEqual(['render, and every other kind', 'bad']);
    expect(m.index?.rows.map((r) => [r.says, r.tone])).toEqual([
      ['In step', 'ok'],
      ['20 missing', 'bad'],
    ]);
    expect([m.stores?.files?.share, m.stores?.files?.tone]).toEqual([95, 'bad']);
  });
});
