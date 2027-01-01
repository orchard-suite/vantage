/**
 * The Vantage document schema. One file holds a model (nodes), the truth
 * about how they talk (relations), and any number of views that each tell
 * one story over that model.
 *
 * Everything an author can write is defined here, once, with zod. The JSON
 * Schema shipped to agents is generated from these definitions.
 */
import { DOCUMENT_REF, FIELD_ID, FieldValueSchema, PageTemplateSchema, TEMPLATE_REF } from './schema-template.ts';
import { DeckStyleSchema } from './schema-style.ts';
import { ClaimSchema } from './schema-support.ts';
import { ArtifactSchema, DocsSchema, EvidenceSchema } from './schema-docs.ts';
import { GuideSchema } from './schema-guide.ts';
import { z } from 'zod';
import { KindLabelSchema } from './schema-labels.ts';
import { RequestTypesSchema } from './schema-requests.ts';
import { GoalsSchema } from './schema-goals.ts';
import { StepLevelsSchema, KindSproutSchema } from './schema-steps.ts';
import { KindChangesSchema, LifecycleMoveSchema, LifecycleStateSchema } from './schema-lifecycle.ts';
import { AnnotationSchema, FactSchema, FrameSchema, HighlightSchema, MatrixSchema, PanelSchema, PathSchema, PinsSchema, SizeSchema } from './schema-story.ts';
import { ObserveSchema } from './schema-observe.ts';
import { BOARD_MAX, BoardArrowSchema, BoardMarkSchema } from './schema-board.ts';
import { NodeOpenItemSchema } from './schema-open.ts';
import { KindChecksSchema } from './schema-evidence.ts';
import { KindRulesSchema } from './schema-rules.ts';

/** Agents write `reply: 201` and mean the text; accept numbers wherever a short label goes. */
const text = z.union([z.string(), z.number()]).transform((v) => String(v));

const ids = z.union([z.string(), z.array(z.string())]).transform((v) => (Array.isArray(v) ? v : [v]));

/** Where an observed value came from. Set by the hub overlay from a bound entity; authors never write it. */
export const ProvenanceSchema = z
  .object({
    source: z.string().describe('Connector source id, for example orrery or kubectl'),
    sourceId: z.string().describe('The entity id inside that source'),
    observed: z.string().describe('ISO timestamp of the last observation'),
    url: z.string().optional().describe('Where the source shows this entity'),
  })
  .strict();

export const StyleSchema = z
  .object({
    dashed: z.boolean().optional().describe('Dashed border: a logical grouping, not a real container'),
    plural: z.boolean().optional().describe('Draw as a stack to suggest many instances'),
    emphasis: z.enum(['none', 'low', 'high']).optional().describe('Visual weight within its view'),
    frame: FrameSchema.optional(),
    fill: z.string().optional().describe('Explicit background color (hex or palette name)'),
    stroke: z.string().optional().describe('Explicit border color (hex or palette name)'),
  })
  .strict();

const nodeBase = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.\-]*$/, 'ids are letters, digits, _ . -').optional(),
    name: z.string().min(1).describe('Human label, two or three words. Machine names go in subtitle'),
    type: z.string().optional().describe('A built-in or locally defined type; sets icon, color, shape, role'),
    subtitle: text.optional().describe('Technology, machine name, or qualifier under the name'),
    description: z.string().optional().describe('Markdown shown on hover or click'),
    icon: z.string().optional().describe('Icon id as pack/name, for example azure/aks or generic/database'),
    shape: z.enum(['box', 'rounded', 'cylinder', 'person', 'cloud', 'hexagon', 'pill', 'document', 'queue', 'ellipse', 'circle', 'diamond', 'parallelogram', 'triangle']).optional().describe('Override the type shape'),
    image: z.string().optional().describe('Picture file (relative to the document) or URL; the name becomes its caption'),
    imageWidth: z.number().positive().optional(),
    imageHeight: z.number().positive().optional(),
    color: z.string().optional().describe('Palette family: slate blue violet emerald amber red teal pink'),
    tags: z.array(z.string()).optional(),
    url: z.string().optional().describe('Link opened from the viewer'),
    decisions: z.array(z.string()).optional().describe('Decision records that govern this box, cited as PREFIX-NNNN (SHOP-2001) or adr:<ULID>; a hub shows them on the box'),
    terms: z.array(z.string().min(1)).optional().describe("Glossary terms this box is about, by a term's name, other name, or id (cost-plus); a hub lists them in the box's panel with each definition (VAN-3099)"),
    style: StyleSchema.optional(),
    count: z.number().int().positive().optional().describe('How many of these exist; shown as a badge'),
    facts: z.array(FactSchema).optional().describe('Label: value lines shown in the box, for example "Cost center: 3301"'),
    bullets: z.array(text).optional().describe('Short lines listed in the box'),
    value: text.optional().describe('One big figure the box is about, for example $250 or 10.50.120.0/21'),
    size: SizeSchema.optional(),
    note: z.string().optional().describe('A sticky note pinned beside this node in every view'),
    bind: z.string().optional().describe('Observed entity this node stands for, as source:id; it inherits facts, freshness, and drift checks'),
    observe: ObserveSchema.optional().describe('Fill this node from a source: the hub draws its observed entities inside it on every render'),
    provenance: ProvenanceSchema.optional(),
    openItems: z.array(NodeOpenItemSchema).optional().describe('What is open against the bound entity now; set by the hub overlay, authors never write it'),
  })
  .strict();

