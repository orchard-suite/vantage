/**
 * Keeps what the shared host tells of its room (VANW-7614): its last word,
 * the most memory each box in it has used, the agents killed at their
 * ceiling in the last day, and the day in stretches of five minutes, each at
 * its fullest. The page reads what is kept and never asks the host.
 */
import type { Room, RoomBox, RoomKill } from '@vantage/host/contract';
import { maybe, type Db } from '../../db/db.ts';
import { SHARED_HOST } from '../hosts.ts';
import { roomTold } from './watch.ts';
import { kindsOf, shapeKinds, type BoxKind, type ShapeKinds } from './who.ts';

/** How long the stretches are kept: long enough that one quiet week does not decide how many servers to plan for. */
export const SLOT_DAYS = 28;
/** How long a kill is told of. */
const KILL_MS = 86_400_000;
/** How long a person's box may look for a node before it counts as waiting: one that fits is placed at once. */
export const WAITS_MS = 45_000;

/** The time one look counts as: what builders use is added up in these, however often the host tells. */
const LOOK_MS = 30_000;
/** The longest one look stands for: past it the host was away, and nobody knows. */
const STANDS_MS = 120_000;

export const GB = 1024 ** 3;

/** What a box takes of its node's memory: what it keeps, or what it uses once that is more. */
export const takes = (b: Pick<RoomBox, 'keepMemory' | 'usedMemory'>): number => Math.max(b.keepMemory, b.usedMemory ?? 0);

/** Whether the host could read its nodes. Where it could not, a box with no node is one whose place is not told, never one that waits. */
export const sawNodes = (room: Pick<Room, 'unread'>): boolean => !room.unread?.includes('nodes');

/** The boxes of people that wait for a node, as the room was told. */
export const waiting = (room: Room): readonly RoomBox[] => (sawNodes(room) ? room.boxes : []).filter((b) => b.kind === 'conversation' && b.node === undefined && Date.parse(room.at) - Date.parse(b.since) >= WAITS_MS);

export interface Slot {
  readonly at: Date;
  readonly nodes: number;
  /** Cores on the nodes for boxes, 0 where what else keeps some of them was not told, and what each kind keeps of them. */
  readonly room: number;
  readonly builders: number;
  readonly chats: number;
  readonly builderCpu: number;
  readonly chatCpu: number;
  readonly warmCpu: number;
  readonly warmBuilders: number;
  readonly waited: number;
  readonly used: number;
  readonly looks: number;
}

/** One look at the room, as the day keeps it. */
export function lookAt(room: Room, kinds: ReadonlyMap<string, BoxKind>, shapes: ShapeKinds): Omit<Slot, 'at'> {
  const out = { nodes: 0, room: 0, builders: 0, chats: 0, builderCpu: 0, chatCpu: 0, warmCpu: 0, warmBuilders: 0, waited: waiting(room).length, used: 0, looks: 0 };
  for (const n of room.nodes) {
    if (!n.ready) continue;
    out.nodes++;
    out.room += Math.max(0, n.cpu - (n.otherCpu ?? 0));
  }
  if (room.nodes.some((n) => n.ready && n.otherCpu === undefined)) out.room = 0;
  for (const b of room.boxes) {
    if (b.node === undefined) continue;
    if (b.kind === 'spare') {
      out.warmCpu += b.keepCpu;
      if (shapes(b.shape).has('builder')) out.warmBuilders++;
    } else if (b.conversation !== undefined && kinds.get(b.conversation) === 'builder') {
      out.builders++;
      out.builderCpu += b.keepCpu;
      if (b.usedCpu !== undefined) {
        out.used += b.usedCpu;
        out.looks++;
      }
    } else {
      out.chats++;
      out.chatCpu += b.keepCpu;
    }
  }
  return out;
}

const COLUMNS = ['nodes', 'room', 'builders', 'chats', 'builder_cpu', 'chat_cpu', 'warm_cpu', 'warm_builders'] as const;

