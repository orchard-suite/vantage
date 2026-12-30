/** The day the nodes had (VANW-7614): the cores kept each half hour under the room there was, and when a node came or left, in words and as a picture. */
import { dayStart, minuteText } from '../../day.ts';
import type { Slot } from '../../sprout/room/keep.ts';
import type { DayStep, RoomPart } from './blocks-room.ts';
import { many, one } from './room-words.ts';

const HALF = 1_800_000;
/** The picture leaves this much over its highest line. */
const OVER = 1.12;
/** The day begins here when nobody worked before it. */
const MORNING_H = 7;
/** A day whose first word is no later than this was told whole. */
const TOLD_BY = 900_000;

const kept = (s: Slot): number => s.builderCpu + s.chatCpu + s.warmCpu;

/** When the number of nodes changed, and by how many. */
function changes(slots: readonly Slot[]): { readonly at: Date; readonly by: number; readonly to: number }[] {
  return slots.flatMap((s, i) => (i && s.nodes !== slots[i - 1]!.nodes ? [{ at: s.at, by: s.nodes - slots[i - 1]!.nodes, to: s.nodes }] : []));
}

const times = (n: number, all: readonly Date[], first: string, verb: string): string =>
  n === 1 ? `${first} ${verb} at ${minuteText(all[0]!)}.` : all.length === 2 && n === 2 ? `${first} ${verb} at ${minuteText(all[0]!)} and another at ${minuteText(all[1]!)}.` : `${many(n, 'node')} ${verb}, the last at ${minuteText(all.at(-1)!)}.`;

/** The day in a few sentences. */
export function dayWords(slots: readonly Slot[], max: number | undefined): string {
  const moved = changes(slots);
  const [came, left] = [moved.filter((m) => m.by > 0), moved.filter((m) => m.by < 0)];
  const [first, last] = [slots[0]!.at, slots.at(-1)!];
  const full = max !== undefined && last.nodes >= max ? came.findLast((m) => m.to >= max) : undefined;
  const count = (all: typeof moved): number => all.reduce((s, m) => s + Math.abs(m.by), 0);
  const nodes = full
    ? [`The nodes reached the most you allow at ${minuteText(full.at)}.`]
    : moved.length
      ? [...(came.length ? [times(count(came), came.map((m) => m.at), 'A node', 'came')] : []), ...(left.length ? [times(count(left), left.map((m) => m.at), came.length ? 'One' : 'A node', 'left')] : [])]
      : [`${last.nodes === 1 ? 'One node' : `The same ${last.nodes} nodes`} ran ${first.getTime() - dayStart(first).getTime() > TOLD_BY ? `since ${minuteText(first)}, when Graft first told of them` : 'all day'}.`];
  const gone = last.warmBuilders === 0 ? slots.findLastIndex((s) => s.warmBuilders > 0) + 1 : 0;
  const waited = Math.max(...slots.map((s) => s.waited));
  return [...nodes, ...(gone > 0 && slots[gone] ? [`The last warm box for a builder was taken at ${minuteText(slots[gone]!.at)}.`] : []), waited ? `${waited === 1 ? 'One person' : `Up to ${waited} people at once`} waited for a node.` : 'Nobody waited.'].join(' ');
}

/** Today as half hours, from the morning or the first box before it, to now; undefined before there is an hour of it. */
export function dayPart(slots: readonly Slot[], o: { readonly max?: number; readonly now: number }): Extract<RoomPart, { kind: 'room-day' }> | undefined {
  if (!slots.length || o.now - slots[0]!.at.getTime() < 2 * HALF) return undefined;
  const midnight = dayStart(o.now).getTime();
  const busy = slots.find((s) => s.builders + s.chats > 0)?.at.getTime() ?? o.now;
  const morning = midnight + MORNING_H * 3_600_000;
  const from = Math.max(midnight, Math.min(Math.floor(Math.min(busy, o.now - 4 * HALF) / HALF) * HALF, morning));
  const n = Math.max(1, Math.ceil((o.now - from) / HALF));
  // A day the hub heard of part way through begins where it was first told.
  const begin = Math.max(from, Math.floor(slots[0]!.at.getTime() / HALF) * HALF);
  const skip = Math.round((begin - from) / HALF);
  const fullest = Array.from({ length: n }, (_, i): Slot | undefined => slots.filter((s) => s.at.getTime() >= from + i * HALF && s.at.getTime() < from + (i + 1) * HALF).sort((a, b) => b.nodes - a.nodes || kept(b) - kept(a))[0]).slice(skip);
  const last = slots.findLast((s) => s.room > 0) ?? slots.at(-1)!;
  const line = o.max !== undefined && last.nodes ? (last.room / last.nodes) * o.max : undefined;
  const top = Math.max(line ?? 0, ...slots.map((s) => Math.max(s.room, kept(s))), 0.1) * OVER;
  const h = (v: number): number => (v / top) * 100;
  const steps = fullest.map((s, i): DayStep => {
    const at = minuteText(begin + i * HALF);
    if (!s) return { says: `${at}: Graft told nothing of the nodes.`, builders: 0, chats: 0, warm: 0 };
    const before = fullest.slice(0, i).findLast((x) => x !== undefined);
    const by = before ? s.nodes - before.nodes : 0;
    return {
      says: `${at}: ${many(s.nodes, 'node')}, ${many(s.builders, 'builder')}, ${many(s.chats, 'chat or job', 'chats and jobs')}. ${one(kept(s))}${s.room ? ` of ${one(s.room)}` : ''} CPUs kept.`,
      room: h(s.room),
      builders: h(s.builderCpu),
      chats: h(s.chatCpu),
      warm: h(s.warmCpu),
      ...(by ? { mark: by > 0 ? (by > 1 ? `${by} nodes added` : 'Node added') : by < -1 ? `${-by} nodes left` : 'Node left' } : {}),
    };
  });
  return { kind: 'room-day', steps, ...(line === undefined ? {} : { most: { at: h(line), says: `The most: ${many(o.max!, 'node')}` } }), from: minuteText(begin).replace(':00', ''), to: minuteText(o.now) };
}
