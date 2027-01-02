/**
 * Each node as a picture (VANW-7614): every box at its own size, what it
 * uses of what it keeps, the room left in words, and the node that is on
 * its way or that the next start would bring.
 */
import type { Room, RoomBox, RoomNode, RoomShape } from '@vantage/host/contract';
import { fits, freeOn, nextNode, type Size } from '../../sprout/room/fit.ts';
import { GB, takes } from '../../sprout/room/keep.ts';
import type { BoxOwner, ShapeKinds } from '../../sprout/room/who.ts';
import type { BoxFill, Brick, Gauge, Rack, Stretch } from './blocks-room.ts';
import { ordinal } from '../../text/ordinal.ts';
import { cores, gb, many, one, pct, ran, share, sum } from './room-words.ts';

/** What each kind is called. */
export const KIND: Readonly<Record<BoxFill, string>> = { chat: 'Sprout chat', builder: 'Builder', job: 'Job' };
/** Shares of a node under which a box is too thin for a line of words, or for two. */
const LINE = 3.4;
const TWO = 8;
/** How many starts from now a new node is looked for. */
const AHEAD = 20;

/** The room with whose each box is, and what a chat's and a builder's box take. */
export interface Facts {
  readonly room: Room;
  readonly owners: ReadonlyMap<string, BoxOwner>;
  readonly shapes: ShapeKinds;
  readonly chat?: RoomShape;
  readonly builder?: RoomShape;
  /** Each node by the name the page gives it. */
  readonly names: ReadonlyMap<string, string>;
}

/** The shape of a kind most boxes have: what the next start of it most likely takes. */
export const shapeFor = (room: Room, shapes: ShapeKinds, kind: BoxFill): RoomShape | undefined =>
  [...room.shapes].filter((s) => shapes(s.mark).has(kind) && !(kind !== 'chat' && shapes(s.mark).has('chat'))).sort((a, b) => b.held - a.held || b.want - a.want || b.cpu - a.cpu)[0];

export const ownerOf = (f: Pick<Facts, 'owners'>, b: RoomBox): BoxOwner | undefined => (b.conversation ? f.owners.get(b.conversation) : undefined);
/** What a box is drawn as. */
export function fillOf(f: Pick<Facts, 'owners' | 'shapes'>, b: RoomBox): BoxFill {
  if (b.kind === 'conversation') return ownerOf(f, b)?.kind ?? 'chat';
  if (b.kind === 'other') return 'job';
  const kinds = f.shapes(b.shape);
  return kinds.has('chat') ? 'chat' : kinds.has('builder') ? 'builder' : 'job';
}
const FOR: Readonly<Record<BoxFill, string>> = { chat: 'a chat', builder: 'a builder', job: 'a job' };
/** Whom a warm box is ready for: a chat, a builder, or either. */
export const readyFor = (f: Pick<Facts, 'shapes'>, b: RoomBox): string => (['chat', 'builder', 'job'] as const).filter((k) => f.shapes(b.shape).has(k)).map((k) => FOR[k]).join(' or ') || FOR.builder;
export const whoIn = (f: Pick<Facts, 'owners' | 'shapes'>, b: RoomBox): string => (b.kind === 'spare' ? `Warm, for ${readyFor(f, b)}` : b.kind === 'other' ? 'Graft' : (ownerOf(f, b)?.who ?? 'Someone who left'));

const ORDER: Readonly<Record<BoxFill, number>> = { builder: 0, chat: 1, job: 2 };
/** The boxes on a node from its foot: builders, chats, jobs, and the warm ones last. */
export const boxesOn = (f: Facts, node: string): RoomBox[] =>
  f.room.boxes.filter((b) => b.node === node).sort((a, b) => Number(a.kind === 'spare') - Number(b.kind === 'spare') || ORDER[fillOf(f, a)] - ORDER[fillOf(f, b)] || Date.parse(a.since) - Date.parse(b.since) || a.id.localeCompare(b.id));

/** The CPU a box uses past what it keeps; none where the page would say the two as one number. */
const lentTo = (b: RoomBox): number => (b.kind !== 'spare' && b.usedCpu !== undefined && Number(one(b.usedCpu)) > b.keepCpu ? b.usedCpu - b.keepCpu : 0);

