/** What the viewer receives: one JSON object, embedded in the HTML or fetched from the server. */
import type { LayoutKit } from '@vantage/render/engine';
import type { BoardState } from '@vantage/model/resolved';
import type { RoadmapLook } from '@vantage/model';

export interface BundleFact {
  readonly label: string;
  readonly value: string;
}

export interface BundleBox {
  readonly id: string;
  readonly name: string;
  readonly kind: 'leaf' | 'container' | 'collapsed';
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly parentId?: string;
  readonly subtitle?: string;
  readonly description?: string;
  readonly type?: string;
  readonly url?: string;
  /** Decision records the YAML cites for this box (SHOP-2001 or adr:<ULID>); a hub resolves them. */
  readonly decisions?: readonly string[];
  /** Glossary terms the box is about, as written (VAN-3099); a hub links each to its nearest definition. */
  readonly terms?: readonly string[];
  readonly tags?: readonly string[];
  readonly facts?: readonly BundleFact[];
  readonly bullets?: readonly string[];
  readonly value?: string;
  readonly note?: string;
  /** Provenance, when the model carries it. */
  readonly source?: string;
  readonly observed?: string;
  /** What is open against the bound entity, worst first. */
  readonly openItems?: readonly BundleOpenItem[];
}

export interface BundleOpenItem {
  readonly kind: 'issue' | 'alert' | 'pr' | 'incident';
  readonly title: string;
  readonly url?: string;
  readonly severity?: 'critical' | 'high' | 'medium' | 'low' | 'info';
  readonly status?: string;
  readonly updated?: string;
  readonly source: string;
  readonly observed: string;
  readonly stale?: boolean;
}

export interface BundleEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly description?: string;
  readonly kind: string;
  readonly members: readonly string[];
  readonly pathIds?: readonly string[];
}

export interface BundleMetrics {
  readonly score: number;
  readonly crossings: number;
  readonly notes: readonly string[];
}

export interface BundleWalkStep {
  readonly title: string;
  readonly text?: string;
  readonly highlight?: readonly string[];
  readonly focus?: string;
  readonly view?: string;
}

export interface BundlePathStep {
  readonly from: string;
  readonly to: string;
  readonly badge: string;
  readonly label?: string;
  readonly text?: string;
  readonly edgeId?: string;
}

export interface BundlePath {
  readonly id: string;
  readonly title?: string;
  readonly color: string;
  readonly steps: readonly BundlePathStep[];
}

export interface BundleAnnotation {
  readonly text: string;
  readonly at?: string;
  readonly kind?: 'note' | 'callout' | 'heading';
}

/** A finished picture: the SVG and the geometry the viewer needs to morph into it. */
export interface BundlePicture {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  /** Where the drawing ends and the prose under it begins; the first frame fits the drawing. */
  readonly figureHeight?: number;
  readonly boxes: readonly BundleBox[];
  readonly edges: readonly BundleEdge[];
  /** A whiteboard: what lies on it, and the point of the board at the picture's top left corner (VAN-3056). */
  readonly board?: BundleBoard;
}

export interface BundleBoard extends BoardState {
  readonly origin: { readonly x: number; readonly y: number };
}

export interface BundleView extends BundlePicture {
  readonly id: string;
  readonly title: string;
  readonly kind: 'relation' | 'sequence' | 'flow' | 'walkthrough' | 'page' | 'timeline' | 'doc' | 'deck' | 'roadmap' | 'goals' | 'board';
  readonly group?: string;
  /** A part other views extend; out of the picker until the reader turns on Show parts. */
  readonly hidden?: boolean;
  readonly question?: string;
  readonly notes?: string;
  readonly metrics: BundleMetrics;
  /** Walkthrough views: the base view id and the steps. */
  readonly baseView?: string;
  readonly steps?: readonly BundleWalkStep[];
  /** Relation views: the authored detail depth, paths, annotations, and the depths that change the picture. */
  readonly detail?: number;
  readonly paths?: readonly BundlePath[];
  readonly annotations?: readonly BundleAnnotation[];
  readonly depths?: readonly number[];
  /** The view asks exported pictures to keep the open item badges. */
  readonly openItems?: boolean;
  /** Doc views: the page, and the view it is read beside. */
  readonly doc?: BundleDoc;
  /** Decks: each slide's place in the stacked picture, its title, and its speaker notes. */
  readonly deck?: BundleDeck;
  readonly beside?: string;
  /** A picture lent by another document of the workspace: the document, and the view's id there. Its own `id` is `document>view`, as a page names it. */
  readonly away?: { readonly document: string; readonly view: string; /** A copy that stands alone holds the picture, so its link stays in the copy. */ readonly here?: boolean };
  /** A page another document holds, in a copy of the document whose picture it walks: the slug its prose names that document's boxes with. */
  readonly asDocument?: string;
  /** Roadmaps: the kind it draws, the look it opens on, and the milestone it ends at; the items come from the hub (VAN-3036). */
  readonly roadmap?: { readonly of: string; readonly look: RoadmapLook; readonly toward?: string; readonly query?: string; /** The field its lanes are read by (VAN-3050). */ readonly lanes?: string };
  /** Goal trees: the cut and the year it draws, each the Goals place's own choice when absent; the goals come from the hub (VAN-5054). */
  readonly goals?: { readonly cut?: string; readonly year?: number };
}