export interface NodeInput extends z.input<typeof nodeBase> {
  children?: NodeInput[] | undefined;
}
export interface NodeOutput extends z.output<typeof nodeBase> {
  children?: NodeOutput[] | undefined;
}

export const NodeSchema: z.ZodType<NodeOutput, NodeInput> = nodeBase.extend({
  children: z.lazy(() => z.array(NodeSchema)).optional(),
});

export const HeadSchema = z.enum(['open', 'filled', 'diamond', 'circle', 'none', 'many', 'one', 'one-or-many', 'zero-or-one']);

export const RelationSchema = z
  .object({
    id: z.string().optional(),
    from: ids.describe('Source node id or list of ids'),
    to: ids.describe('Target node id or list of ids'),
    label: text.optional().describe('What happens on this arrow: a verb phrase, never "connection"'),
    description: z.string().optional().describe('The sentence a reader needs on click'),
    kind: z.enum(['sync', 'async', 'data', 'deploy', 'auth', 'observe', 'manage']).optional().describe('Arrow style family'),
    via: ids.optional().describe('Nodes the relation passes through, in order'),
    tags: z.array(z.string()).optional(),
    both: z.boolean().optional().describe('Arrowheads at both ends'),
    weight: z.number().positive().optional().describe('Layout importance; heavier arrows get straighter paths'),
    color: z.string().optional(),
    style: z.enum(['orthogonal', 'straight', 'curved']).optional().describe('Line style; orthogonal is the default'),
    heads: z
      .object({ from: HeadSchema.optional(), to: HeadSchema.optional() })
      .strict()
      .optional()
      .describe('Arrowhead per end: open, filled, diamond, circle, none; crow\'s foot for ER: many, one, one-or-many, zero-or-one'),
  })
  .strict();

export const ArrangementSchema = z
  .object({
    node: z.string().describe('The container this hint applies to; "root" is the canvas'),
    as: z.enum(['auto', 'flow', 'grid', 'row', 'column', 'mirror', 'ring', 'outline', 'matrix']).optional()
      .describe('flow follows the arrows; grid, row, column pack peers; mirror sets halves face to face; ring puts one child in the middle; outline indents like a tree; matrix places by tags'),
    direction: z.enum(['right', 'down', 'left', 'up']).optional(),
    columns: z.number().int().positive().optional().describe('Grid column count'),
    order: z.array(z.string()).optional().describe('Explicit child order; unnamed children follow'),
    layers: z.array(z.array(z.string())).optional().describe('Explicit tiers for a flow, first tier first; children not named are layered by their arrows'),
    center: z.string().optional().describe('The child in the middle of a ring; default is the most connected'),
    matrix: MatrixSchema.optional(),
    divider: z.boolean().optional().describe('Draw a line between halves of a mirror or the cells of a matrix'),
    align: z.enum(['start', 'center', 'end']).optional(),
    gap: z.number().optional(),
  })
  .strict();

export const IncludeSchema = z
  .object({
    tags: z.array(z.string()).optional().describe('Model relations carrying any of these tags'),
    relations: z.array(z.string()).optional().describe('Model relation ids'),
    nodes: z.array(z.string()).optional().describe('Nodes to show even without a relation'),
    subtree: z.array(z.string()).optional().describe('Show every descendant of these nodes'),
  })
  .strict();

const viewBase = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  group: z.string().optional().describe('Picker group; nest with " / " (Platform / Identity); views keep file order inside a group'),
  hidden: z.boolean().optional().describe('A part other views build on with extends. Left out of the picker, presenting, and whole-document exports until the reader turns on Show parts'),
  question: z.string().optional().describe('The question this view answers; shown as the view notes'),
  notes: z.string().optional().describe('Markdown shown beside the diagram'),
  tags: z.array(z.string()).optional(),
});

