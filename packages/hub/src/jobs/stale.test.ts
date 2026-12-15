/** The recheck net (VAN-0007, VAN-3111): a workspace job on stale work fires once for each change, judges the version it read, and is counted when a person overturns it. */
import { describe, expect, test } from 'bun:test';
import { RECORD } from '../decisions/test-kit.ts';
import { updateDecision } from '../decisions/write.ts';
import type { Decision } from '../decisions/types.ts';
import type { HttpError } from '../http.ts';
import { SHAPED } from '../tracking/footing-kit.ts';
import { approvalBar } from '../tracking/gate.ts';
import { holds } from '../tracking/recheck.ts';
import { find } from '../tracking/read.ts';
import { link, move, put } from '../tracking/write.ts';
import { jobsWorld } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { hubCounts } from './meter.ts';
import { stalePass } from './stale.ts';

const TEAM = 'title: Team work\nkind: { prefix: TW, name: Team work, base: agentic-work, parts: [TW] }\nviews: []\n';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

/** A job hub whose shop floor keeps a registry and TW-2 and TW-3 approved under TW-1, both resting on one record. */
const floor = jobsWorld(async (t, { ada }) => {
  const p = ada.principal;
  const call = (path: string, body: unknown) => t.json(path, { method: 'POST', headers: ada.headers, body: JSON.stringify(body) });
  expect((await call('/api/v1/workspaces/shop-floor/registries', { prefix: 'SHOP', name: 'Shop decisions' })).status).toBe(201);
  const one = (await call('/api/v1/registries/SHOP/decisions', RECORD)).body['decision'] as Decision;
  expect((await call('/api/v1/workspaces/shop-floor/documents', { yaml: TEAM })).status).toBe(201);
  await put(t.ctx, p, { kind: 'TW', title: 'Orders are safe', owner: 'me', body: 'Done when no order is lost.' }, 'w1');
  for (const [n, title] of [[2, 'Queue the orders'], [3, 'Retry a lost order']] as const) {
    await put(t.ctx, p, { kind: 'TW', title, owner: 'me', parent: 'TW-1', delegate: true, labels: { size: 'small' }, body: SHAPED }, `w${n}`);
    await link(t.ctx, p, `TW-${n}`, { rel: 'decision', target: one.ref }, `l${n}`);
    await move(t.ctx, p, `TW-${n}`, { to: 'shaping' }, `s${n}`);
    await move(t.ctx, p, `TW-${n}`, { to: 'ready' }, `r${n}`);
  }
  return { one };
});

/** That floor with a recheck install on stale work, on unless asked off. */
async function world(opts: { on?: boolean } = {}) {
  const s = await floor();
  const { t, ada } = s;
  const p = ada.principal;
  const { one } = s.made;
  const install = await installJob(t.ctx, p, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'stale' } });
  if (opts.on !== false) await switchInstall(t.ctx, p, install.id, true);
  const ruled = (patch: Record<string, unknown>) => updateDecision(t.ctx, p, one.ref, patch, 'author', { ruled: true });
  const fires = () => t.ctx.db.query<{ run: string; key: string; event: { data: { trigger: Record<string, unknown> } } }>("select run, key, event from job_fires where key like 'stale:%' order by at, id");
  const stale = async () => (await find(t.ctx, p, { kinds: ['TW'], fact: 'stale' })).rows.map((r) => r.key);
  return { ...s, p, one, install, ruled, fires, stale };
}