/** What the reader is looking at, for the hub panels: the view, the picture on the stage, and the selected box. */
export interface ViewerContext {
  readonly view: BundleView | undefined;
  readonly drawn: BundleView | undefined;
  readonly node: BundleBox | undefined;
}

/** A deck drawn as its slides stacked top to bottom; each slide is `width` wide and `slideHeight` tall at `top`. */
export interface BundleDeck {
  readonly slideHeight: number;
  readonly slides: readonly { readonly id: string; readonly title: string; readonly top: number; readonly notes?: string; readonly live?: LiveSlide }[];
  /** The style the deck names, as written; absent, it takes its scope's default. */
  readonly style?: string;
}

/** An HTML slide's own page, shown live over its picture where a reader reads the deck in the hub: the part of the slide it fills, and its address. */
export interface LiveSlide {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly src: string;
}

/** A doc view's page: its HTML, its headings, and the boxes and views it names by id. */
export interface BundleDoc {
  readonly html: string;
  readonly headings: readonly { readonly id: string; readonly text: string; readonly level: number }[];
  readonly nodes: readonly string[];
  readonly figures: readonly string[];
  /** Decision records the page cites; absent in bundles made before pages could cite them. */
  readonly decisions?: readonly string[];
}

/** A workspace by the name this reader knows it by ("Your space" for their own) and its page. */
export interface WorkspaceLink {
  readonly name: string;
  readonly url: string;
}

/** Present when the hub serves the bundle to a signed-in reader; turns on steer, comments, and history. */
export interface BundleHub {
  readonly documentId: string;
  /** The head version this bundle was rendered from; every write names it as the expected version. */
  readonly version: string;
  readonly canEdit: boolean;
  /** The workspace's delete rule lets this reader delete the document. */
  readonly canDelete?: boolean;
  /** The document's workspace: the way back from the diagram, and where the reader lands after a delete. */
  readonly workspace?: WorkspaceLink;
  readonly apiBase: string;
  readonly csrf?: string;
  /** The look the reader picked on their account: it wins over this browser's memory, and system follows the system setting. */
  readonly theme?: 'system' | 'light' | 'dark';
  /** Who leases the document, a page, or a view of it, and since when (VAN-3066); none when nobody does. */
  readonly leases?: readonly BundleLease[];
  /** The pages in other documents of the workspace read beside this one's pictures (VAN-3110). */
  readonly stories?: readonly BundleStory[];
  /** Views this document once held that another holds now, each with that document's path. */
  readonly moved?: Readonly<Record<string, string>>;
  /** The kind this document defines, by its address: what a roadmap of its own kind draws. */
  readonly own?: string;
}

/** What a roadmap's `of` names: a kind's address, or the document's own kind, which the model writes as a dot. */
export const ofKind = (of: string, hub: Pick<BundleHub, 'own'> | undefined): string => (of === '.' ? (hub?.own ?? '') : of);

/** A page of another document that walks a picture of this one. */
export interface BundleStory {
  /** The picture it walks, a view of this document. */
  readonly view: string;
  /** The document that holds the page, by its slug, and the page's view id there. */
  readonly document: string;
  readonly page: string;
  readonly title: string;
}

