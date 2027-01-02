/** The people of a service desk (VAN-5108): what their standing opens and what it never does, and who gets the next ticket. */
import { describe, expect, test } from 'bun:test';
import { agent } from '../mcp/testing.ts';
import { pageModel, world } from '../testing.ts';

/** Ada owns two spaces that take requests; Gus and Fay work both desks and Hal runs the first, none of them a member. Bob asks, and Cy is on no desk. */
const shop = world(async (t) => {
  const [ada, bob, cy, gus, fay, hal] = [await t.bearer('ada', { admin: true }), await t.bearer('bob'), await t.bearer('cy'), await t.bearer('gus'), await t.bearer('fay'), await t.bearer('hal')];
  const send = async (who: { headers: Record<string, string> }, path: string, method: string, body: unknown): Promise<Record<string, unknown>> => {
    const r = await t.json(path, { method, headers: { ...who.headers, 'idempotency-key': JSON.stringify(body) }, body: JSON.stringify(body) });
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    return r.body as Record<string, unknown>;
  };
  for (const [name, prefix] of [['Shop', 'ASK'], ['Harbor', 'HAR']] as const) {
    await send(ada, '/api/v1/workspaces', 'POST', { name });
    await send(ada, `/api/v1/workspaces/${name.toLowerCase()}/documents`, 'POST', { yaml: `title: ${name} requests\nkind: { prefix: ${prefix}, name: ${name} requests, base: request }\nviews: []\n` });
    await send(ada, `/api/v1/workspaces/${name.toLowerCase()}/documents`, 'POST', { yaml: `title: ${name} plans\nkind: { prefix: ${prefix}P, name: ${name} plans, base: task }\nviews: []\n` });
    await send(ada, `/api/v1/workspaces/${name.toLowerCase()}/desk`, 'PUT', { agents: ['gus@example.com', 'fay@example.com'], ...(name === 'Shop' ? { managers: ['hal@example.com'] } : {}) });
  }
  for (const [kind, title] of [['ASK', 'Price labels print half'], ['HAR', 'The dock light is out'], ['ASK', 'Till 3 will not open']] as const) await send(bob, '/api/v1/items', 'PUT', { kind, title, body: 'It stopped this morning.' });
  return { ada, bob, cy, gus, fay, hal };
});

type Hub = Awaited<ReturnType<typeof shop>>;
type Who = { headers: Record<string, string> };
const status = async (t: Hub, who: Who, path: string): Promise<number> => (await t.json(path, { headers: who.headers })).status;
const queue = async (t: Hub, who: Who) => (await pageModel(t, '/desk', who.headers, 'service-desk')).view.tickets;
/** A person's own press, as their browser sends it: a word on a token is their agent's. */
const press = (t: Hub, who: string): Record<string, string> => ({ 'x-forwarded-user': who, 'x-forwarded-email': `${who}@example.com`, origin: t.ctx.config.PUBLIC_URL, 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID() });
const take = async (t: Hub, who: Who, ticket?: string): Promise<string | null> => (await t.json('/api/v1/service-desk/take', { method: 'POST', headers: who.headers, body: JSON.stringify(ticket ? { ticket } : {}) })).body['href'] as string | null;