function brick(f: Facts, n: Size, b: RoomBox, at: { memory: number; cpu: number }, waits = false): Brick {
  const [took, warm, fill] = [takes(b), b.kind === 'spare', fillOf(f, b)];
  const up = (from: number, by: number, of: number): Stretch => [pct(from, of), pct(from + by, of)];
  const [memory, cpu] = [up(at.memory, took, n.memory), up(at.cpu, b.keepCpu, n.cpu)];
  at.memory += took;
  at.cpu += b.keepCpu;
  const [high, wide] = [memory[1] - memory[0], cpu[1] - cpu[0]];
  const who = whoIn(f, b);
  const told = b.usedMemory !== undefined;
  const keeps = `keeps ${gb(b.keepMemory)} and ${cores(b.keepCpu)} CPU`;
  const uses = told ? `uses ${gb(b.usedMemory ?? 0)}${b.usedCpu === undefined ? '' : ` and ${one(b.usedCpu)} CPU`}, ` : '';
  const two = high >= TWO;
  const over = told && b.usedMemory! > b.keepMemory;
  return {
    ...(warm ? {} : { id: b.id }),
    fill,
    tip: `${warm ? `Warm box for ${readyFor(f, b)}` : `${who}, ${b.kind === 'other' ? 'a test of an agent' : KIND[fill]}`}: ${uses}${keeps}${lentTo(b) ? `, so ${cores(lentTo(b))} CPU is borrowed` : ''}`,
    memory,
    cpu,
    ...(told && !warm ? { used: { memory: took > 0 ? Math.min(1, b.usedMemory! / took) : 0, cpu: b.keepCpu > 0 ? Math.min(1, (b.usedCpu ?? 0) / b.keepCpu) : 0 } } : {}),
    ...(over ? { over: pct(at.memory - took + b.keepMemory, n.memory) } : {}),
    ...(warm ? { warm: true } : {}),
    ...(high >= LINE ? { label: who } : {}),
    ...(waits ? { small: 'Waits for this node' } : warm ? (two ? { small: `Keeps ${gb(b.keepMemory).replace(/\.\d+ /, ' ')}` } : {}) : high < LINE ? {} : told ? { small: two ? `${gb(b.usedMemory!)} used, ${one(b.keepMemory / 1024 ** 3)} kept` : gb(b.usedMemory!) } : { small: `${gb(b.keepMemory)} kept` }),
    ...(two && wide >= TWO && !waits ? (warm || b.usedCpu === undefined ? { cores: one(b.keepCpu), coresSmall: 'kept' } : { cores: `${one(b.usedCpu)} used`, coresSmall: `${one(b.keepCpu)} kept` }) : {}),
    ...(two ? { tall: true } : {}),
  };
}

/** What a node has room for, in words; nothing where the host may not read what else is there. */
export function roomWords(f: Facts, n: RoomNode): { readonly strong?: string; readonly says?: string } {
  const free = freeOn(f.room, n);
  if (!n.ready) return { strong: 'Nothing new starts here', says: 'until it answers again.' };
  if (!free) return { says: 'Graft may not read what else runs here, so the room left is not known.' };
  const [b, c] = [f.builder ? fits(free, f.builder) : 0, f.chat ? fits(free, f.chat) : 0];
  if (b) return { strong: `Room for ${many(b, 'more builder')}${f.chat ? `, or ${many(c, 'chat')}` : ''}.` };
  if (c) return { strong: `Room for ${many(c, 'more chat')}${f.builder ? ', no builder' : ''}.` };
  if (!f.builder && !f.chat) return {};
  const least = f.chat ?? f.builder!;
  const byCpu = free.cpu < least.cpu;
  return { strong: 'Full.', says: byCpu && free.memory >= least.memory ? `The CPU is all kept, and ${Math.round(free.memory / GB)} GB of memory sits empty.` : byCpu ? 'The CPU and the memory are all kept.' : `The memory is all kept, and ${one(free.cpu)} CPU sits idle.` };
}

/**
 * Draws what each box borrows, from where what it keeps ends: over the room
 * nobody keeps, and over what a neighbor keeps and leaves idle, since that is
 * whose CPU it uses. Two that borrow stand one on the other. One with no
 * space left above it says so in its own words.
 */
