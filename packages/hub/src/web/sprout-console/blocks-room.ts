/**
 * The parts of the Running now page (VANW-7614): a picture of each node with
 * every box on it at its own size, who is in each box, the day the nodes
 * had, and how people's own computers are doing. Sizes are worked out on the
 * hub, as shares of the node, so the app only draws. Types alone.
 */
import type { PlanFacts } from '../../sprout/room/plan.ts';
import type { Tone } from './blocks.ts';

export type BoxFill = 'chat' | 'builder' | 'job';

export interface Gauge {
  readonly label: string;
  readonly pct: number;
  readonly says: string;
  readonly tone?: 'warn';
}

/** A place on one side of a node, from its foot, 0 to 100. */
export type Stretch = readonly [from: number, to: number];

/** One box on a node, or what else keeps some of it. */
export interface Brick {
  /** A person's box: the same id marks its row in the table. */
  readonly id?: string;
  readonly fill: BoxFill | 'system';
  readonly tip: string;
  readonly memory: Stretch;
  readonly cpu: Stretch;
  /** The share it uses of what it takes, 0 to 1. */
  readonly used?: { readonly memory: number; readonly cpu: number };
  /** It uses more memory than it keeps: where what it keeps ends. */
  readonly over?: number;
  /** It uses more CPU than it keeps: the rest, drawn from where what it keeps ends. */
  readonly lent?: { readonly at: Stretch; readonly label?: string; readonly small?: string };
  /** Nobody is in it yet. */
  readonly warm?: true;
  /** What stands on its memory side, and on its CPU side; none where it is too thin for words. */
  readonly label?: string;
  readonly small?: string;
  readonly cores?: string;
  readonly coresSmall?: string;
  /** Tall enough for two lines. */
  readonly tall?: true;
}

export interface Rack {
  readonly id: string;
  readonly title: string;
  readonly pill?: { readonly text: string; readonly tone: Tone };
  readonly gauges: readonly Gauge[];
  /** A node that is not there yet: what starts it, in place of its gauges. */
  readonly ghost?: { readonly lead: string };
  readonly heads: readonly [memory: string, cpu: string];
  readonly bricks: readonly Brick[];
  /** What is left at the top of each side. */
  readonly free?: { readonly memory: string; readonly cpu?: string; readonly cpuSmall?: string; readonly at: readonly [memory: number, cpu: number] };
  readonly strong?: string;
  readonly says?: string;
}

export interface BoxRow {
  readonly id: string;
  readonly fill: BoxFill;
  readonly who: string;
  readonly what: string;
  /** The builder's item, for someone who may open it. */
  readonly item?: { readonly text: string; readonly href: string };
  readonly node: string;
  readonly ran: string;
  readonly memory: Gauge;
  readonly pill?: { readonly text: string; readonly tone: Tone };
  readonly top: string;
  readonly cpu: string;
  /** The most its agent may use. */
  readonly cpuSays?: string;
}

/** One stretch of the day, each height a share of the picture, 0 to 100. */
export interface DayStep {
  readonly says: string;
  /** Room on the nodes; none where the host said nothing. */
  readonly room?: number;
  readonly builders: number;
  readonly chats: number;
  readonly warm: number;
  /** A node came or left as it began. */
  readonly mark?: string;
}

export interface Computer {
  readonly name: string;
  readonly who: string;
  readonly pill?: { readonly text: string; readonly tone: Tone };
  readonly gauges: readonly Gauge[];
  /** In place of the gauges, where nothing tells of it. */
  readonly says?: string;
  readonly heard: string;
}

export type RoomPart =
  | { readonly kind: 'racks'; readonly racks: readonly Rack[] }
  | { readonly kind: 'boxes'; readonly rows: readonly BoxRow[] }
  | { readonly kind: 'room-day'; readonly steps: readonly DayStep[]; readonly most?: { readonly at: number; readonly says: string }; readonly from: string; readonly to: string }
  /** What the plan is worked out from; the reader's own numbers are set beside it (VAN-5105). */
  | { readonly kind: 'plan'; readonly facts: PlanFacts }
  | { readonly kind: 'computers'; readonly computers: readonly Computer[] };
