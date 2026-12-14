/** A fenced job's run report (VAN-2026): its runtime hands the run's words in as the run's person, and the hub keeps them in the person's restricted area and links the run to them from the Desk. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { makeRule } from './rules.ts';
import { liveInstalls } from './install.ts';
import { switchInstall } from './install-write.ts';
import { recentRuns } from '../desk/acts.ts';

const REPORT = { summary: 'Moved one passage.', review: ['the pay paragraph'], left: [], files: [{ name: 'notes.txt', text: 'a ``` fence inside' }] };

describe("a fenced job's run report", () => {
  test("the run's own person hands it in, the hub keeps it in their area under the job's folder, and the Inbox links it", async () => {
    const { t, ada, bob } = await seeded();
    const area = String((await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) })).body['area']);
    await makeRule(t.ctx, ada.principal, { template: 'classifier', fit: 'personal' });
    await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
    const installs = await liveInstalls(t.ctx.db, ada.principal.orgId);
    const of = (template: string) => installs.find((i) => i.template === template && i.people.some((x) => x.user === bob.principal.userId))!;
    const [fenced, open] = [of('classifier'), of('day-brief')];
    await switchInstall(t.ctx, ada.principal, fenced.id, true, 'bob@example.com');
    for (const [run, install] of [['run-1', fenced.id], ['run-2', open.id]] as const) {
      await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause) values ($1, $2, $3, $4, $5, '{}')", [`f-${run}`, ada.principal.orgId, install, bob.principal.userId, run]);
    }
    const as = (who: { headers: Record<string, string> }, run: string, install: string) => ({ ...who.headers, 'x-vantage-run': run, 'x-vantage-run-kind': `routine:${install}` });
    const hand = (headers: Record<string, string>, run: string) => t.json(`/api/v1/jobs/runs/${run}/report`, { method: 'POST', headers, body: JSON.stringify(REPORT) });

    // Only the run itself, for its own person, from a fenced install.
    expect((await hand(bob.headers, 'run-1')).status).toBe(403);
    expect((await hand(as(bob, 'run-1', open.id), 'run-1')).status).toBe(403);
    expect((await hand(as(ada, 'run-1', fenced.id), 'run-1')).status).toBe(403);
    expect((await hand(as(bob, 'run-2', open.id), 'run-2')).status).toBe(400);

    const kept = await hand(as(bob, 'run-1', fenced.id), 'run-1');
    expect(kept.status).toBe(200);
    const url = String(kept.body['url']);
    expect(url).toContain(`/w/${area}/classifier-run-`);
    const docs = await t.ctx.db.query<{ slug: string; folder: string }>('select d.slug, f.name as folder from documents d join workspaces w on w.id = d.workspace_id join folders f on f.id = d.folder_id where w.slug = $1 order by d.slug', [area]);
    expect(docs.map((d) => d.folder)).toEqual(['classifier runs', 'classifier runs']);
    const slug = new URL(url).pathname.split('/').pop()!;
    const page = await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${area}/${slug}/pages/page.md`)}`, { headers: bob.headers });
    expect(String(page.body['text'])).toContain('- the pay paragraph');
    expect(String(page.body['text'])).toStartWith('Moved one passage.');
    const named = await t.ctx.db.query<{ name: string }>('select name from documents where slug = $1', [slug]);
    expect(named[0]!.name).toMatch(/^classifier run, \d{4}-\d{2}-\d{2} \d{2}:\d{2} /);
    // Outside the area, nobody else reads it.
    expect((await t.json(`/api/v1/text/read?address=${encodeURIComponent(`${area}/${slug}/pages/page.md`)}`, { headers: ada.headers })).status).toBeGreaterThanOrEqual(400);
    // A second hand-in keeps the first.
    expect((await hand(as(bob, 'run-1', fenced.id), 'run-1')).body['url']).toBe(url);

    const runs = await recentRuns(t.ctx, bob.principal, 14, 20);
    expect(runs.find((r) => r.run === 'run-1')?.report).toBe(new URL(url).pathname);
    expect(runs.find((r) => r.run === 'run-2')?.report).toBeNull();
  });
});