function lend(n: RoomNode, boxes: readonly { readonly b: RoomBox; readonly drawn: Brick }[]): Brick[] {
  let top = 0;
  const all = boxes.map(({ b, drawn }): Brick => {
    const by = lentTo(b);
    if (!by) return drawn;
    const from = Math.max(top, drawn.cpu[1]);
    const at: Stretch = [from, Math.min(100, from + pct(by, n.cpu))];
    top = at[1];
    const high = at[1] - at[0];
    if (high < LINE) return { ...drawn, ...(high > 0 ? { lent: { at } } : {}), ...(drawn.cores ? { coresSmall: `${cores(by)} over` } : {}) };
    return { ...drawn, lent: { at, label: `+${cores(by)}`, ...(high >= TWO ? { small: 'borrowed' } : {}) } };
  });
  // Words under a neighbor's borrowed part could not be read.
  return all.map((b) => {
    const mid = (b.cpu[0] + b.cpu[1]) / 2;
    if (!b.cores || !all.some((o) => o !== b && o.lent && o.lent.at[0] < mid + LINE && o.lent.at[1] > mid - LINE)) return b;
    const { cores: _c, coresSmall: _s, ...rest } = b;
    return rest;
  });
}

const heads = (n: Size): Rack['heads'] => [`Memory, ${gb(n.memory)}`, `CPU, ${one(n.cpu)}`];
const system = (n: RoomNode): string => (n.shared ? 'Other apps' : 'The system');

function gauges(n: RoomNode): Gauge[] {
  const g = (label: string, used: number | undefined, of: number): Gauge => (used === undefined ? { label, pct: 0, says: 'Not told' } : { label, pct: pct(used, of), says: `${share(used, of)} used` });
  return [g('Memory', n.usedMemory, n.memory), g('CPU', n.usedCpu, n.cpu)];
}

export function rack(f: Facts, n: RoomNode): Rack {
  const at = { memory: n.otherMemory ?? 0, cpu: n.otherCpu ?? 0 };
  const label = system(n);
  const base: Brick[] = at.memory || at.cpu ? [{ fill: 'system', tip: `${label}: ${gb(at.memory)} and ${one(at.cpu)} CPU`, memory: [0, pct(at.memory, n.memory)], cpu: [0, pct(at.cpu, n.cpu)], ...(pct(at.memory, n.memory) >= LINE ? { label, small: gb(at.memory) } : {}), ...(pct(at.cpu, n.cpu) >= LINE ? { cores: one(at.cpu) } : {}) }] : [];
  const bricks = [...base, ...lend(n, boxesOn(f, n.name).map((b) => ({ b, drawn: brick(f, n, b, at) })))];
  const top = Math.max(pct(at.cpu, n.cpu), ...bricks.map((b) => b.lent?.at[1] ?? 0));
  const lent = (top * n.cpu) / 100 - at.cpu;
  const left = { memory: Math.max(0, n.memory - at.memory), cpu: Math.max(0, n.cpu - at.cpu) };
  const [fm, fc] = [pct(left.memory, n.memory), 100 - top];
  return {
    id: n.name,
    title: f.names.get(n.name) ?? n.name,
    pill: n.ready ? { text: 'Ready', tone: 'ok' } : { text: 'Not answering', tone: 'bad' },
    gauges: gauges(n),
    heads: heads(n),
    bricks,
    ...(fm >= LINE && n.otherMemory !== undefined ? { free: { memory: `${gb(left.memory)} free`, ...(fc >= 4 ? { cpu: `${one(left.cpu)} free` } : {}), ...(fc >= TWO && lent >= 0.05 ? { cpuSmall: `${cores(lent)} lent` } : {}), at: [100 - fm, 100 - fc] } } : {}),
    ...roomWords(f, n),
  };
}

