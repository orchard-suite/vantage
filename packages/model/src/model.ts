/**
 * The resolved model: what the layout engine and renderer consume. Every id
 * is final, every type is resolved, every relation endpoint exists.
 */
import type { Claim } from './schema-support.ts';
import type { Artifact, DocsContract, EvidenceLine, EvidenceTie } from './schema-docs.ts';
import type { GuideDefinition } from './schema-guide.ts';
import type { NodeRole, NodeShape } from './types.ts';
import { markName, type NamedArrow } from './board.ts';
import type { BoardMark } from './schema-board.ts';
import type { Arrangement, BoardView, DeckView, Direction, DocView, EdgeStyle, FlowView, GoalsView, Head, PageView, Provenance, RelationKind, RoadmapLook, RoadmapView, SequenceView, Style, TimelineView, WalkthroughView } from './schema.ts';
import type { Annotation, Fact, Highlight, NodeSize, Pins, StoryPath } from './schema-story.ts';
import type { Diagnostic } from './diagnostics.ts';
import type { DeckStyle } from './schema-style.ts';
import type { PageTemplate } from './schema-template.ts';
import type { NodeOpenItem } from './schema-open.ts';

export { BOARD_SHAPES, MARK_KINDS, markKind, markName, namedArrows, applyBoard, type BoardOp, type BoardShape, type BoardState, type MarkKind, type NamedArrow } from './board.ts';
export type { BoardMark } from './schema-board.ts';

export interface ModelNode {
  readonly id: string;
  readonly name: string;
  readonly typeName: string;
  readonly role: NodeRole;
  readonly shape: NodeShape;
  readonly color: string;
  readonly icon?: string;
  readonly subtitle?: string;
  readonly description?: string;
  readonly url?: string;
  /** Decision records the YAML cites for this box, as written (SHOP-2001 or adr:<ULID>). */
  readonly decisions?: readonly string[];
  /** Glossary terms the box is about, as written (VAN-3099); a hub resolves each for its reader. */
  readonly terms?: readonly string[];
  readonly tags: readonly string[];
  readonly style: Style;
  readonly count?: number;
  readonly facts: readonly Fact[];
  readonly bullets: readonly string[];
  readonly value?: string;
  readonly size: NodeSize;
  readonly note?: string;
  /** Resolved picture location: an absolute path, a URL, or a data URL. */
  readonly image?: string;
  readonly imageSize?: { readonly w: number; readonly h: number };
  readonly parentId?: string;
  readonly childIds: readonly string[];
  readonly depth: number;
  /** Which file declared it; imported nodes keep their namespace prefix in `id`. */
  readonly namespace?: string;
  /** The observed entity this node stands for, as source:id. */
  readonly bind?: string;
  /** Where the observed values on this node came from, when it is bound and overlaid. */
  readonly provenance?: Provenance;
  /** What is open against the bound entity, when the overlay found any. */
  readonly openItems?: readonly NodeOpenItem[];
}

export interface ModelRelation {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly description?: string;
  readonly kind: RelationKind;
  readonly via: readonly string[];
  readonly tags: readonly string[];
  readonly both: boolean;
  readonly weight: number;
  readonly color?: string;
  readonly style: EdgeStyle;
  readonly heads?: { readonly from?: Head | undefined; readonly to?: Head | undefined };
  /** The view that declared it, or undefined for model-level relations. */
  readonly viewId?: string;
}

export interface ResolvedRelationView {
  readonly kind: 'relation';
  readonly id: string;
  readonly title: string;
  readonly group?: string;
  readonly hidden?: boolean;
  readonly question?: string;
  readonly notes?: string;
  readonly tags: readonly string[];
  readonly direction: Direction;
  readonly relations: readonly ModelRelation[];
  /** Nodes requested without a relation. */
  readonly extraNodes: readonly string[];
  readonly subtree: readonly string[];
  readonly detail?: number;
  readonly expand: readonly string[];
  readonly collapse: readonly string[];
  readonly hide: readonly string[];
  /** This view's parent overrides: node id to container id, or `root`. */
  readonly reparent: Readonly<Record<string, string>>;
  readonly arrange: readonly Arrangement[];
  /** Draw a legend: always, never, or 'auto' when the view mixes line styles a reader must tell apart. */
  readonly legend: boolean | 'auto';
  /** Exported pictures draw open item badges too. */
  readonly openItems?: boolean;
  readonly paths: readonly ResolvedPath[];
  readonly annotations: readonly Annotation[];
  readonly highlights: readonly Highlight[];
  readonly narrative: boolean;
  readonly pins?: Pins;
}

