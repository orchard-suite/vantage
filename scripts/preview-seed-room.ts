/**
 * The preview hub's servers on a working morning (VANW-7614): two nodes with
 * a builder on each, a few chats, a job, and the warm boxes beside them, the
 * day that led there, and the two computers people run chats of their own on.
 * The shared host and Tender would tell all of this, so what is kept here is
 * what they would have told, told again every 20 seconds as they do.
 */
import type { Room, RoomBox, RoomNode, RoomShape } from '../packages/host/src/contract.ts';
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { dayStart } from '../packages/hub/src/day.ts';
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import { sproutSettings } from '../packages/hub/src/sprout/settings.ts';
import { GB, keepRoom } from '../packages/hub/src/sprout/room/keep.ts';
import { keepComputer } from '../packages/hub/src/sprout/room/computers.ts';
import { createConversation } from '../packages/hub/src/sprout/store.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

const AGAIN_MS = 20_000;
const ago = (min: number): string => new Date(Date.now() - min * 60_000).toISOString();

export const BUILDER = { cpu: 1.5, memory: 4.03 * GB } as const;
export const CHAT = { cpu: 0.125, memory: 1.28 * GB } as const;

export const node = (name: string, over: Partial<RoomNode> = {}): RoomNode => ({ name, ready: true, cpu: 3.86, memory: 25.88 * GB, otherCpu: 0.81, otherMemory: 1.93 * GB, ...over });
/** A box somebody is in: its conversation, how long it has run, and the memory and cores it uses. */
export function box(id: string, on: string | undefined, conversation: string, builder: boolean, min: number, memory: number, cpu: number): RoomBox {
  const s = builder ? BUILDER : CHAT;
  return { id, ...(on ? { node: on } : {}), kind: 'conversation', conversation, shape: builder ? 'work' : 'chat', since: ago(min), keepCpu: s.cpu, keepMemory: s.memory, ...(on ? { usedCpu: cpu, usedMemory: memory * GB, agentMemory: memory * (builder ? 0.88 : 0.75) * GB } : {}), agentLimit: (builder ? 7 : 1) * GB, cpuLimit: builder ? 2 : 1 };
}
export function warm(id: string, on: string | undefined, builder: boolean): RoomBox {
  const s = builder ? BUILDER : CHAT;
  return { id, ...(on ? { node: on } : {}), kind: 'spare', shape: builder ? 'work' : 'chat', since: ago(9), keepCpu: s.cpu, keepMemory: s.memory, ...(on ? { usedCpu: 0.01, usedMemory: 0.04 * GB } : {}) };
}
/** A room from its nodes and boxes: what each node uses, and how many of each shape people hold, follow from them. */
export function room(nodes: readonly RoomNode[], boxes: readonly RoomBox[], chat: string, over: Partial<Room> = {}): Room {
  const held = (mark: string): number => boxes.filter((b) => b.shape === mark && b.kind === 'conversation').length;
  const shape = (mark: string, agents: readonly string[], s: typeof BUILDER | typeof CHAT): RoomShape => ({ mark, agents, cpu: s.cpu, memory: s.memory, held: held(mark), want: Math.max(1, Math.ceil(held(mark) / 5)) });
  return {
    at: new Date().toISOString(),
    nodes: nodes.map((n) => {
      const on = boxes.filter((b) => b.node === n.name);
      return { ...n, usedCpu: (n.otherCpu ?? 0) * 0.2 + on.reduce((s, b) => s + (b.usedCpu ?? 0), 0), usedMemory: (n.otherMemory ?? 0) + on.reduce((s, b) => s + (b.usedMemory ?? 0), 0) };
    }),
    boxes,
    shapes: [shape('chat', [chat], CHAT), shape('work', ['builder'], BUILDER)],
    spares: { floor: 1, share: 20 },
    ...over,
  };
}

/** The day by half hours from 7 AM: builders, chats and jobs, and nodes. */
export async function seedDay(t: TestApp, o: { readonly builders: readonly number[]; readonly chats: readonly number[]; readonly warm: readonly number[]; readonly nodes: readonly number[]; readonly used?: number }): Promise<void> {
  const from = dayStart(Date.now()).getTime() + 7 * 3_600_000;
  await t.ctx.db.query('delete from sprout_room_slots where org_id = $1', [DEFAULT_ORG]);
  for (const [i, b] of o.builders.entries()) {
    const at = new Date(from + i * 1_800_000);
    if (at.getTime() > Date.now()) break;
    const n = o.nodes[i]!;
    await t.ctx.db.query(
      `insert into sprout_room_slots (org_id, at, nodes, room, builders, chats, builder_cpu, chat_cpu, warm_cpu, warm_builders, used, looks)
       select $1, $2::timestamptz + make_interval(mins => m), $3, $4, $5, $6, $7, $8, $9, $10, $11, $12 from generate_series(0, 25, 5) m where $2::timestamptz + make_interval(mins => m) <= now()`,
      [DEFAULT_ORG, at, n, n * 3.05, b, o.chats[i]!, b * 1.5, o.chats[i]! * 0.125, o.warm[i]!, o.warm[i]! >= 1.5 ? 1 : 0, b * 10 * (o.used ?? 1.1), b * 10],
    );
  }
}

