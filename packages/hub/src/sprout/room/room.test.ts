/** The room on Sprout's servers (VANW-7614): who may tell of it, what an admin may see of whose box it is, and the sums that say what fills first. */
import { afterEach, expect, test } from 'bun:test';
import type { Room, RoomBox, RoomNode } from '@vantage/host/contract';
import { pageModel } from '../../testing.ts';
import { ANA, hostBench, MACHINE } from '../hosted-bench.ts';
import { createConversation } from '../store.ts';
import { SHARED_HOST } from '../hosts.ts';
import { fits, freeOn, leaner, nextNode } from './fit.ts';
import { GB } from './keep.ts';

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