/** The node that is on its way, or the one the next starts would bring; nothing where the cluster adds none, or may add no more. */
export function ghost(f: Facts, now: number): Rack | undefined {
  const { room } = f;
  const [scale, like] = [room.scale, room.nodes[0]];
  if (!scale || !like || room.nodes.length >= scale.max) return undefined;
  const base = { id: 'next', title: `Node ${room.nodes.length + 1}`, gauges: [], heads: heads(like) };
  const lone = [...room.nodes].sort((a, b) => (a.otherMemory ?? 0) - (b.otherMemory ?? 0))[0]!;
  if (scale.state === 'adding') {
    const waits = room.boxes.filter((b) => b.node === undefined);
    const at = { memory: lone.otherMemory ?? 0, cpu: lone.otherCpu ?? 0 };
    const [person, warm] = [waits.find((b) => b.kind !== 'spare'), waits.find((b) => b.kind === 'spare')];
    // The newest box of the shape that waits: whoever took the warm one it is made in place of.
    const took = warm && room.boxes.filter((b) => b.shape === warm.shape && b.kind === 'conversation' && b.node !== undefined).sort((a, b) => Date.parse(b.since) - Date.parse(a.since))[0];
    const words = person
      ? { strong: `${whoIn(f, person)} waits for it.`, says: 'Their box has no room on the nodes that run, so this node starts.' }
      : { strong: 'Nobody waits.', says: took ? `${whoIn(f, took)} took the warm box on ${f.names.get(took.node!) ?? 'another node'}. A new one did not fit, so this node starts.` : 'A new warm box did not fit, so this node starts.' };
    return { ...base, pill: { text: 'Starting', tone: 'warn' }, ghost: { lead: `On its way${scale.since ? ` for ${ran(Math.max(60_000, now - Date.parse(scale.since)))}` : ''}.` }, bricks: waits.map((b) => brick(f, like, b, at, true)), ...words };
  }
  if (scale.state === 'refused') return { ...base, pill: { text: 'Refused', tone: 'bad' }, ghost: { lead: 'The cloud gave no new node.' }, bricks: [], says: 'The cluster tries again by itself. A new box that has no room waits until then.' };
  const off = { ...base, pill: { text: 'Not started', tone: 'quiet' as const }, bricks: [] };
  if (!room.nodes.some((n) => n.ready && freeOn(room, n))) return { ...off, ghost: { lead: 'What starts it is not known.' } };
  const [b, c] = [f.builder && nextNode(room, f.builder, AHEAD), f.chat && nextNode(room, f.chat, AHEAD)];
  const [next, noun] = b ? [b, 'builder'] : [c, 'chat'];
  if (!next) return { ...off, ghost: { lead: 'Nothing near starts it.' }, says: `The nodes that run have room for the next ${AHEAD} starts.` };
  const lead = `The ${next.nth > 1 ? ordinal(next.nth) : 'next'} ${next.nth > 1 ? 'new ' : ''}${noun} starts it.`;
  const says =
    next.nth > 1
      ? `The nodes that run take ${many(next.nth - 1, `more ${noun}`)} first. Then a box has no room, so this node starts.`
      : next.why === 'box'
        ? `That ${noun} has no room on the nodes that run, so this node starts. It waits until the node is ready.`
        : `That ${noun} takes the warm box on ${f.names.get(next.from ?? '') ?? 'another node'} right away. A new warm box then has no room, so this node starts.`;
  return { ...off, ghost: { lead }, says };
}

/** What every node together keeps and uses, as the page's own numbers say it. */
export function totals(room: Room): { readonly cpu: number; readonly memory: number; readonly keptCpu: number; readonly keptMemory: number; readonly usedCpu?: number; readonly usedMemory?: number } {
  const all = room.boxes.filter((b) => b.node !== undefined);
  const told = room.nodes.length > 0 && room.nodes.every((n) => n.usedCpu !== undefined && n.usedMemory !== undefined);
  return {
    cpu: sum(room.nodes, (n) => n.cpu),
    memory: sum(room.nodes, (n) => n.memory),
    keptCpu: sum(room.nodes, (n) => n.otherCpu ?? 0) + sum(all, (b) => b.keepCpu),
    keptMemory: sum(room.nodes, (n) => n.otherMemory ?? 0) + sum(all, takes),
    ...(told ? { usedCpu: sum(room.nodes, (n) => n.usedCpu!), usedMemory: sum(room.nodes, (n) => n.usedMemory!) } : {}),
  };
}