/** The two weeks before today, so the plan can follow the way people worked: working days busy, evenings and the weekend quiet. */
async function seedMonth(t: TestApp): Promise<void> {
  await t.ctx.db.query(
    `insert into sprout_room_slots (org_id, at, nodes, room, builders, chats, builder_cpu, chat_cpu, warm_cpu, warm_builders)
     select $1, at, 2, 6.1, b, c, b * 1.5, c * 0.125, 1.625, 1
       from (select at, case when works then 2 + (h % 3) + (d % 2) else 0 end as b, case when works then 4 + (h % 4) else 0 end as c
               from (select at, h, d, d < 6 and h between 9 and 17 as works
                       from (select at, extract(hour from at)::int as h, extract(isodow from at)::int as d from generate_series($2::timestamptz - interval '14 days', $2::timestamptz - interval '30 minutes', interval '30 minutes') at) x) y) z
     on conflict do nothing`,
    [DEFAULT_ORG, dayStart(Date.now())],
  );
}

export async function seedRoom(t: TestApp, at: { readonly ada: string; readonly sam: string; readonly cy: string; readonly dee: string }): Promise<void> {
  const { db } = t.ctx;
  const chat = (await sproutSettings(db, DEFAULT_ORG)).hostTemplate ?? '';
  const talk = async (userId: string, host = SHARED_HOST): Promise<string> => (await createConversation(db, { orgId: DEFAULT_ORG, userId }, 'claude-opus-5-5', host)).id;
  /** A builder on an item its person holds. */
  const build = async (userId: string, n: number): Promise<string> => {
    const id = await talk(userId);
    await db.query("update sprout_conversation_rows set works = 'start', item_id = (select i.id from items i where i.org_id = $2 and i.class = 'working' order by i.created_at, i.id offset $3 limit 1) where id = $1", [id, DEFAULT_ORG, n]);
    return id;
  };
  const ids = { ada: await build(at.ada, 0), sam: await build(at.sam, 1), one: await talk(at.sam), two: await talk(at.cy), three: await talk(at.dee) };
  const own: OwnComputer[] = [
    { userId: at.ada, machine: 'ada-laptop', chats: [await talk(at.ada, 'ada-laptop'), await talk(at.ada, 'ada-laptop')], said: { cpu: [3.1, 12], memory: [29, 36], disk: [390, 1000] } },
    { userId: at.cy, machine: 'cy-desktop', chats: [await talk(at.cy, 'cy-desktop')], said: { cpu: [2.2, 8], memory: [15, 16], disk: [121, 512] } },
    { userId: at.dee, machine: 'dee-laptop', chats: [await talk(at.dee, 'dee-laptop')] },
  ];
  // The pictures of the chats themselves show none of these.
  await db.query('update sprout_conversation_rows set hidden_at = now() where id = any($1::text[])', [[...Object.values(ids), ...own.flatMap((c) => c.chats)]]);
  await seedDay(t, { builders: [0, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 2], chats: [1, 2, 3, 3, 4, 5, 5, 4, 4, 3, 3, 3], warm: Array(12).fill(1.625), nodes: [1, 1, 1, 2, 2, 2, 2, 3, 3, 2, 2, 2] });
  const began = Date.now();
  const tell = async (): Promise<void> => {
    const on = (Date.now() - began) / 60_000;
    for (const c of own) await tellComputer(t, c);
    await keepRoom(
      db,
      DEFAULT_ORG,
      room(
        [node('pool-a'), node('pool-b')],
        [box('b1', 'pool-a', ids.ada, true, 47 + on, 2.1, 0.9), box('b2', 'pool-a', ids.one, false, 26 + on, 0.4, 0.05), box('b3', 'pool-a', ids.two, false, 8 + on, 0.3, 0.04), box('b4', 'pool-a', ids.three, false, 14 + on, 0.5, 0.08), warm('w1', 'pool-a', false), box('b5', 'pool-b', ids.sam, true, 72 + on, 3.2, 2.1), warm('w2', 'pool-b', true)],
        chat,
        { scale: { min: 1, max: 3, target: 2, state: 'steady' } },
      ),
    );
  };
  await tell();
  await db.query(`update sprout_rooms set tops = '{"b1": ${3.4 * GB}, "b5": ${3.9 * GB}, "b2": ${0.6 * GB}}' where org_id = $1`, [DEFAULT_ORG]);
  await seedMonth(t);
  setInterval(() => void tell(), AGAIN_MS);
}

/** A person's own computer with chats on it, and what Tender told of it where it is there. */
export interface OwnComputer {
  readonly userId: string;
  readonly machine: string;
  readonly chats: readonly string[];
  readonly said?: { readonly cpu: readonly [used: number, cores: number]; readonly memory: readonly [used: number, total: number]; readonly disk: readonly [free: number, total: number] };
}
export async function tellComputer(t: TestApp, c: OwnComputer): Promise<void> {
  const { db } = t.ctx;
  await db.query('insert into sprout_hosts (org_id, user_id, machine, seen_at) values ($1, $2, $3, now()) on conflict (org_id, user_id, machine) do update set seen_at = now()', [DEFAULT_ORG, c.userId, c.machine]);
  for (const id of c.chats) await db.query("insert into sprout_hosted (conversation_id, state) values ($1, 'open') on conflict (conversation_id) do update set state = 'open'", [id]);
  const { said } = c;
  if (said) await keepComputer(db, { orgId: DEFAULT_ORG, userId: c.userId }, new Date(), { host: c.machine, cpu: { used: said.cpu[0], cores: said.cpu[1] }, memory: { used: said.memory[0] * GB, total: said.memory[1] * GB }, disk: { free: said.disk[0] * GB, total: said.disk[1] * GB } });
}
