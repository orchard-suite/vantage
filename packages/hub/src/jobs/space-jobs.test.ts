/** Every space shows its jobs where people work (VAN-3112): a Jobs line in its panel, and a page with each job's switch, Run now, and last run. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { bootOf, pageModel } from '../testing.ts';
import type { JobRow } from '../web/job-card.ts';

const PAGE = { accept: 'text/html', 'sec-fetch-dest': 'document' };
const row = (rows: readonly JobRow[], id: string): JobRow | undefined => rows.find((r) => r.id === id);

describe("a space's jobs", () => {
  test('its owner holds a workspace job, a member reads it, each person sees the personal jobs that serve them, and an admin sees every one', async () => {
    const { t, ada, bob, cy } = await seeded();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    const page = (who: Record<string, string>) => pageModel(t, '/w/shop-floor/jobs', who, 'space-jobs').then((m) => m.view);

    const member = await page(bob.headers);
    // He reads the workspace job, with no switch and no run.
    expect(row(member.space, tidy.id)).toMatchObject({ template: 'tidy-up', state: 'On', runs: false });
    expect(row(member.space, tidy.id)?.toggle).toBeUndefined();
    // Bob's own job shows with his switch; it is off, so it offers no run.
    expect(row(member.mine, coach.id)).toMatchObject({ toggle: { on: false }, runs: false });
    expect([member.admin, member.stop, member.people]).toEqual([false, undefined, []]);
    // The panel's Jobs line counts what is on for him: the workspace job, not his own that is off.
    const boot = bootOf(await (await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...bob.headers } })).text());
    expect(boot.frame.shell.spaces['shop-floor']?.jobs?.on).toBe(1);

    const owner = await page(ada.headers);
    expect(row(owner.space, tidy.id)).toMatchObject({ toggle: { on: true }, runs: true, last: null });
    expect([owner.admin, owner.stop?.stopped]).toEqual([true, false]);
    // A personal job that does not name the reader is not theirs: the admin sees it for the person it serves, and acts for them.
    expect(row(owner.mine, coach.id)).toBeUndefined();
    expect(row(owner.people, coach.id)).toMatchObject({ person: 'bob@example.com', toggle: { on: false, label: 'goal-coach for bob@example.com' }, runs: false, last: null });
    expect(row(owner.people, coach.id)?.lines[0]).toStartWith('Works for bob@example.com in shop-floor;');
    expect(owner.summary).toStartWith('1 of 2 jobs on');
    const act = (path: string, body: unknown) => t.json(`/api/v1/installs/${coach.id}${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    expect((await act('/switch', { on: true, person: 'bob@example.com' })).status).toBe(200);
    expect((await act('/run', { person: 'bob@example.com' })).status).toBe(202);
    const after = row((await page(ada.headers)).people, coach.id);
    expect(after).toMatchObject({ toggle: { on: true }, runs: true });
    expect(after?.lines[1]).toBe('Turned on for them by you.');
    expect(after?.last?.at).toBeString();
    // Bob reads the switch the admin turned, and the run made for him, as his own.
    const his = row((await page(bob.headers)).mine, coach.id);
    expect([his?.lines[1], his?.last?.at]).toEqual(['Turned on for you by ada@example.com.', after?.last?.at]);

    expect((await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...cy.headers } })).status).toBe(403);

    // The admin's Jobs room lists every install by workspace: each row its switch, Run now, last run, and Remove, a personal job once for each person, beside the space's stop.
    const admin = await pageModel(t, '/admin/jobs', ada.headers, 'admin-jobs');
    const [floor] = admin.view.installs!.groups;
    expect(floor!.rows.map((r) => [r.template, r.person ?? '', r.toggle?.on, r.runs, r.remove !== undefined, r.last !== null]).sort()).toEqual([
      ['goal-coach', 'bob@example.com', true, true, true, true],
      ['tidy-up', '', true, true, true, false],
    ]);
    expect([floor!.slug, floor!.stop.stopped]).toEqual(['shop-floor', false]);
    expect(admin.view.summary).toStartWith('2 of 2 installs on.');
    expect(admin.crumbs?.map((c) => c.label)).toEqual(['Hub', 'Jobs']);
    expect([admin.place, admin.settings?.on, admin.settings?.wide]).toEqual([{ kind: 'admin' }, { admin: 'jobs' }, true]);
    // The old install link opens the tab that installs, into the space that sent the admin.
    const old = await t.app.request('/admin/jobs?workspace=shop-floor', { headers: { ...PAGE, ...ada.headers } });
    expect([old.status, old.headers.get('location')]).toEqual([301, '/admin/jobs?tab=add&workspace=shop-floor']);
    const add = (await pageModel(t, '/admin/jobs?tab=add&workspace=shop-floor', ada.headers, 'admin-jobs')).view.add!;
    if (add.offer.kind === 'offer') expect(add.offer.into).toBe('shop-floor');
  });

  test('a job shows its last run, with the run page and the items it made', async () => {
    const { t, ada } = await seeded();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    expect((await send('POST', '/workspaces/shop-floor/documents', { yaml: 'title: Chores\nkind: { prefix: CHR, name: Chores, base: work-item }\nviews: []\n' })).status).toBe(201);
    expect((await send('POST', `/installs/${tidy.id}/run`, {})).status).toBeLessThan(300);
    const run = (await t.ctx.db.query<{ run: string }>('select run from job_fires where install_id = $1', [tidy.id]))[0]!.run;
    // The run files an item, as a job's run does: its created event carries the run.
    expect((await send('PUT', '/items', { kind: 'CHR', title: 'Sweep the porch' })).status).toBeLessThan(300);
    await t.ctx.db.query("update item_events set run = $1 where type = 'created'", [run]);

    const last = row((await pageModel(t, '/w/shop-floor/jobs', ada.headers, 'space-jobs')).view.space, tidy.id)?.last;
    expect(last?.made).toEqual([{ key: 'CHR-1', href: '/w/shop-floor/work/CHR-1' }]);
    // The run never reached the hub, so its time is not a link.
    expect(last?.href).toBeUndefined();
    // Your jobs reads the same card.
    const yours = await pageModel(t, '/settings/jobs', ada.headers, 'jobs');
    expect(row(yours.view.spaces, tidy.id)?.last?.made).toEqual([{ key: 'CHR-1', href: '/w/shop-floor/work/CHR-1' }]);
    expect(yours.settings?.on).toEqual({ account: 'jobs' });
  });
});
