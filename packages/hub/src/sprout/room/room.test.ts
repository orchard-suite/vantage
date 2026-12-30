/** The room on Sprout's servers (VANW-7614): who may tell of it, what an admin may see of whose box it is, and the sums that say what fills first. */
import { afterEach, expect, test } from 'bun:test';
import type { Room, RoomBox, RoomNode } from '@vantage/host/contract';
import { pageModel } from '../../testing.ts';
import { ANA, BEN, hostBench, MACHINE } from '../hosted-bench.ts';
import { createConversation } from '../store.ts';
import { SHARED_HOST } from '../hosts.ts';
import { fits, freeOn, leaner, nextNode } from './fit.ts';
import { GB } from './keep.ts';
import { until } from '../testing.ts';
import { rack } from '../../web/sprout-console/room-racks.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

const [BUILDER, CHAT] = [{ cpu: 1.5, memory: 4 * GB }, { cpu: 0.125, memory: 1.25 * GB }];
const node = (name: string): RoomNode => ({ name, ready: true, cpu: 3.86, memory: 26 * GB, otherCpu: 0.81, otherMemory: 2 * GB });
const box = (id: string, on: string, size: typeof CHAT, more: Partial<RoomBox> = {}): RoomBox => ({ id, node: on, kind: 'conversation', since: new Date().toISOString(), keepCpu: size.cpu, keepMemory: size.memory, ...more });
const room = (boxes: readonly RoomBox[], more: Partial<Room> = {}): Room => ({
  at: new Date().toISOString(),
  nodes: [node('n1'), node('n2')],
  boxes,
  shapes: [{ mark: 'b', agents: ['coder'], ...BUILDER, held: boxes.filter((b) => b.keepCpu === 1.5 && b.kind === 'conversation').length, want: 1 }],
  spares: { floor: 1, share: 0 },
  ...more,
});

test('a builder that fits by memory and not by CPU has no room, and the start that brings a node is the one whose warm box cannot be made again', () => {
  const one = room([box('a', 'n1', BUILDER), box('c', 'n1', CHAT)]);
  const free = freeOn(one, one.nodes[0]!)!;
  expect([fits(free, BUILDER), fits(free, CHAT)]).toEqual([0, 11]);
  // Each node has room for one more: the first two starts have their warm box made again, and the third's has nowhere to stand.
  const warm = room([box('a', 'n1', BUILDER), box('w', 'n2', BUILDER, { kind: 'spare', shape: 'b' })]);
  expect(nextNode(warm, warm.shapes[0]!, 5)).toEqual({ nth: 3, why: 'warm', from: 'n2' });
  expect(nextNode({ ...warm, spares: { floor: 0, share: 0 } }, warm.shapes[0]!, 5)).toEqual({ nth: 4, why: 'box' });
  // A box that uses more than it keeps takes what it uses.
  expect(Math.round(freeOn(room([box('a', 'n1', BUILDER, { usedMemory: 7 * GB })]), node('n1'))!.memory / GB)).toBe(17);
  expect(leaner(node('n1'), BUILDER, 0.6)).toEqual({ cpu: 1, fits: 3, now: 2 });
  expect(leaner(node('n1'), BUILDER, 0.9)).toBeUndefined();
});

test("only the shared host's own line tells of the room, and the page names who is in a box and never what they talk about", async () => {
  const h = (bench = await hostBench({ shared: true }));
  const { db } = h.t.ctx;
  const ana = (await db.query<{ id: string; org: string }>("select id, org_id as org from users where email = 'ana@example.com'"))[0]!;
  const c = await createConversation(db, { orgId: ana.org, userId: ana.id }, 'claude-test', SHARED_HOST);
  await db.query("update sprout_conversation_rows set title = 'Plans for the surprise party' where id = $1", [c.id]);
  const lines = [JSON.stringify({ room: room([box('a', 'n1', CHAT, { conversation: c.id })]) })];
  const page = async (): Promise<string> => JSON.stringify((await pageModel(h.t, '/admin/sprout/service/running', ANA, 'sprout-console')).view);
  const name = (await db.query<{ name: string }>('select coalesce(display_name, email) as name from users where id = $1', [ana.id]))[0]!.name;

  expect((await h.call(ANA, `/api/v1/hosts/${MACHINE}/frames`, 'POST', { lines })).status).toBe(200);
  expect(await db.query('select 1 from sprout_rooms')).toEqual([]);

  expect((await h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines })).status).toBe(200);
  const text = await page();
  expect(text).toContain(name);
  expect(text).toContain('Sprout chat');
  expect(text).not.toContain('surprise party');
});

