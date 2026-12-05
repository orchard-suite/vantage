/** Every space shows its jobs where people work (VAN-3112): a Jobs line in its panel, and a page with each job's switch, Run now, and last run. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { bootOf, pageModel } from '../testing.ts';
import type { JobRow } from '../web/job-card.ts';

const PAGE = { accept: 'text/html', 'sec-fetch-dest': 'document' };
const row = (rows: readonly JobRow[], id: string): JobRow | undefined => rows.find((r) => r.id === id);

describe("a space's jobs", () => {
  test('its owner holds a workspace job, a member reads it, and each person sees the personal jobs that serve them', async () => {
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
    expect([member.admin, member.stop]).toEqual([false, undefined]);
    // The panel's Jobs line counts what is on for him: the workspace job, not his own that is off.
    const boot = bootOf(await (await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...bob.headers } })).text());
    expect(boot.frame.shell.spaces['shop-floor']?.jobs?.on).toBe(1);

    const owner = await page(ada.headers);
    expect(row(owner.space, tidy.id)).toMatchObject({ toggle: { on: true }, runs: true, last: null });
    expect([owner.admin, owner.stop?.stopped]).toEqual([true, false]);
    // A personal job that does not name the reader is not theirs to see here.
    expect(row(owner.mine, coach.id)).toBeUndefined();

    expect((await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...cy.headers } })).status).toBe(403);

    // The admin's Jobs lists every install, under Admin, with the install form on the space that sent them.
    const admin = await pageModel(t, '/admin/jobs?workspace=shop-floor', ada.headers, 'admin-jobs');
    expect(admin.view.installs.map((i) => i.template).sort()).toEqual(['goal-coach', 'tidy-up']);
    expect(admin.crumbs?.map((c) => c.label)).toEqual(['Settings', 'Admin', 'Jobs']);
    expect([admin.place, admin.settings?.on, admin.settings?.wide]).toEqual([{ kind: 'admin' }, { admin: 'jobs' }, true]);
    if (admin.view.offer.kind === 'offer') expect(admin.view.offer.into).toBe('shop-floor');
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
