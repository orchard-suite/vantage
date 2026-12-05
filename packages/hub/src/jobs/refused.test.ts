/** A fire the runtime refused says why to whoever reads the install: its card and its text name the runtime's answer. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { makeRule } from './rules.ts';
import { liveInstalls } from './install.ts';
import { hubCounts } from './meter.ts';
import { readInstall } from './install-text.ts';
import { metered, visibleInstall } from './view.ts';
import { meterOf } from '../web/job-card.ts';

describe('a fire the runtime refused', () => {
  test('its install says the runtime\'s answer, newest reason first', async () => {
    const { t, ada } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief')!;
    const fire = (id: string, refused: string | null) =>
      t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, refused) values ($1, $2, $3, $4, $1, '{}', $5)", [id, ada.principal.orgId, install.id, ada.principal.userId, refused]);
    await fire('f-1', '422 the person has not signed in to the runtime');
    await fire('f-2', null);

    const counts = (await hubCounts(t.ctx, ada.principal.orgId, [install.id])).get(install.id)!;
    expect(counts.refusals).toEqual([{ why: '422 the person has not signed in to the runtime', n: 1 }]);
    const shown = (await metered(t.ctx, ada.principal.orgId, [await visibleInstall(t.ctx, ada.principal, install.id)])).installs[0]!;
    expect(meterOf(shown, true, 10).lines.join('\n')).toContain('1 fire the runtime refused: 422 the person has not signed in to the runtime');
    expect((await readInstall(t.ctx, ada.principal, install.id)).text).toContain('1 refused (1 422 the person has not signed in to the runtime)');
  });
});
