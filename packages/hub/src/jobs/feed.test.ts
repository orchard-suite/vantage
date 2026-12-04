/** A job's feed (VAN-3115): a run reads its workspace oldest first, each thing once at its latest save, and commits a cursor that never moves back; a job with a cursor is due while its feed is unfinished. */
import { describe, expect, test } from 'bun:test';
import { RUN_HEADER } from '@vantage/mcp';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { installById } from './install.ts';
import { check, fireInstall } from './fire.ts';
import { feedBehind } from './feed.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { writeDay } from '../journal/store.ts';

interface Pulled {
  readonly from: string;
  readonly behind: number;
  readonly entries: { readonly kind: string; readonly address: string; readonly token: string }[];
  readonly more?: string;
}

describe("a job's feed", () => {
  test('a run reads its person\'s space in order, commits, and is due until it has read to the end', async () => {
    const { t, ada, bob, cy } = await seeded();
    const home = await workspaceAt(t.ctx, bob.principal, '~', 'author');
    const coach = await installJob(t.ctx, ada.principal, { workspace: home.slug, template: 'goal-coach', people: ['bob@example.com'] });
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    const install = (await installById(t.ctx.db, ada.principal.orgId, coach.id))!;
    // Three days, written in order; the first is saved again later.
    const save = async (day: string, text: string): Promise<void> => {
      const was = await t.ctx.db.query<{ revision: string }>('select revision from journal_days where workspace_id = $1 and day = $2', [home.id, day]);
      expect((await writeDay(t.ctx, bob.principal, home, day, text, { revision: was[0]?.revision, surface: 'browser' })).status).toBe('saved');
    };
    await save('2026-11-01', '# One');
    await save('2026-11-02', '# Two');
    await save('2026-11-03', '# Three');
    expect(await feedBehind(t.ctx.db, install, bob.principal.userId)).toBeUndefined();

    const fired = await fireInstall(t.ctx, install, bob.principal.userId, { hand: bob.principal.userId });
    const run = fired.run!;
    const feed = async (who: { headers: Record<string, string> }, init: RequestInit & { path?: string } = {}) => t.json(init.path ?? '/api/v1/feed', { ...init, headers: { ...who.headers, [RUN_HEADER]: run, 'content-type': 'application/json' } });
    const days = (b: Pulled): string[] => b.entries.map((e) => e.address);

    // Only the run's own person reads it, and only under a run the hub fired.
    expect((await t.json('/api/v1/feed', { headers: bob.headers })).status).toBe(403);
    expect((await t.json('/api/v1/feed', { headers: { ...bob.headers, [RUN_HEADER]: 'run-made-up' } })).status).toBe(403);
    expect((await feed(cy)).status).toBe(403);

    // A new job starts at the beginning, oldest first.
    const first = (await feed(bob)).body as unknown as Pulled;
    expect([first.from, first.behind, days(first)]).toEqual(['start', 3, [`${home.slug}/journal/2026-11-01`, `${home.slug}/journal/2026-11-02`, `${home.slug}/journal/2026-11-03`]]);
    expect(first.more).toBeUndefined();

    // Reading ahead moves nothing; committing does.
    const ahead = (await feed(bob, { path: `/api/v1/feed?after=${encodeURIComponent(first.entries[0]!.token)}` })).body as unknown as Pulled;
    expect([ahead.from, ahead.entries.length]).toEqual(['token', 2]);
    const done = await feed(bob, { method: 'POST', body: JSON.stringify({ through: first.entries[1]!.token }) });
    expect(done.body['moved']).toBe(true);
    const next = (await feed(bob)).body as unknown as Pulled;
    expect([next.from, days(next)]).toEqual(['cursor', [`${home.slug}/journal/2026-11-03`]]);

    // A day saved again comes back once, at its latest save; the cursor never moves back.
    await save('2026-11-01', '# One, later');
    expect(days((await feed(bob)).body as unknown as Pulled)).toEqual([`${home.slug}/journal/2026-11-03`, `${home.slug}/journal/2026-11-01`]);
    expect((await feed(bob, { method: 'POST', body: JSON.stringify({ through: first.entries[0]!.token }) })).body['moved']).toBe(false);
    expect((await feed(bob, { method: 'POST', body: JSON.stringify({ through: 'not-a-token' }) })).status).toBe(400);

    // Behind, the job is due at its next time; read to the end, it is not.
    expect(await feedBehind(t.ctx.db, install, bob.principal.userId)).toBe(2);
    const due = await check(t.ctx, { install: install.id, person: bob.principal.userId, schedule: '2026-11-04T02:00' }, ada.principal.orgId);
    expect(due.run).toBeDefined();
    const last = ((await feed(bob)).body as unknown as Pulled).entries.at(-1)!;
    expect((await feed(bob, { method: 'POST', body: JSON.stringify({ through: last.token }) })).body['moved']).toBe(true);
    const idle = await check(t.ctx, { install: install.id, person: bob.principal.userId, schedule: '2026-11-05T02:00' }, ada.principal.orgId);
    expect(idle.skipped).toBe('its feed is read to the end');
    await t.ctx.db.close();
  });
});