export async function keepRoom(db: Db, orgId: string, room: Room): Promise<void> {
  const [kinds, shapes] = await Promise.all([kindsOf(db, orgId, room.boxes.flatMap((b) => (b.conversation ? [b.conversation] : []))), shapeKinds(db, orgId, room)]);
  const s = lookAt(room, kinds, shapes);
  await db.transaction(async (tx) => {
    const was = await maybe<{ said: Room; tops: Record<string, number>; kills: RoomKill[]; ms: number }>(tx, 'select said, tops, kills, (extract(epoch from now() - heard_at) * 1000)::double precision as ms from sprout_rooms where org_id = $1 for update', [orgId]);
    // A line that opened again may carry an older word after a newer one.
    if (was && Date.parse(was.said.at) > Date.parse(room.at)) return;
    const tops = Object.fromEntries(room.boxes.filter((b) => b.kind !== 'spare').map((b) => [b.id, Math.max(b.agentMemory ?? b.usedMemory ?? 0, was?.tops[b.id] ?? 0)]));
    const kills = new Map([...(was?.kills ?? []), ...(room.kills ?? [])].filter((k) => Date.now() - Date.parse(k.at) < KILL_MS).map((k) => [`${k.conversation} ${k.at}`, k]));
    await tx.query(
      `insert into sprout_rooms (org_id, said, tops, kills, heard_at) values ($1, $2::text::jsonb, $3::text::jsonb, $4::text::jsonb, now())
       on conflict (org_id) do update set said = excluded.said, tops = excluded.tops, kills = excluded.kills, heard_at = excluded.heard_at`,
      [orgId, JSON.stringify(room), JSON.stringify(tops), JSON.stringify([...kills.values()])],
    );
    await tx.notify(roomTold(orgId), '');
    // The day is of the nodes: a look that saw none of them says nothing of it.
    if (!sawNodes(room)) return;
    const weighs = was ? Math.min(was.ms, STANDS_MS) / LOOK_MS : 1;
    // The stretch keeps its fullest look; who waited and what builders used are of every look.
    const fuller = 'excluded.builder_cpu + excluded.chat_cpu + excluded.warm_cpu >= s.builder_cpu + s.chat_cpu + s.warm_cpu';
    await tx.query(
      `insert into sprout_room_slots as s (org_id, at, ${COLUMNS.join(', ')}, waited, used, looks) values ($1, date_bin('5 minutes', now(), timestamptz '2000-01-01'), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (org_id, at) do update set ${COLUMNS.map((c) => `${c} = case when ${fuller} then excluded.${c} else s.${c} end`).join(', ')}, waited = greatest(s.waited, excluded.waited), used = s.used + excluded.used, looks = s.looks + excluded.looks`,
      [orgId, s.nodes, s.room, s.builders, s.chats, s.builderCpu, s.chatCpu, s.warmCpu, s.warmBuilders, s.waited, s.used * weighs, s.looks * weighs],
    );
  });
}

export const dropOldSlots = async (db: Db): Promise<void> => void (await db.query('delete from sprout_room_slots where at < now() - make_interval(days => $1)', [SLOT_DAYS]));

/** The room as last told, and when it was. */
export interface KeptRoom {
  readonly room: Room;
  readonly tops: Readonly<Record<string, number>>;
  readonly kills: readonly RoomKill[];
  readonly heardAt: Date;
}

export async function roomNow(db: Db, orgId: string): Promise<KeptRoom | undefined> {
  const r = await maybe<{ said: Room; tops: Record<string, number>; kills: RoomKill[]; heard_at: Date }>(db, 'select said, tops, kills, heard_at from sprout_rooms where org_id = $1', [orgId]);
  return r && { room: r.said, tops: r.tops, kills: r.kills, heardAt: r.heard_at };
}

/** Boxes people held since a time, each half hour at its fullest from the first one kept, and how many people held them. */
export async function heldSince(db: Db, orgId: string, from: Date): Promise<{ readonly from?: Date; readonly people: number; readonly halves: readonly { readonly at: number; readonly builders: number; readonly chats: number }[] }> {
  const [rows, who] = await Promise.all([
    db.query<{ at: Date; builders: number; chats: number }>("select date_bin('30 minutes', at, timestamptz '2000-01-01') as at, max(builders)::int as builders, max(chats)::int as chats from sprout_room_slots where org_id = $1 and at >= $2 group by 1 order by 1", [orgId, from]),
    db.query<{ n: number }>('select count(distinct user_id)::int as n from sprout_conversation_rows where org_id = $1 and host = $2 and updated_at >= $3', [orgId, SHARED_HOST, from]),
  ]);
  const first = rows[0]?.at;
  return { ...(first ? { from: first } : {}), people: who[0]?.n ?? 0, halves: rows.map((r) => ({ at: (r.at.getTime() - first!.getTime()) / 1_800_000, builders: r.builders, chats: r.chats })) };
}

export const slotsSince = (db: Db, orgId: string, from: Date): Promise<Slot[]> =>
  db.query<Slot>('select at, nodes, room, builders, chats, builder_cpu as "builderCpu", chat_cpu as "chatCpu", warm_cpu as "warmCpu", warm_builders as "warmBuilders", waited, used, looks from sprout_room_slots where org_id = $1 and at >= $2 order by at', [orgId, from]);