/** A lease as the viewer shows it: who works on what, since when. */
export interface BundleLease {
  /** What it holds, as the hub names it: the document, `pages/x.md`, or `#views.id`. */
  readonly on: string;
  readonly by: string;
  /** ISO time it was taken. */
  readonly since: string;
}

export interface Bundle {
  readonly title: string;
  readonly author?: string;
  readonly updated?: string;
  readonly description?: string;
  /** The description's Markdown as HTML, rendered once with the doc pages' renderer. */
  readonly descriptionHtml?: string;
  readonly theme: 'light' | 'dark' | 'print' | 'colorblind';
  readonly views: readonly BundleView[];
  readonly diagnostics: readonly { severity: string; message: string; line?: number }[];
  /** Set by the dev server so the viewer can subscribe to reloads. */
  readonly live?: boolean;
  /** Set by the hub: the viewer says who is here and lets readers follow each other over the live stream. */
  readonly presence?: boolean;
  /** The hub is still rendering this version; the views are empty and a newer answer follows. */
  readonly pending?: boolean;
  /** The hub is drawing a newer version; these are the last finished pictures, and the new ones follow. */
  readonly drawing?: boolean;
  readonly fontCss?: string;
  readonly hub?: BundleHub;
  /** Set by the hub: its voice walkthroughs can be listed and played beside this bundle. */
  readonly recordings?: boolean;
  /** The hub render this bundle came from. */
  readonly render?: string | null;
  /** The hub version these pictures are of; may trail the head while it draws. */
  readonly version?: string;
  /** The views are listed by id and digest, and each view's entry is read from its own address. */
  readonly lazy?: boolean;
  /** What the viewer lays out with when a reader opens, shuts, or zooms into a group, or changes the depth. */
  readonly kit?: LayoutKit;
  /** The pictures of other documents this one's pages are read beside (VAN-3110), with what each document lays them out with. */
  readonly lent?: readonly BundleLent[];
  /** Set on a page of a bundle's static site (VAN-3089). */
  readonly site?: BundleSite;
}

/** A page of a bundle's static site: the site's name, its home and search index relative to this page, and the workspace the document is in. */
export interface BundleSite {
  readonly name: string;
  readonly home: string;
  readonly search: string;
  readonly workspace: WorkspaceLink;
}

/** What another document lends: the pictures a page here walks, and its layout kit. */
export interface BundleLent {
  readonly document: string;
  readonly views: readonly BundleView[];
  readonly kit?: LayoutKit;
}

/** The picture under a view: a walkthrough plays over its base view, a page is read beside the view it names, and any other view is its own. */
export function baseOf(bundle: Bundle, view: BundleView): BundleView {
  return pictureById(bundle, view.kind === 'walkthrough' ? view.baseView : view.beside) ?? view;
}

/** Where a lent picture opens: its own document, on that view. The address is relative, as a page's links to another document are. */
export function lentHref(view: BundleView): string | undefined {
  if (!view.away) return undefined;
  return view.away.here ? `#${encodeURIComponent(view.id)}` : `${encodeURIComponent(view.away.document)}#${encodeURIComponent(view.away.view)}`;
}

/** A picture by the id a page or a walkthrough names it with: a view of this document, else one another document lends. */
export function pictureById(bundle: Bundle, id: string | undefined): BundleView | undefined {
  if (id === undefined) return undefined;
  return bundle.views.find((v) => v.id === id) ?? bundle.lent?.flatMap((l) => l.views).find((v) => v.id === id);
}

/** Views in picker order: grouped by first appearance, in document order within a group. Parts stay out unless asked for. */
export function pickerOrder(views: readonly BundleView[], parts = false): BundleView[] {
  const groups = new Map<string, BundleView[]>();
  for (const v of views) {
    if (v.hidden && !parts) continue;
    const g = v.group ?? 'Views';
    groups.set(g, [...(groups.get(g) ?? []), v]);
  }
  return [...groups.values()].flat();
}

/** The view one place before or after another in the picker's order, or the one at the end. */
export function besideView(views: readonly BundleView[], id: string | undefined, by: 1 | -1): BundleView | undefined {
  return views[Math.max(0, Math.min(views.length - 1, views.findIndex((v) => v.id === id) + by))];
}

/** What the app bar says while the hub draws a newer version than the one on the stage. */
export function drawingNote(bundle: Bundle): string | undefined {
  const lease = leaseNote(bundle.hub?.leases ?? []);
  return [bundle.drawing ? 'Drawing your change' : undefined, lease].filter(Boolean).join(' · ') || undefined;
}

