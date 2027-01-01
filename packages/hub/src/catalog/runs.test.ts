/** An item waits on a run in the catalog, hears its end as a hint, and goes on (ORC-1019). */
import { describe, expect, test } from 'bun:test';
import { world, TEST_MODULE_ROLE, type FakeCall } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { itemOutline } from '../text/items.ts';
import { findItem } from '../tracking/access.ts';
import { hasFact } from '../tracking/facts.ts';
import { ask } from '../tracking/questions.ts';
import { link, put } from '../tracking/write.ts';
import { proveItems } from '../tracking/commits.ts';
import { queue } from '../tracking/queue.ts';
import { NOBODY_LOOKED } from '../tracking/waited.ts';
import { readRun, RUN_ASK, runCause, runsNet, RUNS_EVENT } from './runs.ts';
import { actedOn, readWaits, waitingElsewhere } from './waits.ts';
import { relatedOf } from '../tracking/related.ts';
import { backOf } from '../tracking/waking.ts';

const ASK = { url: 'https://catalog.example.com/', token: 'catalog-ask' };
const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work }\nviews: []\n';
const TASKS = 'title: Shop tasks\nkind: { prefix: ST, name: Shop tasks, base: work-item }\nviews: []\n';

/** A catalog whose run r1 stands in `run.state`, read for whoever the hub names. */
function catalog() {
  const calls: FakeCall[] = [];
  const run: { state: string; summary: string | null; canDecide: boolean } = { state: 'awaiting', summary: null, canDecide: true };
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: undefined });
      const json = url.includes('/v1/mine/approvals')
        ? { blueprint: 'it_approval', waiting: 1, rows: [{ key: 'orrery/run/r1', title: 'Apply: shop network', fields: { source: 'orrery', kind: 'action run', url: 'https://catalog.example.com/actions/runs/r1' }, requester: 'ada@example.com', updatedAt: '2026-12-01T10:00:00Z', actions: [] }] }
        : { id: 'r1', action: 'Apply', entityTitle: 'shop network', inputTitles: { 'zone:east': 'East zone' }, decidedBy: 'ada@example.com', state: run.state, summary: run.summary, link: 'https://catalog.example.com/actions/runs/r1', canDecide: run.canDecide, log: [] };
      return new Response(JSON.stringify(json), { status: 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls, run };
}

const gateway = world(
  async (t) => {
    const admin = await t.bearer('admin', { admin: true });
    const ada = await t.bearer('ada');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    for (const yaml of [WORK, TASKS]) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Put the shop behind the gateway', owner: 'me' }, 'p1');
    await link(t.ctx, ada.principal, 'ADA-1', { rel: 'waits-on', target: 'run:orrery#r1' }, 'l1');
    return { admin, ada, ws };
  },
  { env: { CATALOG_ASK: JSON.stringify(ASK), BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) }, fetch: catalog().fetch },
);

async function seeded() {
  const net = catalog();
  const t = await gateway({ fetch: net.fetch });
  const { admin, ada, ws } = t.made;
  const p = ada.principal;
  /** Runs the run reads the hub queued, as a worker runs them. */
  const work = async () => {
    const queued = await t.ctx.db.query<{ payload: { run: string; cause: string } }>("delete from jobs where kind = 'catalog-run' returning payload");
    return Promise.all(queued.map((j) => readRun(t.ctx, p.orgId, j.payload.run, runCause(j.payload.cause))));
  };
  const item = async () => (await findItem(t.ctx, p, 'ADA-1')).item;
  const blocked = async () => hasFact(t.ctx.db, (await item()).id, 'blocked');
  const events = async () => (await t.ctx.db.query<{ type: string; data: Record<string, unknown>; actor_kind: string }>("select e.type, e.data, e.actor_kind from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' order by e.position")).filter((e) => e.type === 'waited' || e.type === 'noted' || e.type === 'asked');
  const outbox = async () => (await t.ctx.db.query<{ type: string }>("select type from event_outbox where type = 'vantage.item.waited'")).length;
  const send = async (event: unknown) => {
    expect((await t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'catalog-client', name: 'Catalog', workspace: ws.slug, kinds: [] }) })).status).toBe(200);
    const app = await t.connector('catalog-client', { roles: [TEST_MODULE_ROLE] });
    return t.json('/api/v1/events', { method: 'POST', headers: { ...app, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify(event) });
  };
  const ended = (id: string, runs: string[]) => ({ specversion: '1.0', id, source: 'app:catalog-client', type: RUNS_EVENT, time: '2026-12-07T21:00:00Z', datacontenttype: 'application/json', data: { runs } });
  return { t, net, p, work, item, blocked, events, outbox, send, ended };
}

