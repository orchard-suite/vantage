/** A proving space from its opening to its wipe, on a hub in use: a space left behind, or one that reached real work, would spoil that work or leave made-up rows among it. */
import { expect, test } from 'bun:test';
import { seeded } from '../jobs/fixture.ts';
import { createWorker } from '../worker/loop.ts';
import { createToken } from '../auth/tokens.ts';
import { createAgent } from '../auth/agents.ts';
import { INSTALL_HEADER } from '@vantage/mcp';
import type { Principal } from '../auth/principal.ts';
import { asPerson } from './call.ts';
import { heldSpace, openSpace, spacesOf, sweepSpaces } from './open.ts';
import { gatedFetch } from './gate.ts';
import { orgTables } from './reach.ts';
import { runPass } from './run.ts';
import { age, wipe } from './wipe.ts';
import { newWork, within } from '../load/work.ts';

const item = (title: string): string => `---\ntitle: ${title}\n---\nThe price list is read from a cache.\n`;

test('a check acts in a space of its own, and nothing of it is left or reaches real work', async () => {
  const { t, ada, bob } = await seeded();
  const { ctx } = t;
  const home = ada.principal.orgId;
  const job = await t.json('/api/v1/installs', { method: 'POST', headers: ada.headers, body: JSON.stringify({ workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'item', events: ['created'] } }) });
  expect(job.status).toBe(201);
  const counts = async (): Promise<unknown> =>
    Promise.all((await orgTables(ctx.db)).filter((x) => x.mine === 'org_id = $1' && !['jobs', 'job_history'].includes(x.name)).map(async (x) => [x.name, (await ctx.db.query<{ n: number }>(`select count(*)::int as n from "${x.name}" where org_id = $1`, [home]))[0]!.n]));
  // The token the runtime runs that job's agent with, made for the home.
  const agent = await createAgent(ctx.db, { orgId: home, userId: ada.principal.userId, name: 'tidy-up', client: 'runtime' });
  const token = await createToken(ctx.db, { orgId: home, userId: ada.principal.userId, kind: 'automation', name: 'tidy-up', scope: { reach: 'installs', role: 'author' }, agentId: agent.id });
  // The models and the cap an admin set for the home's jobs hold in its space too.
  await ctx.db.query('insert into job_settings (org_id, models, set_by) values ($1, $2, $3)', [home, ['opus'], ada.principal.userId]);
  // What the home itself had queued goes, so every change after this is the space's.
  await ctx.db.query('delete from jobs');
  const worker = createWorker(ctx);
  const before = await counts();

  const { id, jobs, without } = await openSpace(ctx, bob.principal, { jobs: ['tidy-up'] });
  expect({ jobs, without }).toEqual({ jobs: ['tidy-up'], without: [] });
  const cy = { ...bob.principal, userId: 'someone-else' } as Principal;
  await expect(heldSpace(ctx, cy, id)).rejects.toThrow('open one of your own');
  await expect(openSpace(ctx, { ...bob.principal, orgId: id })).rejects.toThrow('already');

  // An event made there fires the job there.
  const who = await asPerson(ctx, id, 'bob', true);
  const said = await who.call('vantage_write', { writes: [{ address: 'shop/work/shop-work', text: item('Cache the price list') }] });
  expect(said.isError).toBe(false);
  let running = true;
  const work = (async () => {
    while (running) if (!(await worker.tick())) await Bun.sleep(5);
  })();
  try {
    expect((await runPass(ctx, id, 'job-pass')).state).toBe('done');
    expect((await runPass(ctx, id, 'insights')).state).toBe('done');
  } finally {
    running = false;
    await work;
    await who.close();
  }
  const install = (await ctx.db.query<{ id: string; workspace_id: string }>('select id, workspace_id from job_installs where org_id = $1', [id]))[0]!;

  // The runtime's run of that job signs in with the job's own token, and reaches the space alone.
  const spaces = await t.json('/api/v1/workspaces', { headers: { authorization: `Bearer ${token.plaintext}`, [INSTALL_HEADER]: install.id } });
  expect(JSON.stringify(spaces.body)).toContain(install.workspace_id);
  expect(JSON.stringify(spaces.body)).not.toContain('shop-floor');

  // A week goes by in one call.
  const at = async (): Promise<number> => (await ctx.db.query<{ at: Date }>('select min(created_at) as at from item_rows where org_id = $1', [id]))[0]!.at.getTime();
  const was = await at();
  await age(ctx, id, 40);
  expect(Math.round((was - (await at())) / 86_400_000)).toBe(40);
  await expect(age(ctx, home, 1)).rejects.toThrow('no proving space');

  await expect(wipe(ctx, home)).rejects.toThrow('no proving space');
  // Something is still writing a job for the space as it is closed: the wipe waits for it, and takes it too.
  let gone: Promise<number> | undefined;
  await ctx.db.transaction(async (tx) => {
    await tx.query("insert into jobs (id, org_id, kind) values ('late', $1, 'late')", [id]);
    gone = wipe(ctx, id);
    gone.catch(() => undefined);
    while (!(await ctx.db.query('select 1 from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()')).length) await Bun.sleep(5);
  });
  await gone;
  for (const x of await orgTables(ctx.db)) expect({ table: x.name, left: (await ctx.db.query(`select 1 from "${x.name}" where ${x.mine}`, [id])).length }).toEqual({ table: x.name, left: 0 });
  expect(await ctx.db.query('select 1 from orgs where id = $1', [id])).toEqual([]);
  expect(await counts()).toEqual(before);
});

test('a space nobody uses goes by itself', async () => {
  const { t, bob } = await seeded();
  const { ctx } = t;
  const home = bob.principal.orgId;
  await openSpace(ctx, bob.principal, { jobs: [] });
  expect(await sweepSpaces(ctx, home)).toBe(0);
  expect(await sweepSpaces(ctx, home, new Date(Date.now() + 7 * 3_600_000))).toBe(1);
  expect(await spacesOf(ctx.db, home)).toEqual([]);
});

test('a proving space reaches the hub’s own services and nothing else outside', async () => {
  const { t } = await seeded();
  const seen: string[] = [];
  const inner = Object.assign(async (u: string | URL | Request) => (seen.push(String(u)), new Response('{}')), { preconnect: () => undefined }) as typeof fetch;
  const call = gatedFetch(inner, t.ctx.config);
  const from = (org: string, url: string): Promise<Response> => within(Object.assign(newWork('x', 'agents', 'hub', 'agents'), { org }), () => call(url));
  await from('prove.default.1', 'https://catalog.example.com/v1/entities');
  await expect(from('prove.default.1', 'https://catalog.example.com/v1/actions/restart/run')).rejects.toThrow('no action');
  await expect(from('prove.default.1', 'https://mail.example.com/send')).rejects.toThrow('no outside system');
  await from('default', 'https://mail.example.com/send');
  expect(seen).toEqual(['https://catalog.example.com/v1/entities', 'https://mail.example.com/send']);
});
