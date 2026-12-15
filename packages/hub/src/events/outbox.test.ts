/** Every item, delegation, and edition event reaches the estate's broker through the outbox, in the suite's envelope (VAN-6002, Orchard decision 1008). */
import { describe, expect, test } from 'bun:test';
import { bare, world, type FakeCall, type TestApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { put, move } from '../tracking/write.ts';
import { commitStatus } from '../status/write.ts';
import { changes } from '../tracking/read.ts';
import { replaceScopes } from '../scopes/repo.ts';
import { deliverOutbox, retryAfter } from './outbox.ts';
import { parseCloudEvent, type CloudEvent } from './envelope.ts';

const WORK = `title: Shop work
kind: { prefix: SW, name: Shop work, base: work-item }
views: []
`;

/** A broker endpoint that takes events until told to refuse them. */
function endpoint() {
  const calls: FakeCall[] = [];
  let refuse = false;
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push({ url, method: init?.method ?? 'GET', headers: Object.fromEntries(new Headers(init?.headers).entries()), body: typeof init?.body === 'string' ? init.body : undefined });
      return new Response(refuse ? 'busy' : '', { status: refuse ? 503 : 202 });
    },
    { preconnect: () => undefined },
  );
  return { fetch, calls, refuse: (on: boolean) => (refuse = on) };
}

const BROKER = { BROKER: 'http', BROKER_CONFIG: JSON.stringify({ url: 'https://events.example.com/in', secret: 'broker-token' }) };

/** Ada's Shop work kind, and the broker's token in the hub's secrets. */
async function shop(t: TestApp): Promise<Record<string, never>> {
  const ada = await t.bearer('ada', { admin: true });
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'broker-token', 'tok-123');
  return {};
}
const brokered = world(shop, { env: BROKER });

async function seeded() {
  const net = endpoint();
  const t = await brokered({ fetch: net.fetch });
  const ada = await t.bearer('ada', { admin: true });
  const kept = () => t.ctx.db.query<{ id: string; type: string; attempts: number; delivered_at: Date | null; next_at: Date; last_error: string | null }>('select id, type, attempts, delivered_at, next_at, last_error from event_outbox order by created_at, id');
  const sent = (): CloudEvent<Record<string, unknown>>[] => net.calls.map((c) => parseCloudEvent(JSON.parse(c.body!)) as CloudEvent<Record<string, unknown>>);
  return { t, ada, net, kept, sent };
}