export const RelationViewSchema = viewBase
  .extend({
    kind: z.literal('relation').default('relation'),
    extends: ids.optional().describe('Other relation views whose relations and arrangement this view inherits'),
    include: IncludeSchema.optional(),
    relations: z.array(RelationSchema).optional().describe('Relations specific to this view'),
    direction: z.enum(['right', 'down']).optional().describe('Main flow direction for the canvas'),
    detail: z.number().int().min(0).optional().describe('Depth cut below the deepest participant; 0 shows participants only'),
    expand: z.array(z.string()).optional().describe('Containers always opened in this view'),
    collapse: z.array(z.string()).optional().describe('Containers shown as one box in this view'),
    hide: z.array(z.string()).optional().describe('Nodes removed from this view with their relations'),
    reparent: z.record(z.string(), z.string()).optional().describe('Node id to the container it sits in for this view only; "root" lifts it to the canvas. A second tree over the same resources'),
    arrange: z.array(ArrangementSchema).optional(),
    legend: z.boolean().optional().describe('Draw a legend of the arrow kinds and colors used; by default one appears when the view mixes line styles'),
    openItems: z.boolean().optional().describe('Draw the open item badges on bound boxes in exported pictures (SVG, PNG, PDF) too; the viewers always show them'),
    paths: z.array(PathSchema).optional().describe('Numbered journeys over the arrows, each with its own color and a narrative under the diagram'),
    annotations: z.array(AnnotationSchema).optional().describe('Notes pinned to nodes, and paragraphs under the diagram'),
    highlights: z.array(HighlightSchema).optional().describe('Frames around sets of siblings; members are kept together'),
    narrative: z.boolean().optional().describe('Write the path steps as a numbered list under the diagram; default true when paths exist'),
    pins: PinsSchema.optional().describe('Geometry kept from an import; pinned boxes never move, the engine places the rest around them'),
  })
  .strict();

export interface SequenceStepInput {
  from?: string | undefined;
  to?: string | undefined;
  label?: string | number | undefined;
  description?: string | undefined;
  kind?: 'sync' | 'async' | 'reply' | undefined;
  reply?: string | number | undefined;
  steps?: SequenceStepInput[] | undefined;
  alt?: string | undefined;
  opt?: string | undefined;
  loop?: string | undefined;
  par?: string | undefined;
  else?: SequenceStepInput[] | undefined;
  note?: string | undefined;
  over?: string | string[] | undefined;
  create?: boolean | undefined;
  destroy?: string | undefined;
}
export interface SequenceStepOutput extends Omit<SequenceStepInput, 'steps' | 'else' | 'over' | 'label' | 'reply'> {
  label?: string | undefined;
  reply?: string | undefined;
  steps?: SequenceStepOutput[] | undefined;
  else?: SequenceStepOutput[] | undefined;
  over?: string[] | undefined;
}

export const SequenceStepSchema: z.ZodType<SequenceStepOutput, SequenceStepInput> = z.lazy(() =>
  z
    .object({
      from: z.string().optional(),
      to: z.string().optional(),
      label: text.optional(),
      description: z.string().optional(),
      kind: z.enum(['sync', 'async', 'reply']).optional(),
      reply: text.optional().describe('Label of the return arrow drawn after nested steps'),
      steps: z.array(SequenceStepSchema).optional().describe('Steps that happen while this call is active'),
      alt: z.string().optional().describe('Fragment: condition for the steps below'),
      opt: z.string().optional(),
      loop: z.string().optional(),
      par: z.string().optional(),
      else: z.array(SequenceStepSchema).optional().describe('Steps of the else branch of an alt fragment'),
      note: z.string().optional().describe('A note placed over one or more participants'),
      over: ids.optional(),
      create: z.boolean().optional().describe('This message creates its target: the participant box appears at this row'),
      destroy: z.string().optional().describe('Participant whose lifeline ends here with a cross'),
    })
    .strict(),
);

export const SequenceViewSchema = viewBase
  .extend({
    kind: z.literal('sequence'),
    participants: z.array(z.string()).optional().describe('Left to right order; unnamed participants follow by first use'),
    steps: z.array(SequenceStepSchema).min(1),
  })
  .strict();

export const FlowStepSchema = z
  .object({
    id: z.string(),
    text: z.string(),
    shape: z.enum(['start', 'end', 'process', 'decision', 'io', 'subprocess', 'wait', 'document']).optional(),
    lane: z.string().optional(),
    node: z.string().optional().describe('Model node this step belongs to; used for icon and hover'),
    description: z.string().optional(),
  })
  .strict();

export const FlowEdgeSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    label: text.optional().describe('Branch label, for example yes / no'),
    kind: z.enum(['sync', 'async']).optional(),
  })
  .strict();