export interface ResolvedPathStep {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly text?: string;
  /** Badge text: a number by default, or the author's id such as 4a. */
  readonly badge: string;
}

export interface ResolvedPath extends Omit<StoryPath, 'steps'> {
  readonly id: string;
  readonly color: string;
  readonly steps: readonly ResolvedPathStep[];
}

export interface ResolvedSequenceView extends Omit<SequenceView, 'tags'> {
  readonly tags: readonly string[];
}
export interface ResolvedFlowView extends Omit<FlowView, 'tags'> {
  readonly tags: readonly string[];
}
export interface ResolvedWalkthroughView extends Omit<WalkthroughView, 'tags'> {
  readonly tags: readonly string[];
}

export interface ResolvedPageView extends Omit<PageView, 'tags'> {
  readonly tags: readonly string[];
}

export interface ResolvedTimelineView extends Omit<TimelineView, 'tags'> {
  readonly tags: readonly string[];
}

/** A roadmap: the kind it draws is always named, and where it opens (VAN-3036). */
export interface ResolvedRoadmapView extends Omit<RoadmapView, 'tags' | 'look' | 'of'> {
  readonly tags: readonly string[];
  /** The kind, as its file names it; `.` for the kind the view's own document defines; empty for a view that names a query and no kind, which draws across kinds. */
  readonly of: string;
  readonly look: RoadmapLook;
}

/** A goal tree: the cut and the year it draws are the hub's to fill where the view names none (VAN-5054). */
export interface ResolvedGoalsView extends Omit<GoalsView, 'tags'> {
  readonly tags: readonly string[];
}

/** A whiteboard: every mark where its file puts it, and every arrow with an id (VAN-3056). */
export interface ResolvedBoardView extends Omit<BoardView, 'tags' | 'marks' | 'arrows'> {
  readonly tags: readonly string[];
  readonly marks: readonly BoardMark[];
  readonly arrows: readonly NamedArrow[];
}

/** A page of prose: Markdown from a file beside the document or written in it, read alone or beside a view. */
export interface ResolvedDocView extends Omit<DocView, 'tags'> {
  readonly tags: readonly string[];
  /** The folder of the document file on disk, where the files the page embeds are read; absent when the document is not a file (in the hub, a path is the attachment's own). */
  readonly dir?: string;
}

/** A deck of slides: Markdown from a file beside the document or written in it, one slide per `##` section (VAN-3033). */
export interface ResolvedDeckView extends Omit<DeckView, 'tags'> {
  readonly tags: readonly string[];
  /** The folder of the document file on disk, where the pictures the slides embed are read. */
  readonly dir?: string;
}

/** A view whose content is Markdown: a doc view's page or a deck's slides. */
export type ResolvedProseView = ResolvedDocView | ResolvedDeckView;

export type ResolvedView = ResolvedRelationView | ResolvedSequenceView | ResolvedFlowView | ResolvedWalkthroughView | ResolvedPageView | ResolvedTimelineView | ResolvedDocView | ResolvedDeckView | ResolvedRoadmapView | ResolvedGoalsView | ResolvedBoardView;

/** Whether a view's content is Markdown the document carries: a doc view or a deck. */
export function isProseView<V extends { readonly kind: string }>(v: V): v is Extract<V, { readonly kind: 'doc' | 'deck' }> {
  return v.kind === 'doc' || v.kind === 'deck';
}

export interface Model {
  readonly title: string;
  readonly author?: string;
  readonly updated?: string;
  readonly description?: string;
  readonly theme: 'light' | 'dark' | 'print' | 'colorblind' | 'auto';
  readonly nodes: ReadonlyMap<string, ModelNode>;
  readonly roots: readonly string[];
  readonly relations: readonly ModelRelation[];
  readonly views: readonly ResolvedView[];
  /** Custom icons from `icons:` blocks: icon id to the file or URL that draws it. */
  readonly icons: ReadonlyMap<string, string>;
  /** The docs contract, when the document has one. */
  readonly docs?: DocsContract;
  /** The book this document is, when it is a guide. */
  readonly guide?: GuideDefinition;
  /** The style this document defines, when it is a style (VAN-3034). */
  readonly style?: DeckStyle;
  /** What the template this document is says of itself, when it is one (VAN-3046). */
  readonly template?: PageTemplate;
  /** Files kept and never drawn; `file` is resolved as a picture's is. */
  readonly artifacts: readonly Artifact[];
  /** The code its boxes and sections were read from. */
  readonly evidence: readonly EvidenceTie[];
  /** Every other line its boxes, views, and sections rest on. */
  readonly supports: readonly EvidenceLine[];
  /** The claims it holds, each with what it rests on (VAN-3221). */
  readonly claims: readonly Claim[];
  readonly diagnostics: readonly Diagnostic[];
}

