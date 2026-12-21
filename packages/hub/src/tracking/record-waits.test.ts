/** An item waits on a proposed record, and goes on once it is ruled (VAN-3156). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { RECORD } from '../decisions/test-kit.ts';
import { ruleDecision } from '../decisions/rule.ts';
import type { Decision } from '../decisions/types.ts';
import { itemOutline } from '../text/items.ts';
import { findItem } from './access.ts';
import { hasFact } from './facts.ts';
import { frontierOf } from './frontier.ts';
import { queue } from './queue.ts';
import { RECORD_ASK } from './record-waits.ts';
import { NOBODY_LOOKED } from './waited.ts';
import { holds } from './recheck.ts';
import { link, put } from './write.ts';


const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: agentic-work, parts: [SW] }\nviews: []\n';

const base = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  expect((await t.json(`/api/v1/workspaces/${ws.slug}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'SHOP', name: 'Shop decisions' }) })).status).toBe(201);
  const record = async (): Promise<Decision> => {
    const r = await t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...RECORD, status: 'proposed', deciders: ['ada@example.com'] }) });
    expect(r.status).toBe(201);
    return r.body['decision'] as Decision;
  };
  const p = ada.principal;
  const proposed = await record();
  expect(proposed.status).toBe('proposed');
  await put(t.ctx, p, { kind: 'SW', title: 'Move the orders writes to the Shop API', owner: 'me' }, 'p1');
  return { ada, p, proposed, ws };
});

async function seeded() {
  const t = await base();
  const { ada, p, proposed, ws } = t.made;
  const record = async (): Promise<Decision> => {
    const r = await t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...RECORD, status: 'proposed', deciders: ['ada@example.com'] }) });
    expect(r.status).toBe(201);
    return r.body['decision'] as Decision;
  };
  const item = async () => (await findItem(t.ctx, p, 'ADA-1')).item;
  const events = async () => (await t.ctx.db.query<{ type: string; data: Record<string, unknown> }>("select e.type, e.data from item_events e join items i on i.id = e.item_id where i.key = 'ADA-1' order by e.position")).filter((e) => ['waited', 'asked', 'noted'].includes(e.type));
  return { t, p, ws, proposed, record, item, events };
}

describe('an item that waits on a proposed record', () => {
  test('keeps the wait by the record id, is blocked, and its next turn names the record and who rules it', async () => {
    const w = await seeded();
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref }, 'l1');
    expect((await w.item()).links).toContainEqual({ rel: 'waits-on', target: `record:${w.proposed.id}` });
    expect(await hasFact(w.t.ctx.db, (await w.item()).id, 'blocked')).toBe(true);
    expect(await itemOutline(w.t.ctx, w.p, 'ADA-1')).toContain(`the record it waits on: ${w.proposed.ref}, for ada@example.com to rule on it`);
  });

  test('goes on once the record is accepted: one waited event, free to start, and no question', async () => {
    const w = await seeded();
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref }, 'l1');
    await ruleDecision(w.t.ctx, w.p, w.proposed.ref, { accept: true });
    const id = (await w.item()).id;
    expect(await hasFact(w.t.ctx.db, id, 'blocked')).toBe(false);
    expect(await hasFact(w.t.ctx.db, id, 'freed')).toBe(true);
    expect(await w.events()).toEqual([{ type: 'waited', data: expect.objectContaining({ type: 'waited', target: w.proposed.ref, state: 'accepted', well: true }) }]);
    expect((await w.item()).questions).toEqual([]);
  });

  test('a declined record ends the wait and asks the owner what follows, with the reason and its link', async () => {
    const w = await seeded();
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref }, 'l1');
    await ruleDecision(w.t.ctx, w.p, w.proposed.ref, { decline: 'Orders stay where they are this year.' });
    expect(await hasFact(w.t.ctx.db, (await w.item()).id, 'blocked')).toBe(false);
    const [waited, asked] = await w.events();
    expect(waited).toEqual({ type: 'waited', data: expect.objectContaining({ state: 'declined', well: false }) });
    expect(asked?.type).toBe('asked');
    const text = String(asked?.data['text']);
    expect(text).toContain(`**${w.proposed.ref} (${w.proposed.title}) was declined.**`);
    expect(text).toContain('Orders stay where they are this year.');
    expect(text).toContain(`/w/${w.ws.slug}/decisions/${w.proposed.ref}`);
    // It names the record by its title, whose words the reason is, and that no agent looked (VAN-3162).
    expect(text).toContain('Whoever turned it down said: declined: Orders stay where they are this year.');
    expect(text).toContain(NOBODY_LOOKED);
  });

  test('a declined record on an item delegated to agents asks nobody: its next run hears it, and the queue offers it (VAN-3162)', async () => {
    const w = await seeded();
    await put(w.t.ctx, w.p, { item: 'ADA-1', delegate: true }, 'd1');
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref }, 'l1');
    await ruleDecision(w.t.ctx, w.p, w.proposed.ref, { decline: 'Orders stay where they are this year.' });
    const [waited, noted, ...rest] = await w.events();
    expect(waited).toEqual({ type: 'waited', data: expect.objectContaining({ state: 'declined', well: false }) });
    expect(rest).toEqual([]);
    expect(noted).toEqual({ type: 'noted', data: expect.objectContaining({ to: 'next' }) });
    const text = String(noted?.data['text']);
    expect(text).toContain(`**${w.proposed.ref} was declined.** It waited on: ${w.proposed.ref} (${w.proposed.title}). Whoever turned it down said: declined: Orders stay where they are this year.`);
    expect(text).toContain(RECORD_ASK.agents);
    expect((await w.item()).questions).toEqual([]);
    expect((await queue(w.t.ctx, w.p)).cards.find((c) => c.key === 'ADA-1')?.next).toContain(`${w.proposed.ref} was declined`);
  });

  test('a record already ruled is refused, by its status', async () => {
    const w = await seeded();
    await ruleDecision(w.t.ctx, w.p, w.proposed.ref, { accept: true });
    await expect(link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref }, 'l1')).rejects.toThrow(`${w.proposed.ref} is accepted: only a proposed record is waited on`);
  });

  test("a parent's frontier names the record its part waits on, and unlinking it by citation frees the part", async () => {
    const w = await seeded();
    await put(w.t.ctx, w.p, { kind: 'SW', title: 'The orders move', owner: 'me' }, 'p2');
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'part-of', target: 'ADA-2' }, 'l0');
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref }, 'l1');
    const frontier = await frontierOf(w.t.ctx, w.p, await findItem(w.t.ctx, w.p, 'ADA-2'));
    expect(frontier.waits.map((x) => x.on)).toEqual([[w.proposed.ref]]);
    await link(w.t.ctx, w.p, 'ADA-1', { rel: 'waits-on', target: w.proposed.ref, remove: true }, 'l2');
    expect(await hasFact(w.t.ctx.db, (await w.item()).id, 'blocked')).toBe(false);
  });
});

describe('a decision holds its ground (VAN-0025)', () => {
  test('a proposed record holds only the work that cites what it amends; work that stands leaves; accepting it sends the rest back', async () => {
    const w = await seeded();
    const make = async (status: 'accepted' | 'proposed', amends: Decision[] = []): Promise<Decision> => {
      const r = await w.t.json('/api/v1/registries/SHOP/decisions', { method: 'POST', headers: w.t.made.ada.headers, body: JSON.stringify({ ...RECORD, status, deciders: ['ada@example.com'] }) });
      expect(r.status).toBe(201);
      const d = r.body['decision'] as Decision;
      // A record that amends another, as one written before amending stopped (VAN-3087) still does.
      if (amends.length) await w.t.ctx.db.query('update decisions set amends = $2::jsonb where id = $1', [d.id, JSON.stringify(amends.map((x) => x.id))]);
      return d;
    };
    const ground = await make('accepted');
    await put(w.t.ctx, w.p, { kind: 'SW', title: 'Route the refunds through the Shop API', owner: 'me', body: `Built on ${ground.ref}.` }, 'p2');
    await put(w.t.ctx, w.p, { kind: 'SW', title: 'Log every orders write', owner: 'me', body: `Follows ${ground.ref}.` }, 'p3');
    const pivot = await make('proposed', [ground]);
    const id = async (key: string) => (await findItem(w.t.ctx, w.p, key)).item.id;
    const blocked = async (key: string) => hasFact(w.t.ctx.db, await id(key), 'blocked');
    // Nobody linked a wait: the hub found the work by what it cites, and left the unrelated item alone.
    expect([await blocked('ADA-1'), await blocked('ADA-2'), await blocked('ADA-3')]).toEqual([false, true, true]);
    await holds(w.t.ctx, w.p, 'ADA-3', { change: pivot.ref, note: 'Logging stands either way.' }, 'h1');
    expect(await blocked('ADA-3')).toBe(false);
    await ruleDecision(w.t.ctx, w.p, pivot.ref, { accept: true });
    expect(await blocked('ADA-2')).toBe(false);
    const said = async (key: string) => (await w.t.ctx.db.query<{ text: string }>("select coalesce(e.data ->> 'note', e.data ->> 'text', '') as text from item_events e where e.item_id = $1 and e.type in ('noted', 'moved')", [await id(key)])).map((e) => e.text).join('\n');
    expect(await said('ADA-2')).toContain(pivot.ref);
    expect(await said('ADA-3')).not.toContain(pivot.ref);
  });
});