export const FlowViewSchema = viewBase
  .extend({
    kind: z.literal('flow'),
    direction: z.enum(['right', 'down']).optional(),
    lanes: z.array(z.string()).optional().describe('Swimlanes in order'),
    layers: z.array(z.array(z.string()).min(1)).optional().describe('Columns (rows when direction is down) in order, each a list of step ids; a step not named keeps the column the flow gives it'),
    steps: z.array(FlowStepSchema).min(1),
    edges: z.array(FlowEdgeSchema),
  })
  .strict();

export const WalkthroughStepSchema = z
  .object({
    title: z.string(),
    text: z.string().optional(),
    highlight: z.array(z.string()).optional().describe('Node or relation ids lit up on this step'),
    focus: z.string().optional().describe('Node the camera centers on'),
    view: z.string().optional().describe('Switch to this view for this step'),
  })
  .strict();

export const WalkthroughViewSchema = viewBase
  .extend({
    kind: z.literal('walkthrough'),
    view: z.string().describe('The relation view the walkthrough plays over'),
    steps: z.array(WalkthroughStepSchema).min(1),
  })
  .strict();

export const PageViewSchema = viewBase
  .extend({
    kind: z.literal('page'),
    columns: z.number().int().positive().optional().describe('Panel columns; default 1'),
    panels: z.array(PanelSchema).min(1).describe('Headings, prose, and embedded views composed on one canvas'),
  })
  .strict();

export const TimelineItemSchema = z
  .object({
    id: z.string().optional(),
    text: z.string().min(1),
    lane: z.string().optional().describe('Owner or epic; one band per lane'),
    start: z.string().describe('ISO date, or a plain label when `scale: ordinal`'),
    end: z.string().optional().describe('Omit for a milestone'),
    color: z.string().optional(),
    node: z.string().optional().describe('Model node this item belongs to'),
    description: z.string().optional(),
  })
  .strict();

export const TimelineViewSchema = viewBase
  .extend({
    kind: z.literal('timeline'),
    lanes: z.array(z.string()).optional().describe('Band order; unnamed lanes follow by first use'),
    scale: z.enum(['date', 'ordinal']).optional().describe('date reads ISO dates; ordinal uses the labels in start as equal steps'),
    items: z.array(TimelineItemSchema).min(1),
    dependencies: z.array(z.object({ from: z.string(), to: z.string() }).strict()).optional().describe('Item ids; drawn as arrows from end to start'),
  })
  .strict();

/** Where a glossary's terms belong (VAN-3099): the workspace's owner scope, the program it serves, or the workspace alone. */
export const GlossaryScopeSchema = z.union([z.literal(true), z.enum(['owner', 'program', 'workspace'])]);
export type GlossaryScope = 'owner' | 'program' | 'workspace';

export const DocViewSchema = viewBase
  .extend({
    kind: z.literal('doc'),
    file: z.string().optional().describe('The page as a Markdown file, a path relative to the document'),
    text: z.string().optional().describe('The page as Markdown written here, for a short page; use file for a long one'),
    line: z.string().optional().describe('What the page is about, in one or two sentences; a guide shows it under the title and in its help'),
    features: z.array(z.string().min(1)).optional().describe("The features of the program this page of a guide documents, by the id their repository declares"),
    yours: z.string().optional().describe("What a page about an agent or a tool says stays the reader's own to do, in a few words: You press Send"),
    teaches: z.array(z.string().min(1)).optional().describe('The words this page of a guide teaches: the basics of no page before it, on any path, may use one'),
    was: z.array(z.string().min(1)).optional().describe('The ids this page of a guide had before, or of the pages folded into it: their old addresses open this one. A part that moved here from another page is that page and the part, orders#refunds'),
    beside: z.string().optional().describe('A picture kept beside the prose while it is read, in this document or another of its workspace (map>requests); the boxes a passage names light up as it scrolls by'),
    template: z.string().regex(TEMPLATE_REF, 'a template is one Vantage ships (runbook), or a space\'s own by its address (shop/release-note, shop/release-note@2)').optional().describe('The page template this page was made from, by name (runbook) or by its document (shop/release-note), with @N to pin an edition: the check warns on a section it requires and the page lacks'),
    fields: z.record(z.string().regex(FIELD_ID), FieldValueSchema).optional().describe("The page's own values for the fields its template defines, or the template of its folder: { date: 2026-03-04, attendees: [ada@example.com] }"),
    glossary: GlossaryScopeSchema.optional().describe("The page is a glossary: each ## heading one term (VAN-3099). true or owner puts its terms at the workspace's owner scope, program at the program it serves, workspace at the workspace alone"),
  })
  .strict();

/** A deck: slides in Markdown, one per `##` section, each drawn in a layout (VAN-3033). */
const SLUG = /^[a-z0-9][a-z0-9-]*$/;