describe('events on the broker', () => {
  test('an item event is kept in the transaction that writes it, and delivered in the CloudEvents envelope with the suite attributes', async () => {
    const { t, ada, net, kept, sent } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices', owner: 'me' }, 'p1');
    await move(t.ctx, ada.principal, 'ADA-1', { to: 'doing' }, 'm1');
    // A person who starts an item holds it while they work it (VAN-3136).
    expect((await kept()).map((r) => r.type)).toEqual(['vantage.item.created', 'vantage.item.moved', 'vantage.item.held']);
    // Each commit queued one delivery for the organization, once.
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'broker' and state = 'queued'"))[0]!.n).toBe(1);
    const out = await deliverOutbox(t.ctx, ada.principal.orgId);
    expect(out).toEqual({ sent: 3, failed: 0, next: null });
    expect(net.calls[0]!.url).toBe('https://events.example.com/in');
    expect(net.calls[0]!.headers['content-type']).toBe('application/cloudevents+json; charset=utf-8');
    expect(net.calls[0]!.headers['authorization']).toBe('Bearer tok-123');
    const moved = sent()[1]!;
    expect(moved).toMatchObject({ specversion: '1.0', type: 'vantage.item.moved', subject: 'ADA-1', source: `${t.ctx.config.PUBLIC_URL}/orgs/${ada.principal.orgId}`, datacontenttype: 'application/json', actor: `person:${ada.principal.userId}`, authority: `person:${ada.principal.userId}`, cause: 'request:m1', effects: 'ADA-1' });
    expect(moved.data).toMatchObject({ item: 'ADA-1', kind: 'ada/shop-work', state: 'doing', class: 'in-progress', from: 'open', to: 'doing', owner: `user:${ada.principal.userId}`, suite: { actor: `person:${ada.principal.userId}`, effects: ['ADA-1'] } });
    expect(Object.keys(moved).filter((k) => !['specversion', 'id', 'source', 'type', 'subject', 'time', 'datacontenttype', 'data'].includes(k)).sort()).toEqual(['actor', 'authority', 'cause', 'effects']);
    // The event's id is the feed's own, so a receiver that also reads the change feed stores it once.
    const feed = await changes(t.ctx, ada.principal, { after: 0, limit: 10 });
    expect(feed.changes.map((e) => e.type)).toEqual(['created', 'moved', 'held']);
    expect((await kept()).every((r) => r.delivered_at !== null)).toBe(true);
  });

  test('a refused delivery waits for its next try, longer each time, and is sent once the broker takes it', async () => {
    const { t, ada, net, kept } = await seeded();
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    // The worker has taken the delivery the commit queued.
    await t.ctx.db.query("update jobs set state = 'running' where kind = 'broker'");
    net.refuse(true);
    // A clock just past the event's own time, which the store sets from the real one, so it is due.
    const now = new Date(Date.now() + 1_000);
    const first = await deliverOutbox(t.ctx, ada.principal.orgId, now);
    expect(first).toEqual({ sent: 0, failed: 1, next: new Date(now.getTime() + retryAfter(1) * 1000) });
    const [row] = await kept();
    expect(row).toMatchObject({ attempts: 1, delivered_at: null, last_error: '503 busy' });
    // Not due yet: nothing is sent.
    expect((await deliverOutbox(t.ctx, ada.principal.orgId, new Date(now.getTime() + 5_000))).failed).toBe(0);
    const second = await deliverOutbox(t.ctx, ada.principal.orgId, new Date(now.getTime() + 15_000));
    expect(second.next).toEqual(new Date(now.getTime() + 15_000 + retryAfter(2) * 1000));
    expect(retryAfter(2)).toBe(2 * retryAfter(1));
    // The next delivery is queued for when the event is due.
    expect((await t.ctx.db.query<{ run_at: Date }>("select run_at from jobs where kind = 'broker' and state = 'queued'")).map((j) => new Date(j.run_at))).toEqual([first.next!]);
    net.refuse(false);
    expect((await deliverOutbox(t.ctx, ada.principal.orgId, new Date(now.getTime() + 60_000))).sent).toBe(1);
    expect((await kept())[0]).toMatchObject({ attempts: 3, last_error: null });
    expect(net.calls).toHaveLength(3);
    expect(new Set(net.calls.map((c) => JSON.parse(c.body!).id)).size).toBe(1);
  });

  test('a published status edition goes onto the broker with its words and facts, so an estate can post it to its people', async () => {
    const { t, ada, kept, sent } = await seeded();
    await replaceScopes(t.ctx.db, ada.principal.orgId, 'hub', [{ id: 'shop', name: 'Shop', kind: 'program', steward: 'ada@example.com', facets: [], profile: {}, topics: {} }]);
    await commitStatus(t.ctx, ada.principal, 'shop', '---\nstatus: shop\n---\n\n## Words\n\nA quiet week.\n');
    await commitStatus(t.ctx, ada.principal, 'shop', '---\nstatus: shop\nstate: published\n---\n\n## Words\n\nA quiet week.\n');
    expect((await kept()).map((r) => r.type)).toEqual(['vantage.status.started', 'vantage.status.published']);
    await deliverOutbox(t.ctx, ada.principal.orgId);
    const pub = sent()[1]!;
    expect(pub).toMatchObject({ type: 'vantage.status.published', subject: 'status/shop@1', effects: 'status/shop@1' });
    expect(pub.data).toMatchObject({ scope: 'shop', name: 'Shop', edition: 1, state: 'published', words: 'A quiet week.', title: 'Shop: status edition 1', link: `${t.ctx.config.PUBLIC_URL}/status/shop` });
  });

  test('with no broker set, a commit keeps nothing for one and queues no delivery', async () => {
    const t = await bare();
    await shop(t);
    const ada = await t.bearer('ada', { admin: true });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Cache the prices' }, 'p1');
    expect(await t.ctx.db.query('select id from event_outbox')).toEqual([]);
    expect((await t.ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where kind = 'broker'"))[0]!.n).toBe(0);
  });
});