describe('the people of a desk', () => {
  test('read and answer every desk they work from one queue, and open nothing else of its space', async () => {
    const t = await shop();
    const { gus, hal } = t.made;
    const rows = await queue(t, gus);
    expect(rows.map((r) => [r.title, r.desk, r.owner])).toEqual([['Price labels print half', 'Shop', undefined], ['The dock light is out', 'Harbor', undefined], ['Till 3 will not open', 'Shop', undefined]]);
    // Hal runs one desk alone, so the other's ticket is not his to see.
    expect((await queue(t, hal)).map((r) => r.title)).toEqual(['Price labels print half', 'Till 3 will not open']);
    expect(await status(t, hal, '/w/harbor/work/HAR-1')).toBeGreaterThanOrEqual(400);
    const a = await agent(t, gus.headers);
    expect(await a.call('vantage_read', { addresses: ['ASK-1'] })).toContain('It stopped this morning.');
    for (const closed of ['/w/shop', '/w/shop/shop-plans', '/api/v1/workspaces/shop/documents', '/api/v1/workspaces/shop/members']) expect([closed, (await status(t, gus, closed)) >= 400]).toEqual([closed, true]);
    const plan = await t.json('/api/v1/items', { method: 'PUT', headers: { ...gus.headers, 'idempotency-key': 'plan' }, body: JSON.stringify({ kind: 'ASKP', title: 'Move the till', body: 'To the door.' }) });
    expect(plan.status).toBe(403);
  });

  test('are the only ones the Desk and its tickets open for, and only its owner names them', async () => {
    const t = await shop();
    const { bob, cy, gus } = t.made;
    for (const who of [bob, cy]) expect([await status(t, who, '/desk'), (await t.json('/api/v1/service-desk/take', { method: 'POST', headers: who.headers, body: '{}' })).status]).toEqual([404, 403]);
    expect(await status(t, cy, '/w/shop/work/ASK-1')).toBeGreaterThanOrEqual(400);
    const add = await t.json('/api/v1/workspaces/shop/desk', { method: 'PUT', headers: gus.headers, body: JSON.stringify({ agents: ['cy@example.com'] }) });
    expect(add.status).toBeGreaterThanOrEqual(403);
  });

  test('never get the same ticket twice, and one taken off the desk loses it at once', async () => {
    const t = await shop();
    const { ada, gus, fay } = t.made;
    const first = (await queue(t, gus))[0]!.id;
    // Both press the same first row at once: one gets it, and the other the next one.
    const got = await Promise.all([take(t, gus, first), take(t, fay, first)]);
    expect(new Set(got).size).toBe(2);
    expect(got).toContain('/w/shop/work/ASK-1');
    expect((await queue(t, gus)).filter((r) => r.mine)).toHaveLength(1);
    await t.json('/api/v1/workspaces/shop/desk', { method: 'PUT', headers: ada.headers, body: JSON.stringify({ remove: ['gus@example.com'] }) });
    expect((await queue(t, gus)).map((r) => r.title)).toEqual(['The dock light is out']);
  });

  test('end a reply with what happens next: a wait leaves their list until its day or the customer\'s word, a promise stands by its time, and a ticket nobody had is the one\'s who answered', async () => {
    const t = await shop();
    const { gus, fay, cy } = t.made;
    const mine = async () => (await queue(t, gus)).map((r) => [r.title, r.owed!.what, r.waits ?? false, r.owner ? 'owned' : 'nobody']);
    const reply = async (who: string, key: string, then?: unknown) => t.json(`/api/v1/items/${key}/notes`, { method: 'POST', headers: press(t, who), body: JSON.stringify({ text: 'Is the light red?', audience: 'public', ...(then ? { then } : {}) }) });
    const ahead = (hours: number): string => new Date(Date.now() + hours * 3_600_000).toISOString();

    expect((await reply('gus', 'ASK-1', { what: 'wait', at: ahead(30) })).status).toBeLessThan(300);
    expect(await mine()).toContainEqual(['Price labels print half', 'chase', true, 'owned']);
    // The day it was set to comes: it stands in the list again, late, and nobody pressed a thing.
    await t.ctx.db.query(`update item_rows set next = jsonb_set(next, '{at}', '"2026-01-05T10:00:00.000Z"') where key = 'ASK-1'`);
    expect((await mine())[0]).toEqual(['Price labels print half', 'chase', false, 'owned']);
    // The customer writes: it is the desk's turn at once.
    await reply('gus', 'ASK-1', { what: 'wait', at: ahead(30) });
    expect((await reply('bob', 'ASK-1')).status).toBeLessThan(300);
    expect(await mine()).toContainEqual(['Price labels print half', 'word', false, 'owned']);

    // More words from a customer nobody answered yet are theirs, and the first answer is still owed.
    await reply('bob', 'ASK-2');
    expect(await mine()).toContainEqual(['Till 3 will not open', 'answer', false, 'nobody']);
    await reply('gus', 'ASK-2', { what: 'write', at: ahead(1) });
    expect((await queue(t, gus)).find((r) => r.key === 'ASK-2')?.says).toStartWith('You said you would write by');
    // A time that passed, and a next step from someone who works no desk, are refused.
    expect((await reply('gus', 'ASK-2', { what: 'write', at: ahead(-1) })).status).toBe(400);
    expect((await reply('bob', 'ASK-2', { what: 'wait' })).status).toBeGreaterThanOrEqual(400);

    // Handed on, always with why: to someone on the desk, who reads it, and to another desk, where it is a ticket of its own.
    const hand = (who: Who, body: unknown) => t.json('/api/v1/service-desk/hand', { method: 'POST', headers: { ...who.headers, 'idempotency-key': JSON.stringify(body) }, body: JSON.stringify(body) });
    expect((await hand(gus, { ticket: 'ASK-1', to: 'fay@example.com', why: ' ' })).status).toBe(400);
    expect((await hand(cy, { ticket: 'ASK-1', to: 'fay@example.com', why: 'Mine now' })).status).toBeGreaterThanOrEqual(400);
    expect((await hand(gus, { ticket: 'ASK-1', to: 'cy@example.com', why: 'You know it' })).status).toBe(404);
    expect((await hand(gus, { ticket: 'ASK-1', to: 'fay@example.com', why: 'You know this printer' })).status).toBe(200);
    expect((await queue(t, fay)).find((r) => r.key === 'ASK-1')?.mine).toBe(true);
    const page = (await pageModel(t, '/w/shop/work/ASK-1', fay.headers, 'ticket')).view;
    expect(page.said.map((s) => s.to)).toContain('team');
    expect(JSON.stringify(page.said)).toContain('You know this printer');
    expect((await hand(gus, { ticket: 'ASK-1', to: 'harbor', why: 'It is at the dock' })).status).toBe(200);
    expect((await queue(t, gus)).filter((r) => r.title === 'Price labels print half').map((r) => r.desk)).toEqual(['Harbor']);
  });
});