/**
 * A data set a deck's blocks read (VAN-3035), as an Orrery report's front
 * matter names one: a saved query or a report's data set read through an
 * Orrery source of the deck's workspace, the entities of one type a source
 * observed, or rows in a JSON file beside the document.
 */
export const DeckDataSchema = z.union([
  z.object({ source: z.string().regex(SLUG, 'a source slug').describe('An Orrery source of this workspace'), query: z.string().min(1).describe('A saved query id, run as the source reads') }).strict(),
  z.object({ source: z.string().regex(SLUG, 'a source slug').describe('An Orrery source of this workspace'), report: z.string().min(1).describe("A report's key"), set: z.string().min(1).describe('The data set its newest edition kept') }).strict(),
  z.object({ source: z.string().regex(SLUG, 'a source slug').describe('Any source of this workspace'), type: z.string().min(1).describe('The type of the entities it observed; one row each'), columns: z.array(z.string().min(1)).optional().describe('The facts kept as columns, after the name; default every fact') }).strict(),
  z.object({ file: z.string().min(1).describe('A JSON file beside the document: a list of rows, or { columns, rows }') }).strict(),
]);
export type DeckData = z.output<typeof DeckDataSchema>;

export const DeckViewSchema = viewBase
  .extend({
    kind: z.literal('deck'),
    file: z.string().optional().describe('The slides as a Markdown file, a path relative to the document; one slide per ## section'),
    text: z.string().optional().describe('The slides as Markdown written here, for a short deck; use file for a long one'),
    style: z.string().optional().describe('The style the slides are drawn in, by name, or name@edition to pin one; none for the plain house look'),
    data: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/, 'a data set name: lowercase letters, digits, and _'), DeckDataSchema).optional().describe("The data sets the slides' stats, chart, and table blocks read by name (VAN-3035)"),
  })
  .strict();

/** How a roadmap draws its items (VAN-3036, VAN-3125): one timeline of its initiatives, one initiative as its path, or the flow of what waits on what. A lineup orders items in lanes; a view that names lanes draws the timeline. */
/** How a file names a kind (VAN-3144): its address, the slug of its space and of its document (`shop/work`), with `~` for the writer's own space. A code that was once a kind's prefix still names it. */
export const KIND_REF = /^(?:(?:~|[a-z0-9][a-z0-9-]*)\/[a-z0-9][a-z0-9-]*|[A-Z][A-Z0-9]{1,11})$/;

/** In a view's `of`: the kind the view's own document defines. */
export const OWN_KIND = '.';
/** A kind's address as one path segment of a URL, `shop:work`: a slash would split it. The hub reads it back as the address. */
export const kindPath = (address: string): string => address.replace('/', ':');

export const ROADMAP_LOOKS = ['schedule', 'initiatives', 'ranked', 'timeline', 'path', 'flow', 'lanes'] as const;
export type RoadmapLook = (typeof ROADMAP_LOOKS)[number];

/** A roadmap: a kind's items, drawn from the hub each time it is read, never held in the file (VAN-3036). */
export const RoadmapViewSchema = viewBase
  .extend({
    kind: z.literal('roadmap'),
    of: z.string().regex(KIND_REF, 'a kind, as space/kind').optional().describe("The kind whose items it draws, by its address (space/kind); by default the kind this document defines. With a query and no kind, it draws what the query names across kinds"),
    look: z.enum(ROADMAP_LOOKS).optional().describe("What it opens on (VAN-3166, VAN-3180): schedule, shown as Builders, each program's builders as lanes of the cards they run next in agent time (the default); initiatives, shown as Epics, each epic one line of its parts in the order they run, drawn live on a page and as the timeline in an export; ranked, each program's open work as one list in its order; timeline, each outcome a lane of its parts on one calendar; path, the timeline opened on the outcome toward names; or flow, each outcome a lane with every item after the work it waits on. lanes is read as schedule"),
    toward: z.string().regex(/^[A-Z][A-Z0-9]{1,11}-[0-9]+$/, 'an item key').optional().describe('An item, by key: the epic a path follows, or a milestone the timeline marks'),
    query: z.string().max(2000).optional().describe('The item query that narrows what it draws (VAN-3042): label: area=api state: open, or a saved query as saved: <slug>. Each reader sees the items of it they may see'),
    lanes: z.string().regex(/^[a-z][a-z0-9_-]*$/, 'scope, or another field or label of an item').optional().describe("What the timeline's lanes are (VAN-3050): scope, a lane per team that owns the work, with each team's load over time against the hours a week it states; or any other field or label of the items, such as owner, plan, state, or size. By default a lane per epic. A view that names it opens on the timeline"),
  })
  .strict();

