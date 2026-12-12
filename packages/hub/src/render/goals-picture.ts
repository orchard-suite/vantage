/**
 * One cut of the Goals place as a picture (VAN-5054): the tree of the
 * reader's own read, placed on a page of the width asked and drawn in a
 * theme. The Goals place, a document's goals view, and every export draw
 * through here, so a goal a reader may not see is in none of them.
 */
import { layoutGoals } from '@vantage/layout';
import { drawGoals } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { goalTreeFor, type TreeAsk } from '../tracking/goals-tree.ts';
import type { Cut } from '../tracking/goals-place.ts';

/** The widths a picture is placed for: a phone held upright, up to a wall screen. */
export const PICTURE_WIDTH = { min: 280, max: 4000 } as const;

export interface PictureAsk extends TreeAsk {
  /** The width of the page it stands on, in CSS pixels; with none, the layout's own page. */
  readonly width?: number | undefined;
  readonly theme?: 'light' | 'dark' | undefined;
  /** Drawn with no ground of its own, for a page that has one. */
  readonly bare?: boolean | undefined;
}

export interface DrawnGoals {
  readonly svg: string;
  readonly cut: Cut;
  readonly year: number;
  /** The name a file of it takes, with no extension. */
  readonly name: string;
  /** How many goals it draws, the quiet ones above and beside the cut among them. */
  readonly goals: number;
  /** How many goals the cut holds; more than it draws when the cut is past the place's limit. */
  readonly total: number;
  readonly width: number;
  readonly height: number;
}

const fileWord = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'cut';

/** The name a picture of a cut and a year takes: a file's, and its deck view's id. */
export const pictureName = (cut: string, year: number): string => `goals-${fileWord(cut)}-${year}`;

/** Draws the cut a reader names, or the one the place opens on for them. */
export async function drawGoalsFor(ctx: AppContext, p: Principal, ask: PictureAsk): Promise<DrawnGoals> {
  const tree = await goalTreeFor(ctx, p, ask);
  const width = ask.width === undefined ? undefined : Math.min(PICTURE_WIDTH.max, Math.max(PICTURE_WIDTH.min, Math.round(ask.width)));
  const layout = layoutGoals(tree.data, width === undefined ? {} : { page: { w: width } });
  return {
    svg: drawGoals(layout, ask.theme ?? 'light', { background: !ask.bare }),
    cut: tree.cut,
    year: tree.year,
    name: pictureName(tree.cut.id, tree.year),
    goals: tree.data.goals.length,
    total: tree.total,
    width: layout.width,
    height: layout.height,
  };
}
