/**
 * The layout engine as the viewer runs it. A document's kit goes in once;
 * any reshaping of a relation view (a depth, groups opened or shut where
 * they stand, a zoom into one container) comes out as a finished picture.
 * The kit carries icons and pictures already resolved, so nothing here
 * reads a disk and it runs in a browser.
 */
import { layoutView, scopedView, zoomedView, type Anchors, type ViewScope } from '@vantage/layout/core';
import type { BoardState, Model, ModelNode, ResolvedBoardView, ResolvedRelationView } from '@vantage/model/resolved';
import type { AssetSource } from './hrefs.ts';
import type { IconSource } from './icons/source.ts';
import { boardEntry } from './board.ts';
import { picture, type Json } from './picture.ts';
import { drawSvg } from './svg.ts';
import type { ThemeName } from './theme.ts';

export type { Json } from './picture.ts';

/** What the viewer needs to lay out a document's relation views itself. */
export interface LayoutKit {
  readonly theme: ThemeName;
  readonly nodes: readonly ModelNode[];
  readonly roots: readonly string[];
  /** The relation views, resolved; a walkthrough plays over one of them. */
  readonly views: readonly ResolvedRelationView[];
  /** What lies on each whiteboard, for a version still being drawn. A bundle's own views hold theirs, so its kit has none. */
  readonly boards?: readonly (Pick<ResolvedBoardView, 'marks' | 'arrows'> & { readonly id: string })[];
  /** Icon id to the SVG that draws it, for every icon a node names. */
  readonly icons: Readonly<Record<string, string>>;
}

/** One picture to draw: a relation view with the reader's changes, or zoomed into one container. */
export interface PictureRequest extends ViewScope {
  readonly view: string;
  /** The container to zoom into; every other container collapses to a stub. */
  readonly zoom?: string;
  /** Box centres of the view as drawn first, so a change in place keeps the rest in their order. */
  readonly anchors?: readonly (readonly [string, number, number])[];
  /** A whiteboard as a hand has it now, drawn in place of a view of the kit; a picture stays the name its mark gives it. */
  readonly board?: BoardState & { readonly title: string };
}

/** A board's pictures left as their marks name them: the viewer holds the files. */
const AS_NAMED: AssetSource = { read: () => undefined, href: (ref) => ref };

export class Engine {
  private readonly model: Model;
  private readonly icons: IconSource;

  constructor(private readonly kit: LayoutKit) {
    this.model = { title: '', theme: kit.theme, nodes: new Map(kit.nodes.map((n) => [n.id, n])), roots: kit.roots, relations: [], views: kit.views, icons: new Map(), artifacts: [], evidence: [], supports: [], claims: [], diagnostics: [] };
    this.icons = {
      get: (id) => kit.icons[id],
      has: (id) => id in kit.icons,
      list: (pack) => Object.keys(kit.icons).filter((k) => !pack || k.startsWith(`${pack}/`)),
    };
  }

  /** The picture for a request, or undefined when the kit has no such view. */
  picture(req: PictureRequest): Json | undefined {
    if (req.board) {
      const board: ResolvedBoardView = { id: req.view, kind: 'board', tags: [], ...req.board };
      const drawn = layoutView(this.model, board);
      return { ...picture(drawn, drawSvg(drawn, { theme: this.kit.theme, icons: this.icons, assets: AS_NAMED, background: false })), ...boardEntry(board) };
    }
    const view = this.kit.views.find((v) => v.id === req.view);
    if (!view) return undefined;
    const shaped = req.zoom !== undefined ? zoomedView(this.model, view, req, req.zoom) : scopedView(view, req);
    const anchors: Anchors | undefined = req.zoom === undefined && req.anchors ? new Map(req.anchors.map(([id, x, y]) => [id, { x, y }])) : undefined;
    const layout = layoutView(this.model, shaped, undefined, anchors);
    return picture(layout, drawSvg(layout, { theme: this.kit.theme, icons: this.icons, background: false, openItems: true }));
  }
}
export { drawRoadmap, roadmapPicture, type RoadmapPicture } from './roadmap.ts';
export { drawGoals, goalsPicture, type GoalsPicture } from './goals.ts';