/** Who works on the document now, from its leases: `Leased by Ada since 5:04 PM`, with the page or view when a lease holds one. */
export function leaseNote(leases: readonly BundleLease[]): string | undefined {
  if (!leases.length) return undefined;
  const one = (l: BundleLease): string => {
    const at = new Date(l.since);
    const clock = Number.isNaN(at.getTime()) ? '' : ` since ${at.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
    return `${l.by}${l.on ? ` on ${l.on}` : ''}${clock}`;
  };
  const more = leases.length > 2 ? ` and ${leases.length - 2} more` : '';
  return `Leased by ${leases.slice(0, 2).map(one).join('; ')}${more}`;
}

/** A document has an overview page only when there is more than one view to choose from; one with a single view opens on it (VAN-3041). */
export function hasOverview(bundle: Bundle): boolean {
  return pickerOrder(bundle.views).length > 1;
}

/** The first view a reader should see: the first one that is not a part. */
export function firstView(views: readonly BundleView[]): BundleView | undefined {
  return views.find((v) => !v.hidden) ?? views[0];
}

/** A `group` is a path: "Platform / Identity" nests Identity inside Platform. */
export function groupPath(group: string | undefined): string[] {
  return (group ?? 'Views').split(' / ').map((s) => s.trim()).filter(Boolean);
}

export interface PickerGroup {
  readonly name: string;
  /** The full path, for remembering fold state: "Platform / Identity". */
  readonly path: string;
  readonly groups: PickerGroup[];
  readonly views: BundleView[];
}

/** The picker as a tree of folding groups. Groups appear where their first view does; views keep document order. */
export function pickerTree(views: readonly BundleView[], parts = false): PickerGroup[] {
  const roots: PickerGroup[] = [];
  const find = (list: PickerGroup[], name: string, path: string): PickerGroup => {
    let g = list.find((x) => x.name === name);
    if (!g) {
      g = { name, path, groups: [], views: [] };
      list.push(g);
    }
    return g;
  };
  for (const v of views) {
    if (v.hidden && !parts) continue;
    let list = roots;
    let group: PickerGroup | undefined;
    let path = '';
    for (const name of groupPath(v.group)) {
      path = path ? `${path} / ${name}` : name;
      group = find(list, name, path);
      list = group.groups;
    }
    group?.views.push(v);
  }
  return roots;
}

/** The base view with another picture of it swapped in. */
export function withPicture(base: BundleView, pic: BundlePicture): BundleView {
  const { figureHeight: _old, ...rest } = base;
  return { ...rest, svg: pic.svg, width: pic.width, height: pic.height, ...(pic.figureHeight !== undefined ? { figureHeight: pic.figureHeight } : {}), boxes: pic.boxes, edges: pic.edges, ...(pic.board ? { board: pic.board } : {}) };
}

declare global {
  interface Window {
    __VANTAGE__?: Bundle;
  }
}

/** The boxes of a view's first story step, as one rect: where a picture too wide to read whole opens. */
export function firstStepRect(view: BundleView | undefined): { x: number; y: number; w: number; h: number } | undefined {
  // A deck opens on its first slide, whole.
  const slide = view?.deck?.slides[0];
  if (view && slide) return { x: 0, y: slide.top, w: view.width, h: view.deck!.slideHeight };
  const step = view?.paths?.[0]?.steps[0];
  if (!view || !step) return undefined;
  // The drawn edge names the boxes on screen: a step into a box folded inside another lands on the one drawn.
  const edge = step.edgeId !== undefined ? view.edges.find((e) => e.id === step.edgeId) : undefined;
  const ends = edge ? [edge.from, edge.to] : [step.from, step.to];
  const bs = view.boxes.filter((b) => ends.includes(b.id));
  if (!bs.length) return undefined;
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y };
}

/** Where a link by hash goes when it names a view another document holds now; undefined when this document shows it. */
export function movedHref(bundle: Bundle, hash: string): string | undefined {
  const view = decodeURIComponent(hash.replace(/^#/, '').split(/[/?]/)[0] ?? '');
  const to = view && !bundle.views.some((v) => v.id === view) ? bundle.hub?.moved?.[view] : undefined;
  return to !== undefined ? `${to}${hash}` : undefined;
}