describe('an item that waits on a catalog run', () => {
  test('a released commit that says it fixes the item closes nothing while the run waits, and the item closes once the run ended well and its lines are met', async () => {
    const w = await seeded();
    const { t, p } = w;
    const land = (id: string, c: string, more: object) => proveItems(t.ctx, p.orgId, new Map([[id, [{ repository: 'git.example.com/shop/network', sha: c.repeat(40), at: '2026-12-07T20:00:00Z', release: { tag: `v1.0.${c}`, at: '2026-12-07T20:05:00Z' }, ...more }]]]));
    const body = '## Done when\n- A read of both shops shows the gateway on.\n- The next plan shows no changes.\n';
    await put(t.ctx, p, { kind: 'ST', title: 'Turn the gateway on', owner: 'me', body }, 'p2');
    await link(t.ctx, p, 'ADA-2', { rel: 'waits-on', target: 'run:orrery#r1' }, 'l2');
    const two = async () => (await findItem(t.ctx, p, 'ADA-2')).item;
    const id = (await two()).id;
    await land(id, '1', { closes: true });
    expect((await two()).links.filter((l) => l.rel === 'proof')).toHaveLength(2);
    expect(await two()).toMatchObject({ ticks: [] });
    expect((await two()).class).not.toBe('done');
    // Lines met one by one hold too: the yes is still part of the work.
    await land(id, '2', { meets: [1, 2] });
    expect((await two()).ticks).toHaveLength(2);
    expect((await two()).class).not.toBe('done');
    w.net.run.state = 'succeeded';
    await w.send(w.ended('e1', ['r1']));
    await w.work();
    expect((await two()).class).toBe('done');
  });

  test('a yes on its page leaves no moment that says to resume the agent that waits: it is starting back up from the yes until the run ends', async () => {
    const w = await seeded();
    const { ctx } = w.t;
    await w.work();
    await readWaits(ctx, w.p.orgId, w.p.userId, 'first');
    const back = async () => backOf(ctx, await w.item());
    // Nobody's session waits on it yet, so nothing comes back by itself.
    expect(await back()).toBeUndefined();
    await ctx.db.query("update item_rows set waiter = $1::jsonb where key = 'ADA-1'", [JSON.stringify({ run: 'run-a', userId: w.p.userId, agentId: null, at: '2026-12-07T20:00:00Z' })]);
    expect(await back()).toEqual({ soon: false, on: 'yes', what: 'Apply on shop network', yes: { mine: false, href: 'https://catalog.example.com/actions/runs/r1' } });
    await actedOn(ctx, w.p.orgId, w.p.userId, 'orrery/run/r1');
    expect(await back()).toEqual({ soon: true, on: 'job', what: 'Apply on shop network' });
    // The end is read at once, not behind the read the yes queued; then the wait is over, and the wake says the rest.
    w.net.run.state = 'succeeded';
    await w.send(w.ended('e1', ['r1']));
    expect((await ctx.db.query<{ cause: string }>("select payload ->> 'cause' as cause from jobs where kind = 'catalog-run' and run_at <= now()")).map((j) => j.cause)).toEqual(['event']);
    await w.work();
    expect(await back()).toBeUndefined();
  });

  test('is blocked, reads the run as the person who linked it, and its next turn names who decides it; it goes on when the run ended well', async () => {
    const w = await seeded();
    expect(await w.blocked()).toBe(true);
    expect(await w.work()).toEqual([{ ended: false, missed: false, items: 1 }]);
    expect(w.net.calls.at(-1)!.url).toBe('https://catalog.example.com/v1/action-runs/r1?for=ada%40example.com');
    const outline = await itemOutline(w.t.ctx, w.p, 'ADA-1');
    // Its page names the run in words while it blocks, and as over once it ended.
    const named = async () => (await relatedOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, 'ADA-1'), 20)).links.find((g) => g.label === 'Waits on')?.targets;
    expect(await named()).toMatchObject([{ text: 'Orrery run', title: 'Apply on shop network', state: { text: 'Needs a yes', cls: 'in-progress' } }]);
    expect(outline).toContain('the catalog runs it waits on: run:orrery#r1 (Apply on shop network), waiting for ada@example.com to decide it');
    // The catalog says the run ended well: one event, carried to the broker, and no longer blocked.
    w.net.run.state = 'succeeded';
    const heard = await w.send(w.ended('e1', ['r1', 'r-nobody-waits-on']));
    expect(heard.status).toBe(202);
    expect(heard.body).toMatchObject({ event: 'heard', runs: 1 });
    expect(await w.work()).toEqual([{ ended: true, missed: false, items: 1 }]);
    expect(await w.blocked()).toBe(false);
    expect(await named()).toMatchObject([{ state: { text: 'Done', cls: 'done' } }]);
    expect(await w.events()).toMatchObject([{ type: 'waited', actor_kind: 'system', data: { target: 'run:orrery#r1', state: 'succeeded', well: true, link: 'https://catalog.example.com/actions/runs/r1' } }]);
    expect(await w.outbox()).toBe(1);
    // A second event for a run already ended reads nothing again.
    await w.send(w.ended('e2', ['r1']));
    expect(await w.work()).toEqual([]);
    expect(await w.events()).toHaveLength(1);
  });

  test('a run that is declined asks the owner what follows, with the reason and the answers, and the item stays where it is', async () => {
    const w = await seeded();
    const state = (await w.item()).state;
    w.net.run.state = 'declined';
    w.net.run.summary = 'Not during the sale.';
    await w.work();
    const said = await w.events();
    expect(said.map((e) => e.type)).toEqual(['waited', 'asked']);
    // It says what was asked in plain words, whose words the reason is, and that no agent looked (VAN-3162).
    expect(String(said[1]!.data['text'])).toContain('**Apply on shop network (East zone), approved by ada@example.com was declined.** The other system said: Not during the sale.');
    expect(String(said[1]!.data['text'])).toContain(NOBODY_LOOKED);
    // The hub says why and offers both, with no pick: it has no view to recommend (VAN-3147).
    expect(said[1]!.data).toMatchObject({ header: 'A job it waited on did not finish', why: expect.stringContaining('waits on that job'), choices: [{ label: 'Ask for it again' }, { label: 'Change the work' }], to: [{ kind: 'user', id: w.p.userId }] });
    expect((said[1]!.data['choices'] as { pick?: true }[]).some((c) => c.pick)).toBe(false);
    expect(await w.blocked()).toBe(false);
    const after = await w.item();
    expect(after.state).toBe(state);
    expect(after.questions).toHaveLength(1);
    expect(await hasFact(w.t.ctx.db, after.id, 'waiting')).toBe(true);
  });

  test('a run that fails on an item delegated to agents asks nobody: its next run hears it, and the queue offers it (VAN-3162)', async () => {
    const w = await seeded();
    await put(w.t.ctx, w.p, { item: 'ADA-1', delegate: true }, 'd1');
    w.net.run.state = 'failed';
    w.net.run.summary = 'webhook answered 500';
    await w.work();
    const said = await w.events();
    expect(said.map((e) => e.type)).toEqual(['waited', 'noted']);
    expect(said[1]!.data).toMatchObject({ to: 'next' });
    const text = String(said[1]!.data['text']);
    expect(text).toContain('**run:orrery#r1 failed.** It asked for: Apply on shop network (East zone), approved by ada@example.com. The other system said: webhook answered 500 [See the job](https://catalog.example.com/actions/runs/r1).');
    expect(text).toContain(RUN_ASK.agents);
    const after = await w.item();
    expect(after.questions).toHaveLength(0);
    expect(await hasFact(w.t.ctx.db, after.id, 'waiting')).toBe(false);
    const offered = await queue(w.t.ctx, w.p);
    expect(offered.cards.map((c) => c.key)).toContain('ADA-1');
    expect(offered.cards.find((c) => c.key === 'ADA-1')?.next).toContain('run:orrery#r1 failed');
  });

  test('the net reads a run no event named, and reports its end as a missed event', async () => {
    const w = await seeded();
    await w.work();
    w.net.run.state = 'succeeded';
    await w.t.ctx.db.query("update catalog_runs set read_at = now() - interval '1 hour'");
    expect(await runsNet(w.t.ctx, w.p.orgId)).toEqual({ read: 1, missed: 1 });
    expect(await w.blocked()).toBe(false);
  });

  test('a link to a run is a wait only, and a question may not ask a person to decide one', async () => {
    const w = await seeded();
    await expect(link(w.t.ctx, w.p, 'ADA-1', { rel: 'relates', target: 'run:orrery#r2' }, 'l2')).rejects.toThrow('only ever waited on');
    await expect(link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: 'run:orrery' }, 'l3')).rejects.toThrow('a run is run:<catalog>#<id>');
    await put(w.t.ctx, w.p, { kind: 'ST', title: 'Open the gateway', owner: 'me' }, 'p2');
    await expect(ask(w.t.ctx, w.p, 'ADA-2', '**Approve [the apply](https://catalog.example.com/actions/runs/r9)?**', 'a1', { header: 'A question', why: 'The work waits on it.', words: true })).rejects.toThrow('guide#waiting-on-a-run');
  });

  test("the Inbox row of the run's approval names the item it frees", async () => {
    const w = await seeded();
    const first = await waitingElsewhere(w.t.ctx, w.p);
    expect(first?.rows).toEqual([]);
    const read = await w.t.ctx.db.query<{ payload: { user: string } }>("delete from jobs where kind = 'catalog-read' returning payload");
    const { readWaits } = await import('./waits.ts');
    await readWaits(w.t.ctx, w.p.orgId, read[0]!.payload.user, 'first');
    expect((await waitingElsewhere(w.t.ctx, w.p))?.rows[0]?.frees).toEqual([{ key: 'ADA-1', title: 'Put the shop behind the gateway' }]);
  });
});
