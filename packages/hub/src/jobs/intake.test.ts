/** Requests across hubs (VAN-3213): a connector's intake keeps exactly the requests no item here answers, a job on intake fires once for them and again a day later, and a connector's answers name each request's work as its proof and accept it. */
import { describe, expect, test } from 'bun:test';
import { ticketItem, type Answer, type BatchItem, type Intake } from '@vantage/connectors';
import type { HttpError } from '../http.ts';
import { connectorIn } from '../sources/repo.ts';
import { ingestBatch } from '../sources/ingest.ts';
import { findItem } from '../tracking/access.ts';
import { rekind } from '../tracking/rekind.ts';
import { link, put } from '../tracking/write.ts';
import { jobsWorld } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { intakePass, INTAKE_AGAIN_HOURS, waitingIn } from './intake.ts';

const REQUESTS = 'title: Shop requests\nkind: { prefix: REQ, name: Shop requests, base: request }\nviews: []\n';
const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const floor = jobsWorld(async (t, { ada, wsId }) => {
  expect((await t.json('/api/v1/workspaces/shop-floor/documents', { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: REQUESTS }) })).status).toBe(201);
  expect((await t.json('/api/v1/workspaces/shop-floor/connectors', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Ops hub', slug: 'ops-hub', connector: 'push', clientId: 'client-ops-hub' }) })).status).toBe(201);
  const source = (await connectorIn(t.ctx.db, wsId, 'ops-hub'))!;
  return { source };
});

const asked = (key: string, title: string): Intake => ({ key, title, url: `https://ops.example.com/w/ops/work/${key}`, state: 'new', asker: 'lead@example.com', text: `---\nitem: ${key}\n---\n\n${title}.\n` });

async function world() {
  const s = await floor();
  const { t, ada } = s;
  const { source } = s.made;
  const p = ada.principal;
  const read = (intake?: Intake[], answers?: Answer[], items: BatchItem[] = []) =>
    ingestBatch(t.ctx, { source, batch: { source: 'ops-hub', observed: new Date().toISOString(), entities: [], relations: [], items, ...(intake ? { intake } : {}), ...(answers ? { answers } : {}) }, trigger: 'push', startedAt: new Date(), jobId: null, who: 'test' });
  const fires = () => t.ctx.db.query<{ cause: { intake: { requests: { connector: string; key: string }[] } }; event: { data: { trigger: Record<string, unknown> } } }>("select cause, event from job_fires where key like 'intake:%' order by at, id");
  return { ...s, source, p, read, fires };
}

describe('the intake trigger', () => {
  test('a read keeps exactly the requests no item here answers, and a job on intake fires once for them, again a day later, and never for one an item answers', async () => {
    const s = await world();
    const install = await installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'intake' } });
    await switchInstall(s.t.ctx, s.p, install.id, true);
    await s.read([asked('OPS-1', 'Show the sale price'), asked('OPS-2', 'Cache the price list')]);
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-intake' and state = 'queued'")).length).toBe(1);
    expect((await waitingIn(s.t.ctx.db, s.p.orgId, s.wsId)).map((w) => [w.key, w.ticket, w.asker])).toEqual([
      ['OPS-1', 'ticket:ops-hub#OPS-1', 'lead@example.com'],
      ['OPS-2', 'ticket:ops-hub#OPS-2', 'lead@example.com'],
    ]);

    await intakePass(s.t.ctx, s.p.orgId);
    await intakePass(s.t.ctx, s.p.orgId);
    const [fire, ...more] = await s.fires();
    expect(more).toEqual([]);
    expect(fire!.cause.intake.requests).toEqual([{ connector: 'ops-hub', key: 'OPS-1' }, { connector: 'ops-hub', key: 'OPS-2' }]);
    expect(fire!.event.data.trigger).toMatchObject({ on: 'intake', read: '/api/v1/intake?workspace=shop-floor' });

    const served = await s.t.json('/api/v1/intake?workspace=shop-floor&key=OPS-2', { headers: s.ada.headers });
    expect(served.status).toBe(200);
    expect((served.body as { requests: { key: string; text: string }[] }).requests.map((r) => [r.key, r.text])).toEqual([['OPS-2', '---\nitem: OPS-2\n---\n\nCache the price list.\n']]);

    // One request answered by its ref, the other by a came-from link to its ticket: neither waits, and no pass hands it again.
    await put(s.t.ctx, s.p, { kind: 'REQ', ref: 'OPS-1', title: 'Show the sale price on the shop page' }, 'q1');
    // The copy keeps who asked there, not who filed it here.
    expect((await s.t.ctx.db.query<{ email: string }>("select u.email from items i join users u on u.id = i.asker_id where i.key = 'REQ-1'"))[0]?.email).toBe('lead@example.com');
    await put(s.t.ctx, s.p, { kind: 'REQ', title: 'Keep the price list in a cache' }, 'q2');
    await link(s.t.ctx, s.p, 'REQ-2', { rel: 'came-from', target: 'ticket:ops-hub#OPS-2' }, 'l1');
    expect(await waitingIn(s.t.ctx.db, s.p.orgId, s.wsId)).toEqual([]);
    const listed = await s.t.json(`/api/v1/items?query=${encodeURIComponent('space: shop-floor columns: ref,came-from')}`, { headers: s.ada.headers });
    expect((listed.body as { rows: { key: string; columns: Record<string, string> }[] }).rows.map((r) => [r.key, r.columns['ref'], r.columns['came-from']]).sort()).toEqual([['REQ-1', 'OPS-1', 'none'], ['REQ-2', 'none', 'ops-hub#OPS-2']]);

    // A new one waits, is handed once, and a day on is handed again while nothing answers it; a request gone from the read is forgotten.
    await s.read([asked('OPS-3', 'A price feed')]);
    expect((await s.t.ctx.db.query('select key from hub_intake order by key')).map((r) => (r as { key: string }).key)).toEqual(['OPS-3']);
    await intakePass(s.t.ctx, s.p.orgId);
    await intakePass(s.t.ctx, s.p.orgId);
    expect((await s.fires()).map((f) => f.cause.intake.requests.map((r) => r.key))).toEqual([['OPS-1', 'OPS-2'], ['OPS-3']]);
    await s.t.ctx.db.query("update job_fires set at = at - make_interval(hours => $1) where key like 'intake:%'", [INTAKE_AGAIN_HOURS + 1]);
    await intakePass(s.t.ctx, s.p.orgId, new Date(Date.now() + 86_400_000));
    expect((await s.fires()).map((f) => f.cause.intake.requests.map((r) => r.key))).toEqual([['OPS-1', 'OPS-2'], ['OPS-3'], ['OPS-3']]);
  });

  test('requests from another hub start only a space job, and a job turned on takes up those already waiting', async () => {
    const s = await world();
    expect((await refusal(installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'intake' } }))).message).toContain('only a space job');
    await s.read([asked('OPS-1', 'Show the sale price')]);
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-intake'")).length).toBe(0);
    const install = await installJob(s.t.ctx, s.p, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'intake' } });
    expect(await intakePass(s.t.ctx, s.p.orgId)).toEqual([]);
    await switchInstall(s.t.ctx, s.p, install.id, true);
    expect((await s.t.ctx.db.query("select 1 from jobs where kind = 'job-intake' and state = 'queued'")).length).toBe(1);
  });
});