/** A goal tree (VAN-5054): the goals of one cut of the Goals place, drawn from the hub each time it is read, never held in the file. */
export const GoalsViewSchema = viewBase
  .extend({
    kind: z.literal('goals'),
    cut: z.string().regex(/^[a-z0-9][a-z0-9:._-]*$/, 'mine, everyone, or a scope by its id').optional().describe("Whose goals it draws: mine, everyone, or a scope by its id, with every scope under it; by default the cut the Goals place opens on for the reader"),
    year: z.number().int().min(2000).max(2100).optional().describe('The year whose goals it draws; by default this year'),
  })
  .strict();

/** A whiteboard (VAN-3056): marks and arrows where people put them. The engine never lays one out. */
export const BoardViewSchema = viewBase
  .extend({
    kind: z.literal('board'),
    marks: z.array(BoardMarkSchema).max(BOARD_MAX).default([]).describe('Notes, shapes, text, pictures, and embeds; a later one is drawn over an earlier one'),
    arrows: z.array(BoardArrowSchema).max(BOARD_MAX).default([]).describe('Arrows between marks or points'),
  })
  .strict();

export const LifecycleViewSchema = viewBase
  .extend({
    kind: z.literal('lifecycle'),
    direction: z.enum(['right', 'down']).optional(),
    binding: z.boolean().optional().describe('A kind built on this one that draws its own lifecycle keeps every state but an optional one, each with its class, every gate, and every proof move; it may rename a state and add what keeps them'),
    free: z.boolean().optional().describe('Any card goes anywhere (VAN-3154): every state reaches every other, for anyone who writes the space, with no note. A move drawn by name keeps its own rule, and where a check step leaves a state, that state shows only when the space has an agent or a person check'),
    states: z.array(LifecycleStateSchema).min(1).describe('Every state an item of the kind can be in; the first is where a new item starts'),
    moves: z.array(LifecycleMoveSchema).describe('Every move between states; the hub refuses any move not drawn here, unless the lifecycle is free'),
  })
  .strict();

export const ViewSchema = z.discriminatedUnion('kind', [
  RelationViewSchema,
  SequenceViewSchema,
  FlowViewSchema,
  WalkthroughViewSchema,
  PageViewSchema,
  TimelineViewSchema,
  DocViewSchema,
  DeckViewSchema,
  LifecycleViewSchema,
  RoadmapViewSchema,
  GoalsViewSchema,
  BoardViewSchema,
]);

/** The kinds the hub ships, which a kind may build on. */
export const BASE_KINDS = ['agentic-work', 'people-work', 'hybrid-work', 'work-item', 'roadmap-item', 'milestone', 'goal', 'proposal', 'risk', 'request', 'insight', 'unknown', 'follow-up', 'order', 'plan', 'task', 'delivery-expedited', 'delivery-gated'] as const;
export type BaseKind = (typeof BASE_KINDS)[number];

/** What an item's proof does to it (VAN-3170): moves it, or only shows beside it. */
export const PROOF_ACTS = ['moves', 'shows'] as const;
export type ProofAct = (typeof PROOF_ACTS)[number];

