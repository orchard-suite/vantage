/** Every space shows its jobs where people work (VAN-3112): a Jobs line in its panel, and a page with each job's switch, Run now, and last run. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';

const PAGE = { accept: 'text/html', 'sec-fetch-dest': 'document' };

describe("a space's jobs", () => {
  test('its owner holds a workspace job, a member reads it, and each person sees the personal jobs that serve them', async () => {
    const { t, ada, bob, cy } = await seeded();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    const page = async (who: Record<string, string>): Promise<{ status: number; html: string }> => {
      const r = await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...who } });
      return { status: r.status, html: await r.text() };
    };

    const member = await page(bob.headers);
    expect(member.status).toBe(200);
    expect(member.html).toContain('tidy-up');
    expect(member.html).not.toContain(`data-job-switch="${tidy.id}"`);
    expect(member.html).not.toContain(`data-job-run="${tidy.id}"`);
    // Bob's own job shows with his switch; it is off, so it offers no run.
    expect(member.html).toContain(`data-job-switch="${coach.id}"`);
    expect(member.html).toContain('An org admin adds a job here');
    // The panel's Jobs line counts what is on for him: the workspace job, not his own that is off.
    expect(member.html).toMatch(/href="\/w\/shop-floor\/jobs"[^>]*>.*?<span class="t">Jobs<\/span><span class="ct">1 on<\/span>/s);

    const owner = await page(ada.headers);
    expect(owner.html).toContain(`data-job-switch="${tidy.id}"`);
    expect(owner.html).toContain(`data-job-run="${tidy.id}"`);
    expect(owner.html).toContain('href="/admin/jobs?workspace=shop-floor#install"');
    // A personal job that does not name the reader is not theirs to see here.
    expect(owner.html).not.toContain(`data-job-switch="${coach.id}"`);
    expect(owner.html).toContain('It has not run yet.');

    expect((await page(cy.headers)).status).toBe(403);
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

    const html = await (await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...ada.headers } })).text();
    expect(html).toContain('Last run');
    expect(html).toContain('href="/w/shop-floor/work/CHR-1">CHR-1</a>');
    // The run never reached the hub, so its time is not a link.
    expect(html).not.toContain(`href="/runs/${run}"`);
    // Your jobs reads the same card.
    const yours = await (await t.app.request('/settings/jobs', { headers: { ...PAGE, ...ada.headers } })).text();
    expect(yours).toContain('href="/w/shop-floor/work/CHR-1">CHR-1</a>');
  });
});
