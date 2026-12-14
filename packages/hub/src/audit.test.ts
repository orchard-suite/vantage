/** The audit log names the caller beside the person (VAN-2009): a job's run and its kind on every row it writes, and the job in the workspace's activity. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './jobs/fixture.ts';
import { makeRule } from './jobs/rules.ts';
import { liveInstalls } from './jobs/install.ts';
import { switchInstall } from './jobs/install-write.ts';
import { requireWorkspace } from './authz.ts';
import { workspaceActivity } from './web/workspace-data.ts';

describe('the audit log', () => {
  test("a job's write names its run and reads as the job's; a person's own names neither", async () => {
    const { t, ada, bob } = await seeded();
    await makeRule(t.ctx, ada.principal, { template: 'classifier', fit: 'personal' });
    const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'classifier' && i.people.some((x) => x.user === bob.principal.userId))!;
    await switchInstall(t.ctx, ada.principal, install.id, true, 'bob@example.com');
    const home = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.slug;
    await t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause) values ('f1', $1, $2, $3, 'run-1', '{}')", [ada.principal.orgId, install.id, bob.principal.userId]);

    const write = (slug: string, headers: Record<string, string>) => t.json('/api/v1/text/write', { method: 'POST', headers, body: JSON.stringify({ writes: [{ address: `${home}/${slug}`, text: `title: ${slug}\nviews: []\n` }] }) });
    expect((await write('by-hand', bob.headers)).status).toBe(200);
    expect((await write('by-job', { ...bob.headers, 'x-vantage-run': 'run-1', 'x-vantage-run-kind': `routine:${install.id}` })).status).toBe(200);

    const rows = await t.ctx.db.query<{ slug: string; run: string | null; run_kind: string | null }>("select d.slug, a.run, a.run_kind from audit a join documents d on a.target = 'document:' || d.id where a.what = 'document.save' order by d.slug");
    expect(rows).toEqual([{ slug: 'by-hand', run: null, run_kind: null }, { slug: 'by-job', run: 'run-1', run_kind: `routine:${install.id}` }]);

    const ws = await requireWorkspace(t.ctx.db, bob.principal, home, 'viewer');
    const who = new Map((await workspaceActivity(t.ctx.db, ws, 'nobody')).filter((a) => a.what === 'document.save').map((a) => [a.subject, a.who]));
    expect(who.get('by-job')).toMatch(/^The classifier job for /);
    expect(who.get('by-hand')).not.toContain('job');
  });
});