test('a box that uses more CPU than it keeps shows the rest as borrowed, on an empty node and beside a neighbor that keeps it all', () => {
  const drawn = (boxes: readonly RoomBox[]) => {
    const r = room(boxes);
    return rack({ room: r, owners: new Map(), shapes: () => new Set(['builder']), names: new Map() }, r.nodes[0]!);
  };
  const busy = box('a', 'n1', BUILDER, { usedCpu: 2.1, usedMemory: GB });
  const alone = drawn([busy]);
  expect(alone.bricks[1]).toMatchObject({ cores: '2.1 used', coresSmall: '1.5 kept', lent: { label: '+0.6' } });
  // What is borrowed is still free to keep.
  expect(alone.free).toMatchObject({ cpu: '1.5 free', cpuSmall: '0.6 lent' });
  const beside = drawn([busy, box('w', 'n1', BUILDER, { kind: 'spare' })]);
  expect(beside.bricks[1]!.lent).toEqual(alone.bricks[1]!.lent!);
  // The last box on a full node has no space above it, so its own words say it.
  const last = drawn([box('0', 'n1', BUILDER, { since: '2020-01-01T00:00:00Z' }), busy]).bricks[2]!;
  expect(last.coresSmall).toBe('0.6 over');
  expect(last.lent?.at[1] ?? 100).toBeLessThanOrEqual(100);
});

test('nodes the host may not read are said to be not told, never no nodes, no warm box, or a person who waits', async () => {
  const h = (bench = await hostBench({ shared: true }));
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  const { node: _a, ...person } = box('a', 'n1', CHAT, { since });
  const { node: _w, ...spare } = box('w', 'n1', CHAT, { since, kind: 'spare' });
  const tell = async (r: Room): Promise<unknown> => h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: [JSON.stringify({ room: r })] });
  const page = async (path: string): Promise<string> => JSON.stringify((await pageModel(h.t, path, ANA, 'sprout-console')).view);

  await tell(room([person, spare], { nodes: [], unread: ['nodes', 'scale'] }));
  const text = await page('/admin/sprout/service/running');
  expect(text).toContain('"label":"Nodes","value":"Not told"');
  expect(text).toContain('"label":"Warm boxes","value":"1"');
  expect(text).not.toMatch(/Waiting|Waits for one|0 run|Steady|None is ready/);
  expect(await page('/admin/sprout/service')).not.toContain('0 of 0');
  expect(await h.t.ctx.db.query('select 1 from sprout_room_slots')).toEqual([]);

  // The same boxes where the nodes were read: the person waits.
  await tell(room([person, spare]));
  expect(await page('/admin/sprout/service/running')).toMatch(/Waits for one/);
  expect(await h.t.ctx.db.query('select waited from sprout_room_slots')).toEqual([{ waited: 1 }]);
});

/** Reads an open stream into words until it is closed. */
async function hears(h: NonNullable<typeof bench>, path: string, headers: Record<string, string>): Promise<{ readonly said: () => string; readonly close: () => void }> {
  const gone = new AbortController();
  const res = await h.t.app.request(path, { headers: { ...headers, accept: 'text/event-stream' }, signal: gone.signal });
  expect(res.status).toBe(200);
  let said = '';
  const words = new TextDecoder();
  void (async () => {
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) said += words.decode(part);
  })().catch(() => undefined);
  return { said: () => said, close: () => gone.abort() };
}

test('an open page tells the shared host someone looks and hears each new word, a host that does not know that word is never sent it, and a look counts for its time however often the host tells', async () => {
  const h = (bench = await hostBench({ shared: true }));
  const { db } = h.t.ctx;
  const live = '/admin/sprout/service/running/live';
  expect((await h.t.app.request(live, { headers: BEN })).status).toBe(403);
  const line = await hears(h, '/api/v1/shared-host/frames', h.runtime! as Record<string, string>);
  const can = async (...what: string[]): Promise<unknown> => db.query('update sprout_shared_hosts set can = $1', [what]);
  const tell = async (): Promise<unknown> => h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: [JSON.stringify({ room: room([box('a', 'n1', BUILDER, { conversation: builder, usedCpu: 1 })]) })] });
  const ana = (await db.query<{ id: string; org: string }>("select id, org_id as org from users where email = 'ana@example.com'"))[0]!;
  const builder = (await createConversation(db, { orgId: ana.org, userId: ana.id }, 'claude-test', SHARED_HOST)).id;

  await can();
  const old = await hears(h, live, ANA);
  await tell();
  await until(async () => old.said(), (s) => s.includes('event: moved'));
  expect(line.said()).not.toContain('watched');
  old.close();

  await can('watched');
  const page = await hears(h, live, ANA);
  await until(async () => line.said(), (s) => s.includes('{"watched":{"room":60}}'));
  page.close();
  line.close();

  // Ten seconds after the last look, this one stands for ten seconds: a third of a look.
  await db.query("update sprout_conversation_rows set works = 'start' where id = $1", [builder]);
  await db.query('delete from sprout_room_slots');
  await db.query("update sprout_rooms set heard_at = now() - interval '10 seconds'");
  await tell();
  const { looks, used } = (await db.query<{ looks: number; used: number }>('select looks, used from sprout_room_slots'))[0]!;
  expect(looks).toBeCloseTo(1 / 3, 1);
  expect(used).toBe(looks);
});
