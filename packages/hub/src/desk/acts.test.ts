/** What jobs did for a person (VAN-5022): a job's run leaves acts, the Desk lists them and the runs since the last look, and Undo and Dismiss are the person's own, counted per template. */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';
import { SAMPLE_YAML } from '../testing.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { makeRule } from '../jobs/rules.ts';
import { liveInstalls } from '../jobs/install.ts';
import { moveDocument } from '../documents/move.ts';
import { actCounts, deskRun, movedAct, openActs, recentRuns } from './acts.ts';
import { aboutOf } from '../sprout/about.ts';
import { append, createConversation } from '../sprout/store.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { NO_TOKENS } from '../sprout/meter.ts';
import { forgetRuns } from '../jobs/meter.ts';
import { runsThing } from '../tracking/runs-text.ts';

async function world() {
  const s = await seeded();
  const { t, ada, bob } = s;
  await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
  const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
  const fire = async (run: string, at = new Date()) => t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at) values ($1, $2, $3, $4, $5, '{}', $6)", [`f-${run}`, ada.principal.orgId, install.id, bob.principal.userId, run, at]);
  const on = await t.json(`/api/v1/admin/users/${bob.principal.userId}`, { method: 'PATCH', headers: ada.headers, body: JSON.stringify({ area: true }) });
  const area = String(on.body['area']);
  const home = (await t.ctx.db.query<{ slug: string }>("select slug from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.slug;
  const page = async (name: string) => {
    const made = await t.json(`/api/v1/workspaces/${home}/documents`, { method: 'POST', headers: bob.headers, body: JSON.stringify({ name, yaml: SAMPLE_YAML }) });
    expect(made.status).toBe(201);
    return (await t.ctx.db.query<{ id: string; name: string; slug: string; workspace_id: string }>('select id, name, slug, workspace_id from documents where name = $1', [name]))[0]!;
  };
  /** The job's run moves a document into the area, the way the move tool does. */
  const moveIn = async (job: Principal, doc: Awaited<ReturnType<typeof page>>) => {
    const to = await requireWorkspace(t.ctx.db, job, area, 'author');
    await moveDocument(t.ctx, { orgId: job.orgId, userId: job.userId, who: job.userId, surface: 'mcp', inSession: false }, (await t.ctx.db.query<import('../documents/repo.ts').DocumentRow>('select * from documents where id = $1', [doc.id]))[0]!, { workspace: to });
    await movedAct(t.ctx, job, doc, to);
  };
  const job = (run: string): Principal => ({ ...bob.principal, run, surface: 'mcp', agent: { id: 'day-brief', label: 'Day brief' }, background: { kind: 'routine', ref: install.id } });
  return { ...s, fire, area, home, page, moveIn, job };
}

describe('what jobs did for a person', () => {
  test("a job's move is an act on its person's Inbox; Undo puts the thing back as their own act, Dismiss keeps it, and both are counted per template", async () => {
    const { t, ada, bob, fire, area, home, page, moveIn, job } = await world();
    await fire('run-1');
    const [one, two] = [await page('Salary notes'), await page('Review notes')];
    await moveIn(job('run-1'), one);
    await moveIn(job('run-1'), two);
    // A move nobody's job made leaves no act.
    await movedAct(t.ctx, { ...bob.principal, run: 'not-a-job' }, await page('Plain'), await requireWorkspace(t.ctx.db, bob.principal, area, 'author'));

    const acts = await openActs(t.ctx, bob.principal);
    expect(acts.map((a) => a.title).sort()).toEqual([`Moved Review notes into ${(await requireWorkspace(t.ctx.db, bob.principal, area, 'viewer')).name}`, `Moved Salary notes into ${(await requireWorkspace(t.ctx.db, bob.principal, area, 'viewer')).name}`].sort());
    expect(acts.every((a) => a.undo && a.template === 'day-brief' && a.href.startsWith(`/w/${area}/`))).toBe(true);
    expect(await openActs(t.ctx, ada.principal)).toEqual([]);
    const runs = await recentRuns(t.ctx, bob.principal, 14, 20);
    expect(runs).toMatchObject([{ run: 'run-1', template: 'day-brief', moved: 2, fresh: true }]);

    const salary = acts.find((a) => a.title.includes('Salary'))!;
    // Another person undoes nothing.
    expect((await t.json(`/api/v1/desk/acts/${salary.id}/undo`, { method: 'POST', headers: ada.headers })).status).toBe(404);
    const undone = await t.json(`/api/v1/desk/acts/${salary.id}/undo`, { method: 'POST', headers: bob.headers });
    expect(undone).toMatchObject({ status: 200, body: { state: 'undone', href: `/w/${home}/salary-notes` } });
    expect((await t.ctx.db.query<{ workspace_id: string }>('select workspace_id from documents where id = $1', [one.id]))[0]!.workspace_id).toBe(one.workspace_id);
    expect((await t.json(`/api/v1/desk/acts/${salary.id}/undo`, { method: 'POST', headers: bob.headers })).status).toBe(409);
    const review = acts.find((a) => a.title.includes('Review'))!;
    expect((await t.json(`/api/v1/desk/acts/${review.id}/dismiss`, { method: 'POST', headers: bob.headers })).status).toBe(200);
    expect(await openActs(t.ctx, bob.principal)).toEqual([]);
    expect((await actCounts(t.ctx.db, ada.principal.orgId)).get('day-brief')).toEqual({ moved: 2, undone: 1, dismissed: 1 });

    // Once seen, only later runs are new.
    expect((await t.json('/api/v1/desk/look', { method: 'POST', headers: bob.headers })).status).toBe(200);
    expect((await recentRuns(t.ctx, bob.principal, 14, 20)).map((r) => [r.run, r.fresh])).toEqual([['run-1', false]]);
    await fire('run-2', new Date(Date.now() + 60_000));
    expect((await recentRuns(t.ctx, bob.principal, 14, 20)).map((r) => [r.run, r.fresh])).toEqual([['run-2', true], ['run-1', false]]);
  });

  test('a run read alone, as Ask hands it to Sprout: what it moved, what the person undid, and only for its person (VAN-5039)', async () => {
    const { t, ada, bob, fire, page, moveIn, job } = await world();
    await fire('run-1');
    await moveIn(job('run-1'), await page('Salary notes'));
    const salary = (await openActs(t.ctx, bob.principal))[0]!;
    expect((await t.json(`/api/v1/desk/acts/${salary.id}/undo`, { method: 'POST', headers: bob.headers })).status).toBe(200);
    expect(await deskRun(t.ctx, bob.principal, 'run-1')).toMatchObject({ run: 'run-1', template: 'day-brief', moved: 1, undone: 1, open: null });
    const about = await aboutOf(t.ctx, bob.principal, { run: 'run-1' });
    expect(about.title).toBe('a run of day-brief');
    expect(about.text).toContain('## What it moved or ticked for them');
    expect(about.text).toContain('The person already undid 1 of its moves.');
    expect(about.text).toContain('Undo in the Inbox');
    // Another person's Ask on it finds nothing.
    await expect(aboutOf(t.ctx, ada.principal, { run: 'run-1' })).rejects.toThrow();
    // A fire the hub could not send says what stopped it, never only that it waits.
    await fire('run-2');
    await t.ctx.db.query("update job_fires set last_error = 'the runtime''s shared host line is down' where run = 'run-2'");
    expect((await deskRun(t.ctx, bob.principal, 'run-2')).why).toBe("the runtime's shared host line is down");
    // A sent fire whose sandbox never opened tells the catalog nothing: it reads failed, with why, from its conversation.
    await fire('run-3');
    await t.ctx.db.query("update job_fires set sent_at = now() where run = 'run-3'");
    const talk = await createConversation(t.ctx.db, { orgId: bob.principal.orgId, userId: bob.principal.userId }, '', SHARED_HOST, 'day-brief', 'run-3');
    await append(t.ctx.db, talk.id, [{ kind: 'turn.started', turn: 'trn-1', model: '' }, { kind: 'turn.ended', turn: 'trn-1', outcome: 'failed', model: '', tokens: NO_TOKENS, costUsd: 0, ms: 0, error: 'Its sandbox did not open' }, { kind: 'state', state: 'failed' }]);
    expect(await deskRun(t.ctx, bob.principal, 'run-3')).toMatchObject({ state: 'failed', why: 'Its sandbox did not open' });
    // Once the meter counts the failed run, its card and its page still say why, and its person's runs text lists it.
    forgetRuns();
    expect(await deskRun(t.ctx, bob.principal, 'run-3')).toMatchObject({ state: 'failed', why: 'Its sandbox did not open' });
    expect(await runsThing(t.ctx, bob.principal, '~', undefined)).toContain('day-brief, ');
    expect(await runsThing(t.ctx, bob.principal, '~', undefined)).toContain('failed: Its sandbox did not open');
  });
});
