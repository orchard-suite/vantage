/**
 * How much room is left on the nodes, and which start brings a new one
 * (VANW-7614). A box takes the cores it keeps, used or not, and of memory
 * what it keeps, or what it uses once that is more. Plain sums over what the
 * shared host told: nothing here reads or guesses.
 */
import type { Room, RoomNode, RoomShape } from '@vantage/host/contract';
import { takes } from './keep.ts';
import { wants } from './plan.ts';

export interface Size {
  readonly cpu: number;
  readonly memory: number;
}

/** Sums of cores and bytes that should be whole are not always. */
const NEAR = 1e-9;
const holds = (free: Size, s: Size): boolean => free.cpu + NEAR >= s.cpu && free.memory + NEAR >= s.memory;

/** How many boxes of a size fit in what is free. */
export const fits = (free: Size, s: Size): number => Math.max(0, Math.floor(Math.min(s.cpu > 0 ? free.cpu / s.cpu : Infinity, s.memory > 0 ? free.memory / s.memory : Infinity) + NEAR));

/** What nobody keeps on a node; undefined where the host may not read what else keeps some of it. */
export function freeOn(room: Room, n: RoomNode): Size | undefined {
  if (n.otherCpu === undefined || n.otherMemory === undefined) return undefined;
  const here = room.boxes.filter((b) => b.node === n.name);
  return { cpu: n.cpu - n.otherCpu - here.reduce((s, b) => s + b.keepCpu, 0), memory: n.memory - n.otherMemory - here.reduce((s, b) => s + takes(b), 0) };
}

/** The node that says what every node keeps for itself: the ready one with the least on it, since a job that runs once sits on one node and not the rest. */
export function typical(room: Room): RoomNode | undefined {
  const ready = room.nodes.filter((n) => n.ready);
  const told = ready.filter((n) => n.otherCpu !== undefined && n.otherMemory !== undefined);
  return told.sort((x, y) => x.otherCpu! - y.otherCpu! || x.otherMemory! - y.otherMemory!)[0] ?? ready[0];
}

/** The start that brings a new node, counted from now. */
export interface Next {
  readonly nth: number;
  /** 'warm': it takes a warm box, and the one made in its place has no room. 'box': its own box has none. */
  readonly why: 'warm' | 'box';
  /** The node whose warm box the first start takes. */
  readonly from?: string;
}

/** Which of a shape's next starts brings a node: each takes a warm box where one stands, else room of its own, and then the warm ones wanted are made again. Undefined when `most` starts bring none. */
export function nextNode(room: Room, shape: RoomShape, most: number): Next | undefined {
  const free = room.nodes.flatMap((n) => {
    const f = n.ready ? freeOn(room, n) : undefined;
    return f ? [{ ...f }] : [];
  });
  if (!free.length) return undefined;
  const warm = room.boxes.filter((b) => b.kind === 'spare' && b.shape === shape.mark && b.node !== undefined);
  const place = (): boolean => {
    const at = free.find((f) => holds(f, shape));
    if (!at) return false;
    at.cpu -= shape.cpu;
    at.memory -= shape.memory;
    return true;
  };
  let [ready, held] = [warm.length, shape.held];
  for (let nth = 1; nth <= most; nth++) {
    if (ready > 0) ready--;
    else if (!place()) return { nth, why: 'box' };
    held++;
    for (; ready < wants(room.spares, held); ready++) if (!place()) return { nth, why: 'warm', ...(warm[0]?.node ? { from: warm[0].node } : {}) };
  }
  return undefined;
}

/**
 * What a builder could keep in place of what it keeps now, where that lets
 * one more stand on a node: half a core at a time, and never less than half
 * again what builders used. Undefined where nothing is gained.
 */
export function leaner(n: Pick<RoomNode, 'cpu' | 'memory' | 'otherCpu' | 'otherMemory'>, builder: Size, used: number): { readonly cpu: number; readonly fits: number; readonly now: number } | undefined {
  const cpu = Math.max(0.5, Math.ceil(used * 1.5 * 2 - NEAR) / 2);
  const all = { cpu: n.cpu - (n.otherCpu ?? 0), memory: n.memory - (n.otherMemory ?? 0) };
  const [now, then] = [fits(all, builder), fits(all, { ...builder, cpu })];
  return cpu < builder.cpu && then > now ? { cpu, fits: then, now } : undefined;
}
