/** A fenced job (VAN-2024): it writes only in its person's own space and area, moves journal passages into the area in one act its person can undo, and its install lets background runs write their journals. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { pageModel } from '../testing.ts';
import type { HttpError } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { makeRule } from './rules.ts';
import { liveInstalls } from './install.ts';
import { switchInstall } from './install-write.ts';
import { dayText, dayVersion, dayVersions, writeDay } from '../journal/store.ts';
import { movePassage } from '../journal/passage.ts';
import { interlace } from '../web/journal-page.ts';
import { openActs } from '../desk/acts.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);
const DAY = '2026-12-02';
const SECRET = '## Pay\n\nThe raise is 4 percent, told to nobody yet.';
const PAGE = `## Morning\n\nShipped the board filter.\n\n${SECRET}\n\n## Evening\n\nRead the plan.\n`;

describe('a fenced job', () => {
  test("it writes only in its person's own space and area, and a journal passage it moves into the area goes back with Undo", async () => {
    const { t, ada, bob } = await seeded();
    const on = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) });
    const areaSlug = String(on.body['area']);
    await makeRule(t.ctx, ada.principal, { template: 'classifier', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'classifier' && i.people.some((x) => x.user === bob.principal.userId))!;
    expect(install.fence).toBe('own');
    const homeSlug = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.slug;
    const home = await requireWorkspace(t.ctx.db, bob.principal, homeSlug, 'author');
    await writeDay(t.ctx, bob.principal, home, DAY, PAGE, { revision: undefined, surface: 'api' });

    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause) values ('f1', $1, $2, $3, 'run-1', '{}')", [ada.principal.orgId, install.id, bob.principal.userId]);
    const job: Principal = { ...bob.principal, run: 'run-1', surface: 'mcp', agent: { id: 'classifier', label: 'Classifier' }, background: { kind: 'routine', ref: install.id } };
    // Its person may write the team workspace; the job may not.
    await requireWorkspace(t.ctx.db, bob.principal, 'shop-floor', 'author');
    expect((await refusal(requireWorkspace(t.ctx.db, job, 'shop-floor', 'author'))).message).toContain("writes only in its person's own space");
    // Until the job is on for them, a background run does not write their journal.
    expect((await refusal(movePassage(t.ctx, job, homeSlug, DAY, SECRET, areaSlug))).message).toContain('background run');
    await switchInstall(t.ctx, ada.principal, install.id, true, 'bob@example.com');

    // The runtime's call names its run and that it is a background run; the hub reads the fence from the run's fire.
    const asJob = { ...bob.headers, 'x-vantage-run': 'run-1', 'x-vantage-run-kind': `routine:${install.id}` };
    expect((await t.json('/api/v1/me', { headers: asJob })).body['area']).toBe(areaSlug);
    const sent = await t.json(`/api/v1/workspaces/${homeSlug}/journal/${DAY}/move`, { method: 'POST', headers: asJob, body: JSON.stringify({ passage: SECRET }) });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ moved: SECRET.length, to: areaSlug });
    const moved = { area: await requireWorkspace(t.ctx.db, bob.principal, areaSlug, 'author') };
    expect((await dayText(t.ctx, home, DAY)).text).toBe('## Morning\n\nShipped the board filter.\n\n## Evening\n\nRead the plan.\n');
    expect((await dayText(t.ctx, moved.area, DAY)).text).toBe(`${SECRET}\n`);
    // No version of the open day still holds the passage (VAN-2025).
    for (const v of await dayVersions(t.ctx, home.id, DAY)) expect((await dayVersion(t.ctx, home, DAY, v.id)).text).not.toContain('4 percent');
    // The version names the job that wrote it, never its install's id.
    expect((await dayVersions(t.ctx, home.id, DAY))[0]!.agent).toBe('the classifier job');
    // Its person's journal page shows it where it was written, marked, between the parts around it; nobody else's does.
    const body = async (headers: Record<string, string>) => (await pageModel(t, `/w/${homeSlug}?tab=journal&day=${DAY}`, headers, 'journal')).view.body;
    const mine = await body(bob.headers);
    const parts = mine.kind === 'day' ? mine.parts : [];
    expect(parts.map((x) => x.restricted)).toEqual([false, true, false]);
    expect(parts[0]!.html).toContain('Shipped the board filter');
    expect(parts[1]!.html).toContain('4 percent');
    expect(parts[2]!.html).toContain('Read the plan');
    expect(mine.kind === 'day' && mine.area).toBe(areaSlug);
    const admin = await body(ada.headers);
    expect(JSON.stringify(admin)).toContain('Shipped the board filter');
    expect(JSON.stringify(admin)).not.toContain('4 percent');
    expect(admin.kind === 'day' && admin.parts.some((x) => x.restricted)).toBe(false);
    expect((await refusal(movePassage(t.ctx, job, homeSlug, DAY, 'not on the page', areaSlug))).status).toBe(400);
    expect((await refusal(movePassage(t.ctx, job, homeSlug, DAY, '## Morning', 'shop-floor'))).status).toBe(403);

    const acts = await openActs(t.ctx, bob.principal);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ template: 'classifier', undo: true, href: `/w/${areaSlug}?tab=journal&day=${DAY}` });
    expect(acts[0]!.title).toContain('Moved "Pay" from your journal');
    const undone = await t.json(`/api/v1/desk/acts/${acts[0]!.id}/undo`, { method: 'POST', headers: bob.headers });
    expect(undone.status).toBe(200);
    expect((await dayText(t.ctx, home, DAY)).text).toBe(PAGE);
    expect((await dayText(t.ctx, moved.area, DAY)).text).toBe('');
    expect((await t.ctx.db.query('select 1 as x from area_passages')).length).toBe(0);
  });

  test('a passage whose place is gone, and what else the area wrote, reads after the day', () => {
    const open = 'One.\n\nTwo.\n';
    const r = interlace(open, 'Kept.\n\nLost.\n\nA report.', [{ text: 'Kept.', anchor: 'One.' }, { text: 'Lost.', anchor: 'Gone words.' }]);
    expect(r.parts).toEqual([{ restricted: false, text: 'One.' }, { restricted: true, text: 'Kept.' }, { restricted: false, text: 'Two.' }]);
    expect(r.rest).toBe('Lost.\n\nA report.');
  });
});
