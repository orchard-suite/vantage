/**
 * What a goals view draws (VAN-5054): goals as the hub answers them for
 * one reader, and the marks the tree places. The hub fills the data; the
 * layout places marks; the renderer colors them. Nothing here is read from
 * a document, because a goals view holds no goal.
 */
import type { Rect } from '../geometry.ts';
import type { Label } from '../roadmap/types.ts';

/** How sure a goal's owner said they are. */
export type GoalConfidence = 'high' | 'medium' | 'low';

/** One goal the reader may see, or one above their cut on a line of sight. */
export interface GoalNode {
  readonly key: string;
  readonly title: string;
  /** Its item page; absent when the reader may not open it. */
  readonly url?: string;
  /** Who answers for it, in words. */
  readonly owner?: string;
  /** Its progress in two parts, each 0 to 1: what work under it brought, and what its owner attested. Both absent when it is not measured yet. */
  readonly attributed?: number;
  readonly attested?: number;
  /** Where its period says it should stand today, 0 to 1, and whether it is behind that. */
  readonly pace?: number;
  readonly behind?: boolean;
  readonly confidence?: GoalConfidence;
  /** It sits above the reader's cut, on the line of a goal in it: drawn, and drawn quiet. */
  readonly quiet?: boolean;
  /** It is part of nothing: no goal above it and none under it. */
  readonly apart?: boolean;
  /** The goals it is part of, each with its share of that goal, 0 to 1. It is drawn under the first one the picture holds, with a line to each of the rest. */
  readonly parents: readonly { readonly key: string; readonly share?: number }[];
}

export interface GoalTreeData {
  /** Every goal drawn, each parent's goals in the order they stand under it. */
  readonly goals: readonly GoalNode[];
}

/** How much room each goal takes, set by how many there are. */
export type GoalDensity = 'roomy' | 'regular' | 'dense';

export type GoalMark =
  /** One goal: its ring, in two shades with a tick at its pace and a mark for confidence, and its words beside it. */
  | ({
      readonly t: 'goal';
      readonly key: string;
      readonly url?: string;
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      /** The ring's width. */
      readonly band: number;
      /** Absent when the goal is not measured yet: the ring is empty. */
      readonly parts?: { readonly attributed: number; readonly attested: number };
      readonly pace?: number;
      readonly behind: boolean;
      readonly confidence?: GoalConfidence;
      readonly quiet: boolean;
      /** A goal at the head of a tree. */
      readonly top: boolean;
      /** Its progress as a number inside the ring, where the ring has room. */
      readonly pct?: Label;
      readonly lines: readonly Label[];
      /** Its key, its owner, and its share of the goal above it. */
      readonly facts?: Label;
    } & Rect)
  /**
   * The line from a goal to one that is part of it, as wide as that part's
   * share. `fan` leaves the foot of the goal above and bends down to the
   * head of the one under it. `hang` runs down a spine and turns in to the
   * side of its goal. `extra` is the line to a second goal it is part of.
   */
  | { readonly t: 'branch'; readonly from: string; readonly to: string; readonly bend: 'fan' | 'hang' | 'extra'; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number; readonly w: number; readonly quiet: boolean }
  /** The head of the goals that are part of nothing: its words, how many, and a rule across. */
  | { readonly t: 'head'; readonly label: Label; readonly note: Label; readonly x1: number; readonly x2: number; readonly y: number }
  | { readonly t: 'note'; readonly label: Label };

/** A placed goal tree: its marks and the boxes a reader can point at, by goal key. */
export interface GoalTreeLayout {
  readonly density: GoalDensity;
  /** How many levels run across the page before the rest hang under them. */
  readonly across: number;
  readonly width: number;
  readonly height: number;
  readonly marks: readonly GoalMark[];
  readonly boxes: readonly ({ readonly id: string; readonly name: string } & Rect)[];
}
