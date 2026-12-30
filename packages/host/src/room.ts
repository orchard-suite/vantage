/**
 * The room a host runs its conversations in, as it tells the hub: the
 * nodes, each box on them, the shapes it keeps warm, and whether the
 * cluster is adding a node. A host says it about once a minute to a hub that
 * takes `room`, and more often while the hub says someone looks, and leaves out what it may not read. It names a box by
 * its conversation and never by its person: the hub knows whose it is.
 * CPU is in cores, memory in bytes.
 */

export interface RoomNode {
  readonly name: string;
  readonly ready: boolean;
  /** What the node has for pods. */
  readonly cpu: number;
  readonly memory: number;
  /** What everything on it uses now. */
  readonly usedCpu?: number;
  readonly usedMemory?: number;
  /** What the pods that are no box of this host's keep. */
  readonly otherCpu?: number;
  readonly otherMemory?: number;
  /** Other apps run there too, beside what every node runs. */
  readonly shared?: true;
}

export interface RoomBox {
  readonly id: string;
  /** The node it stands on; none while it waits for one. */
  readonly node?: string;
  /** Whose it is: a conversation's, a warm one nobody took yet, or the host's own work. */
  readonly kind: 'conversation' | 'spare' | 'other';
  readonly conversation?: string;
  /** What it was made as: a shape's mark. */
  readonly shape?: string;
  readonly since: string;
  /** What it keeps on its node, used or not. */
  readonly keepCpu: number;
  readonly keepMemory: number;
  readonly usedCpu?: number;
  readonly usedMemory?: number;
  /** The agent's own container: what it uses, and what ends it. */
  readonly agentMemory?: number;
  readonly agentLimit?: number;
  readonly cpuLimit?: number;
}

/** What a start makes: every agent of one shape shares its warm boxes. */
export interface RoomShape {
  readonly mark: string;
  /** The agent templates that make it; empty is a conversation on none. */
  readonly agents: readonly string[];
  /** What one box of it keeps. */
  readonly cpu: number;
  readonly memory: number;
  /** Boxes of it people hold, and the warm ones the host wants beside them. */
  readonly held: number;
  readonly want: number;
}

/** The cluster's own adding and removing of nodes; a room without it has a fixed number. */
export interface RoomScale {
  readonly min: number;
  readonly max: number;
  readonly target: number;
  readonly state: 'steady' | 'adding' | 'removing' | 'refused';
  /** Since when it does what it does. */
  readonly since?: string;
}

/** An agent the kernel killed at its memory ceiling. */
export interface RoomKill {
  readonly conversation: string;
  readonly at: string;
  readonly memory?: number;
}

/** What a host could not read, so the page says so and never guesses. */
export const ROOM_PARTS = ['nodes', 'others', 'use', 'scale'] as const;
export type RoomPart = (typeof ROOM_PARTS)[number];

export interface Room {
  readonly at: string;
  readonly nodes: readonly RoomNode[];
  readonly boxes: readonly RoomBox[];
  readonly shapes: readonly RoomShape[];
  /** How many warm boxes a shape keeps: at least `floor`, and `share` percent of those held. */
  readonly spares?: { readonly floor: number; readonly share: number };
  readonly scale?: RoomScale;
  readonly kills?: readonly RoomKill[];
  readonly unread?: readonly RoomPart[];
}

export interface RoomFrame {
  readonly room: Room;
}

/** More than any cluster holds: a frame past it is no frame. */
const NODES_MAX = 500;
const BOXES_MAX = 5000;
const NAME_MAX = 300;

type Fields = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const name = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= NAME_MAX;
const amount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const whole = (v: unknown): v is number => amount(v) && Number.isInteger(v);
const time = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const maybe = (is: (v: unknown) => boolean, ...all: readonly unknown[]): boolean => all.every((v) => v === undefined || is(v));
const list = (v: unknown, max: number, is: (x: Fields) => boolean): boolean => Array.isArray(v) && v.length <= max && v.every((x) => isObject(x) && is(x));

const isNode = (n: Fields): boolean => name(n['name']) && typeof n['ready'] === 'boolean' && amount(n['cpu']) && amount(n['memory']) && maybe(amount, n['usedCpu'], n['usedMemory'], n['otherCpu'], n['otherMemory']) && maybe((v) => v === true, n['shared']);
const isBox = (b: Fields): boolean =>
  name(b['id']) && maybe(name, b['node'], b['conversation'], b['shape']) && ['conversation', 'spare', 'other'].includes(String(b['kind'])) && time(b['since']) && amount(b['keepCpu']) && amount(b['keepMemory']) && maybe(amount, b['usedCpu'], b['usedMemory'], b['agentMemory'], b['agentLimit'], b['cpuLimit']);
const isShape = (s: Fields): boolean => name(s['mark']) && Array.isArray(s['agents']) && s['agents'].every((a) => typeof a === 'string' && a.length <= NAME_MAX) && amount(s['cpu']) && amount(s['memory']) && whole(s['held']) && whole(s['want']);
const isScale = (s: unknown): boolean => isObject(s) && whole(s['min']) && whole(s['max']) && whole(s['target']) && ['steady', 'adding', 'removing', 'refused'].includes(String(s['state'])) && maybe(time, s['since']);
const isKill = (k: Fields): boolean => name(k['conversation']) && time(k['at']) && maybe(amount, k['memory']);
const isSpares = (s: unknown): boolean => isObject(s) && whole(s['floor']) && whole(s['share']);

/** A room off the wire; anything that is not one, whole, answers undefined. A field this side does not know is passed over. */
export function roomOf(v: unknown): Room | undefined {
  if (!isObject(v) || !time(v['at'])) return undefined;
  if (!list(v['nodes'], NODES_MAX, isNode) || !list(v['boxes'], BOXES_MAX, isBox) || !list(v['shapes'], NODES_MAX, isShape)) return undefined;
  if (!maybe(isSpares, v['spares']) || !maybe(isScale, v['scale']) || (v['kills'] !== undefined && !list(v['kills'], BOXES_MAX, isKill))) return undefined;
  if (v['unread'] !== undefined && !(Array.isArray(v['unread']) && v['unread'].every((x) => typeof x === 'string'))) return undefined;
  const unread = ROOM_PARTS.filter((p) => (v['unread'] as readonly unknown[] | undefined)?.includes(p));
  const { unread: _unread, ...rest } = v as unknown as Room;
  return { ...rest, ...(unread.length ? { unread } : {}) };
}