export const KindSchema = z
  .object({
    prefix: z.string().optional().describe('Leave it out. A kind has no prefix: its space holds one key code for all its work, and the kind is named by its address, space/document. A code an older file carries stays a name for the kind, and a team space with no code yet takes it as its own'),
    name: z.string().min(1).describe('The kind as people say it: Vantage work'),
    base: z
      .union([z.enum(BASE_KINDS), z.string().regex(KIND_REF, 'a shipped kind (agentic-work, people-work, hybrid-work, work-item, roadmap-item, milestone, goal, proposal, risk, request, insight, unknown, follow-up, order, plan, task, delivery-expedited, delivery-gated) or another kind\'s address, space/kind')])
      .optional()
      .describe("The kind to build on: a kind the hub ships (agentic-work, the workflow for agentic engineering; people-work, the tracker's workflow for work people do by hand; hybrid-work, for work agents and people share, each move naming who makes it; work-item, roadmap-item, milestone, goal, proposal, risk, request, insight, unknown, or a delivery path: delivery-expedited, delivery-gated), or another kind by its address (space/kind) in any workspace you can read, whose own chain of bases ends at a shipped kind. This kind takes its labels, roles, parts, and lifecycle; what it does differently in the lifecycle goes in changes"),
    owner: z.string().regex(/^[a-z][a-z0-9-]*$/).optional().describe('The system that keeps the content; absent when the hub does, and then an item has a Markdown body'),
    labels: z.array(KindLabelSchema).optional().describe('A few flat values the owner publishes; the hub shows, sorts, and filters them and never reads their meaning'),
    types: RequestTypesSchema.optional().describe('For a kind built on request (VAN-3155): the types of request its space takes, each with a nature, the labels its form asks, and who owns it. The whole list takes the place of the base\'s, and the type label takes its values from it'),
    roles: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.array(z.string().min(1))).optional().describe('Roles a move may name, each to the people (by email) and teams (team:<name>) who hold it'),
    parts: z.array(z.string()).optional().describe('The kinds whose items may be parts of one of these, each by its address, space/kind'),
    lifecycle: z.string().optional().describe('The id of the lifecycle view in this document that items of the kind follow. Only for a kind with no base: a kind with one names what it changes, in changes'),
    changes: KindChangesSchema.optional(),
    checks: KindChecksSchema.optional().describe('Named checks a stage\'s evidence may name as check: <name> (VAN-3063), each a call an http connector makes to the estate\'s own service, passed or failed on a value it reads; a kind adds them to its base\'s, and one it names again takes the base\'s place'),
    rules: KindRulesSchema.optional().describe('What the hub does by itself for the kind\'s items (VAN-3176): each rule starts on an event, a time, or a press, runs with no model, and makes its acts through the gate. A kind adds them to its base\'s, and one it names again by id takes the base\'s place'),
    goals: GoalsSchema.optional().describe('For a kind built on goal (VAN-3108, VAN-3161): its review categories, whether personal goals may roll up into its goals, and its checkpoints'),
    steps: StepLevelsSchema.optional().describe('Who does each step of this kind\'s work (VAN-3135): plan and check, each at a level. The stricter of this and the workspace\'s own setting holds'),
    sprout: KindSproutSchema.optional(),
    proof: z.enum(PROOF_ACTS).optional().describe("What code that lands does to this kind's items (VAN-3170). moves: a commit, a release, or a deployment moves them, as the lifecycle draws. shows: it is linked and shown beside them, and people move them; an item that stands behind or ahead of its proof is one insight on its space. Taken from the base unless named here, or its own lifecycle gives proof a move; a kind a tracker's mirror made says shows"),
    template: z.string().regex(/^[a-z0-9][a-z0-9._@-]*$/).max(120).optional().describe("The agent template Start runs this kind's items on when its person picks none (ORC-0077 point 10): a template from the estate's catalog, by name. The program's default for this kind of item"),
    safe_place: z.string().trim().min(1).max(600).optional().describe("Where a builder of this kind's work makes things happen to prove it (VAN-3131): the program's own safe place, in a line or two that name it and how to use it. Start hands it to the builder. Taken from the base unless named here"),
    closed: z.literal(true).optional().describe('The list is finished: it keeps its items and their history, and takes no new one. Accepting a request no longer offers it, and neither does New. Never taken from the base'),
    start_limit: z.number().int().min(0).max(50).optional().describe('Retired (VAN-3211): read and ignored. Only builders at once and spend in a month hold a start'),
    now_limit: z.number().int().min(0).max(50).optional().describe('Retired (VAN-3211): read and ignored. Now takes an epic on its owner\'s yes, with no cap'),
    stale_days: z.number().int().min(1).max(365).optional().describe('An open item with no event for this many days is stale; the hub works it out and never stores it. Taken from the base unless named here'),
    restate: z
      .record(z.string().regex(/^[a-z][a-z0-9-]*$/), z.string().regex(/^[a-z][a-z0-9-]*$/))
      .optional()
      .describe('Moving onto another lifecycle: each old state the new lifecycle no longer draws, to the state its items take. The save moves every item in one transaction, each by a restated event, with its history kept'),
    relabel: z
      .record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.string().regex(/^[a-z][a-z0-9_]*$/))
      .optional()
      .describe('Moving onto another base or dropping a label: each old label the kind no longer has, to the label its value moves to, or drop to take it off. The save changes every item that holds it in one transaction, each by a relabeled event, with its history kept'),
  })
  .strict();

export const TypeDefSchema = z
  .object({
    extends: z.string().optional().describe('Built-in type to inherit role and shape from'),
    icon: z.string().optional(),
    color: z.string().optional(),
    shape: z.enum(['box', 'rounded', 'cylinder', 'person', 'cloud', 'hexagon', 'pill', 'document', 'queue', 'ellipse', 'circle', 'diamond', 'parallelogram', 'triangle']).optional(),
    role: z.enum(['actor', 'edge', 'compute', 'data', 'platform', 'external', 'boundary']).optional(),
    frame: FrameSchema.optional(),
    description: z.string().optional(),
  })
  .strict();

export const ImportSchema = z
  .object({
    path: z.string(),
    as: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/).describe('Namespace prefix: nodes are referenced as Prefix.id'),
  })
  .strict();

