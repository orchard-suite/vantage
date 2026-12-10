import { describe, expect, test } from 'bun:test';
import { pageModel, testApp } from '../testing.ts';
import { randomId } from '../crypto.ts';
import { healthModel } from './health.ts';
import type { HealthFacts } from './health-data.ts';

describe('the Health room (VAN-5048 point 4)', () => {
  test('shows the lanes, a lost lease, and failed jobs with their newest error; Load sends here; Reindex needs an index', async () => {
    const t = await testApp();
    const admin = await t.bearer('admin', { admin: true });
    const org = admin.principal.orgId;
    const job = (kind: string, error: string, minutesAgo: number) =>
      t.ctx.db.query("insert into job_history (id, org_id, kind, state, last_error, updated_at) values ($1, $2, $3, 'failed', $4, now() - ($5 || ' minutes')::interval)", [randomId(), org, kind, error, String(minutesAgo)]);
    await job('publication-run', 'the target refused: 401', 30);
    await job('publication-run', 'the target refused: 403', 5);
    await job('render', 'lease expired on worker w-9', 10);
    const h = (await pageModel(t, '/admin/health', admin.headers, 'admin-health')).view.health;
    expect(h.lanes.map((l) => [l.name, l.kinds])).toEqual([['all', 'every kind']]);
    expect(h.failed.map((f) => [f.kind, f.n, f.error])).toEqual([
      ['publication-run', 2, 'the target refused: 403'],
      ['render', 1, 'lease expired on worker w-9'],
    ]);
    expect(h.lost.map((l) => [l.worker, l.n])).toEqual([['w-9', 1]]);
    expect(h.index).toBeUndefined();
    const old = await t.app.request('/admin/load?hours=168', { headers: admin.headers });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/admin/health?hours=168']);
    expect((await t.app.request('/api/v1/admin/index/reconcile', { method: 'POST', headers: admin.headers })).status).toBe(409);
  });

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
    expect(m.index?.feed).toBe('3 changes wait to be pushed, 1 after a failed push');
    expect(m.index?.last).toBe('No pass has counted yet.');
    expect(m.stores?.database.growth).toBe('+1.0 GB since a week ago (+100%)');
    expect([m.stores?.files?.share, m.stores?.files?.tone]).toEqual([95, 'bad']);
  });
});