const REMOTE = /^(https?:|data:)/;

const DOCUMENT_PATH = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9._/-]+$/;

/** Whether a path names a file inside the document's folder: relative, no `.` or `..` part, letters, digits, dots, dashes, underscores, and slashes. */
export function isDocumentPath(path: string): boolean {
  return DOCUMENT_PATH.test(path);
}

/** Whether a path names a practice: steps of a guide page a reader does on the page itself. */
export const isPractice = (ref: string): boolean => /(^|\/)practices\/[a-z0-9-]+\.json$/.test(ref);

/** The kinds of view a hub draws from its items each time one is read (VAN-3036, VAN-5054): the document holds no item, so no picture of one is stored, lent, or set in a file of pages. */
export const LIVE_VIEW_KINDS = ['roadmap', 'goals'] as const;
export type LiveViewKind = (typeof LIVE_VIEW_KINDS)[number];
export const isLiveView = (kind: string): kind is LiveViewKind => (LIVE_VIEW_KINDS as readonly string[]).includes(kind);

/** The views that are pictures: every view but the doc views and decks, which are Markdown. Exports and publications of pictures walk these. */
export function pictureViews<V extends { readonly kind: string }>(views: readonly V[]): V[] {
  return views.filter((v) => !isProseView(v));
}

/** The Markdown files the model's doc views and decks read. */
export function docRefs(model: Pick<Model, 'views'>): string[] {
  return [...new Set(model.views.flatMap((v) => (isProseView(v) && v.file !== undefined ? [v.file] : [])))].sort();
}

/** Every mark of every whiteboard the document holds. */
export function boardMarks(model: Pick<Model, 'views'>): BoardMark[] {
  return model.views.flatMap((v) => (v.kind === 'board' ? v.marks : []));
}

/** Every thing a link or a comment may name as a box: the nodes, and the marks of a whiteboard. */
export function boxNames(model: Pick<Model, 'views' | 'nodes'>): Map<string, string> {
  return new Map([...[...model.nodes.values()].map((n) => [n.id, n.name] as const), ...boardMarks(model).map((m) => [m.id, markName(m)] as const)]);
}

/** The files a model reads: custom icon files, pictures, the Markdown of its doc views, and its artifacts. URLs and data URLs are not files. */
export function assetRefs(model: Model): string[] {
  const refs = new Set<string>(docRefs(model));
  for (const ref of model.icons.values()) if (!REMOTE.test(ref)) refs.add(ref);
  for (const n of model.nodes.values()) if (n.image !== undefined && !REMOTE.test(n.image)) refs.add(n.image);
  for (const m of boardMarks(model)) if (m.picture !== undefined && !REMOTE.test(m.picture)) refs.add(m.picture);
  for (const a of model.artifacts) refs.add(a.file);
  return [...refs].sort();
}

export function nodeOf(model: Model, id: string): ModelNode {
  const n = model.nodes.get(id);
  if (!n) throw new Error(`unknown node ${id}`);
  return n;
}

export function ancestorsOf(model: Model, id: string): string[] {
  const out: string[] = [];
  let cur = model.nodes.get(id)?.parentId;
  while (cur !== undefined) {
    out.push(cur);
    cur = model.nodes.get(cur)?.parentId;
  }
  return out;
}

export function descendantsOf(model: Model, id: string): string[] {
  const out: string[] = [];
  const stack = [...(model.nodes.get(id)?.childIds ?? [])];
  while (stack.length) {
    const c = stack.pop()!;
    out.push(c);
    stack.push(...(model.nodes.get(c)?.childIds ?? []));
  }
  return out;
}

export function viewOf(model: Model, id: string): ResolvedView | undefined {
  return model.views.find((v) => v.id === id);
}