export const DocumentSchema = z
  .object({
    vantage: z.number().int().positive().optional().describe('Language version this document is written for; current is 1'),
    title: z.string().optional(),
    author: z.string().optional(),
    updated: z.string().optional(),
    description: z.string().optional(),
    theme: z.enum(['light', 'dark', 'print', 'colorblind', 'auto']).optional().describe('Default palette: light, dark, print (white, strong strokes), colorblind (distinguishable without hue)'),
    profiles: z.array(z.string()).optional().describe('Type vocabularies over the built-in catalog: azure, aws, k8s (vendor icons), bpmn, uml'),
    icons: z
      .record(z.string(), z.string().min(1))
      .optional()
      .describe('Custom icons: an id (pack/name) to an SVG or picture file relative to the document, or a URL. Any node or type uses the id as its icon'),
    imports: z.array(ImportSchema).optional(),
    kind: KindSchema.optional().describe('This file defines a kind of tracked item: its labels, roles, and the lifecycle view it follows'),
    style: DeckStyleSchema.optional().describe('This file is a style decks are drawn in: colors, a font, a logo, and the frame every slide carries (VAN-3034)'),
    template: PageTemplateSchema.optional().describe('This file is a page template (VAN-3046): its one page is what a new page starts as, and its ## headings are the sections each page made from it must have'),
    archived: z.boolean().optional().describe("The document is kept and no longer in use: it leaves its space's main list, and still opens by its address"),
    replaced_by: z.string().regex(DOCUMENT_REF, 'a document is named space/document').optional().describe('The document that took this one\'s place, as space/document: this one is archived, and says where to go instead'),
    for: z.enum(['agents']).optional().describe("agents: the document is written for agents. It leaves its space's main list, and an agent finds and reads it as any other"),
    types: z.record(z.string(), TypeDefSchema).optional(),
    nodes: z.array(NodeSchema).default([]),
    relations: z.array(RelationSchema).optional(),
    views: z.array(ViewSchema).default([]),
    docs: DocsSchema.optional().describe('The docs contract: what the document is about, the pages it must have, its readers, and the checks every save enforces'),
    guide: GuideSchema.optional().describe('This file is a guide: its pages in the order a reader takes them, and the paths through them'),
    artifacts: z.array(ArtifactSchema).optional().describe('Files the document keeps and versions but never draws, such as an analyzer\'s specification, under artifacts/'),
    evidence: z.array(EvidenceSchema).optional().describe('What each box or page section rests on: the repository files and commit it was read from, or a support line (kind, from, quote or says)'),
    claims: z.array(ClaimSchema).max(500).optional().describe('What the document holds to be true, about any subject, each with what it rests on (VAN-3221)'),
  })
  .strict();

export type DocumentInput = z.input<typeof DocumentSchema>;
export type Document = z.output<typeof DocumentSchema>;
export type Relation = z.output<typeof RelationSchema>;
export type RelationInput = z.input<typeof RelationSchema>;
export type View = z.output<typeof ViewSchema>;
export type RelationView = z.output<typeof RelationViewSchema>;
export type SequenceView = z.output<typeof SequenceViewSchema>;
export type FlowView = z.output<typeof FlowViewSchema>;
export type LifecycleView = z.output<typeof LifecycleViewSchema>;
export type LifecycleState = z.output<typeof LifecycleStateSchema>;
export type LifecycleMove = z.output<typeof LifecycleMoveSchema>;
export type KindDefinition = z.output<typeof KindSchema>;
export type KindLabel = z.output<typeof KindLabelSchema>;
export type FlowStep = z.output<typeof FlowStepSchema>;
export type FlowEdge = z.output<typeof FlowEdgeSchema>;
export type WalkthroughView = z.output<typeof WalkthroughViewSchema>;
export type WalkthroughStep = z.output<typeof WalkthroughStepSchema>;
export type PageView = z.output<typeof PageViewSchema>;
export type TimelineView = z.output<typeof TimelineViewSchema>;
export type DocView = z.output<typeof DocViewSchema>;
export type DeckView = z.output<typeof DeckViewSchema>;
export type RoadmapView = z.output<typeof RoadmapViewSchema>;
export type GoalsView = z.output<typeof GoalsViewSchema>;
export type BoardView = z.output<typeof BoardViewSchema>;
export type TimelineItem = z.output<typeof TimelineItemSchema>;
export type SequenceStep = SequenceStepOutput;
export type Arrangement = z.output<typeof ArrangementSchema>;
export type Style = z.output<typeof StyleSchema>;
export type Provenance = z.output<typeof ProvenanceSchema>;
export type TypeDef = z.output<typeof TypeDefSchema>;
export type RelationKind = NonNullable<Relation['kind']>;
export type EdgeStyle = NonNullable<Relation['style']>;
export type Head = z.output<typeof HeadSchema>;
export type Direction = 'right' | 'down' | 'left' | 'up';