describe('answers from the hub that builds', () => {
  test('work there names each request it came from as its proof and accepts it once, and parked work names nothing', async () => {
    const s = await world();
    await put(s.t.ctx, s.p, { kind: 'REQ', title: 'Show the sale price' }, 'q1');
    await put(s.t.ctx, s.p, { kind: 'REQ', title: 'Show prices in euros' }, 'q2');
    const answer = (key: string, cls: Answer['class'], requests: string[]): Answer => ({ key, title: `Work ${key}`, url: `https://ops.example.com/w/shop/work/${key}`, class: cls, requests });
    // The connector reads each answer as a ticket in the same run, so the proof reads open there, never gone.
    const open = [ticketItem('SW-7', 'Work SW-7', 'https://ops.example.com/w/shop/work/SW-7', 'Building', undefined)];
    await s.read(undefined, [answer('SW-7', 'in-progress', ['REQ-1', 'REQ-9']), answer('SW-8', 'parked', ['REQ-2'])], open);
    await s.read(undefined, [answer('SW-7', 'in-progress', ['REQ-1', 'REQ-9']), answer('SW-8', 'parked', ['REQ-2'])], open);
    const one = (await findItem(s.t.ctx, s.p, 'REQ-1')).item;
    expect(one.state).toBe('accepted');
    expect(one.links.filter((l) => l.rel === 'proof').map((l) => l.target)).toEqual([`ticket:${s.source.id}:SW-7`]);
    const two = (await findItem(s.t.ctx, s.p, 'REQ-2')).item;
    expect(two.state).toBe('new');
    expect(two.links.filter((l) => l.rel === 'proof')).toEqual([]);
    // A request that came here from another space is found by the key it had there.
    for (const [path, body] of [['', { name: 'Front desk' }], ['/front-desk/documents', { yaml: REQUESTS.replaceAll('Shop', 'Front').replace('REQ', 'FRQ') }]] as const) expect((await s.t.json(`/api/v1/workspaces${path}`, { method: 'POST', headers: s.ada.headers, body: JSON.stringify(body) })).status).toBe(201);
    await put(s.t.ctx, s.p, { kind: 'FRQ', title: 'Round each price' }, 'q3');
    const f = await findItem(s.t.ctx, s.p, 'FRQ-1');
    await rekind(s.t.ctx, s.p, f, (await findItem(s.t.ctx, s.p, 'REQ-1')).kind, undefined);
    await s.read(undefined, [answer('SW-7', 'in-progress', ['FRQ-1'])], open);
    const three = (await findItem(s.t.ctx, s.p, 'FRQ-1')).item;
    expect([three.workspaceId === one.workspaceId, three.state, three.links.filter((l) => l.rel === 'proof').length]).toEqual([true, 'accepted', 1]);
  });
});
