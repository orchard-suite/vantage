/** An admin reads what a person's last run did from its counts, never by opening what it moved: the card and the text count its acts. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { makeRule } from './rules.ts';
import { liveInstalls } from './install.ts';
import { hubCounts } from './meter.ts';
import { readInstall } from './install-text.ts';
import { metered, visibleInstall } from './view.ts';
import { meterOf } from '../web/job-card.ts';

describe("a person's last run", () => {
  test('counts what it moved and made, and what its person undid, from its last fire that went out', async () => {
    const { t, ada } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief')!;
    const org = ada.principal.orgId;
    const fire = (run: string, at: string, held: string | null = null) =>
      t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, at, cause, held) values ($1, $2, $3, $4, $1, $5, '{}', $6)", [run, org, install.id, ada.principal.userId, at, held]);
    const ws = (await t.ctx.db.query<{ id: string }>('select workspace_id as id from job_installs where id = $1', [install.id]))[0]!.id;
    const act = (run: string, n: number, kind: 'moved' | 'made', undone = false) =>
      t.ctx.db.query(`insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id, undone_at) values ($1, $2, $3, $4, 'day-brief', $5, $6, 'a title', $1, $7, ${undone ? 'now()' : 'null'})`, [`${run}-${kind}-${n}`, org, run, install.id, ada.principal.userId, kind, ws]);
    await fire('run-old', '2026-03-01T08:00:00Z');
    await act('run-old', 1, 'moved');
    await fire('run-new', '2026-03-02T08:00:00Z');
    for (const n of [1, 2, 3]) await act('run-new', n, 'moved', n === 1);
    await act('run-new', 1, 'made');
    await fire('run-held', '2026-03-03T08:00:00Z', "it starts after its person's next visit to the hub");

    const counts = (await hubCounts(t.ctx, org, [install.id])).get(install.id)!;
    expect(counts.people).toEqual([{ address: expect.any(String), at: '2026-03-02T08:00:00.000Z', moved: 3, made: 1, undone: 1, dismissed: 0 }]);
    const shown = (await metered(t.ctx, org, [await visibleInstall(t.ctx, ada.principal, install.id)])).installs[0]!;
    expect(meterOf(shown, true, 10).lines.join('\n')).toContain(': 3 moved, 1 made; 1 undone, 0 dismissed');
    expect((await readInstall(t.ctx, ada.principal, install.id)).text).toContain('2026-03-02 08:00 UTC, 3 moved, 1 made, 1 undone, 0 dismissed');
    expect(meterOf(shown, true, 10).lines.join('\n')).not.toContain('a title');
  });
});
