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
import { openActs, recentRuns } from '../desk/acts.ts';
import { deliveredWords, deliveriesOf } from '../desk/delivery.ts';
import { listsFor } from '../tracking/projects.ts';
import { move, put } from '../tracking/write.ts';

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
    // Its person's journal shows it where it was written; nobody else's does.
    const body = async (headers: Record<string, string>) => JSON.stringify((await pageModel(t, `/w/${homeSlug}?tab=journal&day=${DAY}`, headers, 'journal')).view.body);
    expect(await body(bob.headers)).toContain('4 percent');
    const admin = await body(ada.headers);
    expect(admin).toContain('Shipped the board filter');
    expect(admin).not.toContain('4 percent');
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

  test("it drops its own person's own tasks and no one else's, never a checkpoint's ask; each drop is on its delivery with its note, and undoing one or the run puts the task back where it stood", async () => {
    const { t, ada, bob, cy, wsId } = await seeded();
    const { orgId } = ada.principal;
    for (const template of ['classifier', 'day-brief']) await makeRule(t.ctx, ada.principal, { template, fit: 'personal' });
    const installs = await liveInstalls(t.ctx.db, orgId);
    const home = (await t.ctx.db.query<{ id: string; slug: string }>("select id, slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!;
    for (const id of [home.id, wsId]) await listsFor(t.ctx, id);
    const fired = async (template: string, run: string): Promise<Principal> => {
      const install = installs.find((i) => i.template === template && i.people.some((x) => x.user === bob.principal.userId))!;
      await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, sent_at) values ($1, $2, $3, $4, $5, '{}', now())", [`f-${run}`, orgId, install.id, bob.principal.userId, run]);
      return { ...bob.principal, run, surface: 'mcp', agent: { id: template, label: template }, background: { kind: 'routine', ref: install.id } };
    };
    const job = await fired('classifier', 'run-1');
    let n = 0;
    const task = async (space: string, title: string, more: { owner?: string; labels?: Record<string, string> } = {}) => (await put(t.ctx, bob.principal, { kind: `${space}/tasks`, title, owner: 'me', ...more }, `k${n++}`)).key;
    const go = (p: Principal, key: string, to: string, note?: string) => move(t.ctx, p, key, { to, ...(note ? { note } : {}) }, `m${n++}`);
    const state = async (key: string) => (await t.ctx.db.query<{ state: string }>('select state from items where key = $1', [key]))[0]!.state;
    const [bank, lamp, visit] = [await task(home.slug, 'Call the bank'), await task(home.slug, 'Fix the lamp'), await task(home.slug, 'Book the visit')];
    await go(bob.principal, lamp, 'doing');

    // A drop that is not its to make: with no fence, from a run no job started, on another's task, outside the space, or on a checkpoint's ask.
    const why = 'Nobody needs it now.';
    const asks = 'title: Goal asks\nkind: { prefix: GA, name: Goal asks, base: task, labels: [{ name: checkpoint, type: text }] }\nviews: []\n';
    expect((await t.json(`/api/v1/workspaces/${home.slug}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ yaml: asks }) })).status).toBe(201);
    const ask = (await put(t.ctx, bob.principal, { kind: `${home.slug}/goal-asks`, title: 'Update your goals', owner: 'me', labels: { checkpoint: 'weekly' } }, 'ask')).key;
    const theirs = await task(home.slug, 'Send the invoice', { owner: 'cy@example.com' });
    const team = await task('shop-floor', 'Order the shelves');
    for (const p of [await fired('day-brief', 'run-2'), { ...job, run: 'run-none' }]) expect((await refusal(go(p, bank, 'dropped', why))).message).toContain('only as a personal job with fence: own');
    for (const key of [theirs, team, ask]) expect((await refusal(go(job, key, 'dropped', why))).status).toBe(403);
    expect((await refusal(go(job, ask, 'done'))).message).toContain('only they close, drop, or reopen it');
    expect((await refusal(put(t.ctx, job, { item: ask, labels: { checkpoint: null } }, `k${n++}`))).status).toBe(403);
    expect((await refusal(go(job, bank, 'dropped'))).message).toContain('note');
    expect(await Promise.all([bank, ask, theirs, team].map(state))).toEqual(['todo', 'todo', 'todo', 'todo']);
    expect(cy.principal.userId).not.toBe(bob.principal.userId);

    for (const key of [bank, lamp, visit]) await go(job, key, 'dropped', why);
    // One it brought back itself leaves no act.
    await go(job, visit, 'todo', 'It is still on.');
    const delivery = async () => (await deliveriesOf(t.ctx, bob.principal, await recentRuns(t.ctx, bob.principal, 14, 50))).find((d) => d.run === 'run-1');
    const made = (await delivery())!;
    expect(made.acts.map((a) => [a.kind, a.undo, a.title, a.href])).toEqual([[bank, 'Call the bank'], [lamp, 'Fix the lamp']].map(([key, title]) => ['dropped', true, `Dropped ${key} (${title}): ${why}`, `/w/${home.slug}/work/${key}`]));
    expect(made.things.filter((x) => x.title.startsWith(bank) || x.title.startsWith(lamp))).toEqual([]);
    expect(await deliveredWords(t.ctx.db, orgId, bob.principal.userId, 'run-1', false)).toContain('2 dropped tasks');

    // Its own Undo, then the whole run's: the one in progress goes back to in progress.
    const act = (key: string) => made.acts.find((a) => a.title.includes(key))!.id;
    expect((await t.json(`/api/v1/desk/acts/${act(bank)}/undo`, { method: 'POST', headers: ada.headers })).status).toBe(404);
    expect((await t.json(`/api/v1/desk/acts/${act(bank)}/undo`, { method: 'POST', headers: bob.headers })).status).toBe(200);
    expect(await Promise.all([bank, lamp].map(state))).toEqual(['todo', 'dropped']);
    expect((await t.json('/api/v1/desk/deliveries/run-1/undo', { method: 'POST', headers: { ...bob.headers, 'idempotency-key': 'u1' } })).status).toBe(200);
    expect(await Promise.all([bank, lamp, visit].map(state))).toEqual(['todo', 'doing', 'todo']);
    expect((await delivery())?.acts ?? []).toEqual([]);
  });

  test('a passage whose place is gone, and what else the area wrote, reads after the day', () => {
    const open = 'One.\n\nTwo.\n';
    const r = interlace(open, 'Kept.\n\nLost.\n\nA report.', [{ text: 'Kept.', anchor: 'One.' }, { text: 'Lost.', anchor: 'Gone words.' }]);
    expect(r.parts).toEqual([{ restricted: false, text: 'One.' }, { restricted: true, text: 'Kept.' }, { restricted: false, text: 'Two.' }]);
    expect(r.rest).toBe('Lost.\n\nA report.');
  });
});