describe('the stale trigger', () => {
  test('a change queues one pass, and the pass fires once for the change, never once for each item, and never again for the same version', async () => {
    const s = await world();
    await s.ruled({ decision: 'Orders go through a queue now.', message: 'orders queue first' });
    expect((await s.stale()).sort()).toEqual(['TW-2', 'TW-3']);
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-stale' and state = 'queued'")).length).toBe(1);
    await stalePass(s.t.ctx, s.p.orgId);
    await stalePass(s.t.ctx, s.p.orgId);
    const [fire, ...more] = await s.fires();
    expect(more).toEqual([]);
    const trigger = fire!.event.data.trigger;
    expect(trigger).toMatchObject({ on: 'stale', change: s.one.ref, items: 2, read: `?rests-on: ${s.one.ref} is: stale` });
    expect(String(trigger['version'])).toMatch(/^[0-9a-f]{32}$/);
    expect(JSON.stringify(trigger).length).toBeLessThan(300);

    await s.ruled({ decision: 'Orders go through two queues now.' });
    await stalePass(s.t.ctx, s.p.orgId);
    expect((await s.fires()).length).toBe(2);
  });

  test('an install that is off, or none, fires nothing; and only a space job takes the trigger', async () => {
    const s = await world({ on: false });
    expect((await refusal(installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'stale' } }))).message).toContain('only a space job');
    await s.ruled({ decision: 'Orders go through a queue now.' });
    expect(await stalePass(s.t.ctx, s.p.orgId)).toEqual([]);
    expect(await s.fires()).toEqual([]);
  });
});

describe("a run's verdict", () => {
  test('judges the version it read; a later move is refused, for the run that move fires', async () => {
    const s = await world();
    await s.ruled({ decision: 'Orders go through a queue now.' });
    await stalePass(s.t.ctx, s.p.orgId);
    const read = String((await s.fires())[0]!.event.data.trigger['version']);
    await s.ruled({ decision: 'Orders go through two queues now.' });
    const no = await refusal(holds(s.t.ctx, s.p, 'TW-2', { change: s.one.ref, version: read }, 'v1'));
    expect(no.status).toBe(409);
    expect(no.message).toContain('moved again since the version you read');
    await stalePass(s.t.ctx, s.p.orgId);
    const now = String((await s.fires())[1]!.event.data.trigger['version']);
    expect((await holds(s.t.ctx, s.p, 'TW-2', { change: s.one.ref, version: now, note: 'A second queue changes nothing here.' }, 'v2')).line).toContain(`TW-2 still holds: judged ${s.one.ref}`);
    expect((await refusal(holds(s.t.ctx, s.p, 'TW-2', { change: s.one.ref, version: now }, 'v3'))).message).toContain('judged already');
    expect(await s.stale()).toEqual(['TW-3']);
  });

  test('is counted, and so is each one a person overturns by sending the item back to be shaped', async () => {
    const s = await world();
    await s.ruled({ decision: 'Orders go through a queue now.' });
    await stalePass(s.t.ctx, s.p.orgId);
    const { run, event } = (await s.fires())[0]!;
    // The run acts as its template's agent, through the token an admin made for it, and names its run.
    const minted = await s.t.json('/api/v1/tokens', { method: 'POST', headers: s.ada.headers, body: JSON.stringify({ name: 'tidy', kind: 'automation', workspace: 'installs', role: 'author', agent: 'tidy-up' }) });
    const job = { authorization: `Bearer ${minted.body['token'] as string}`, 'x-vantage-install': s.install.id, 'x-vantage-run': run };
    for (const key of ['TW-2', 'TW-3']) {
      const r = await s.t.json(`/api/v1/items/${key}/holds`, { method: 'POST', headers: { ...job, 'idempotency-key': `j-${key}` }, body: JSON.stringify({ change: s.one.ref, version: String(event.data.trigger['version']) }) });
      expect(r.status).toBe(200);
    }
    await move(s.t.ctx, s.p, 'TW-3', { to: 'shaping', note: 'A queue changes how this retries.' }, 'back');
    expect((await hubCounts(s.t.ctx, s.p.orgId, [s.install.id])).get(s.install.id)).toMatchObject({ verdicts: 2, overturned: 1 });
  });

  test("a job's agent never approves, whatever the kind lets agents do", () => {
    const move = { from: 'shaping', to: 'ready', label: 'approve', approval: true } as Parameters<typeof approvalBar>[0];
    const item = { key: 'TW-2', askerId: 'u1', askerAgent: null, submitted: null } as unknown as Parameters<typeof approvalBar>[1];
    expect(approvalBar(move, item, { userId: 'u2', teamIds: [], role: 'author', agent: true, agentId: 'a1' })).toBeUndefined();
    expect(approvalBar(move, item, { userId: 'u2', teamIds: [], role: 'author', agent: true, agentId: 'a1', job: true })).toContain('a job never approves TW-2');
  });
});
