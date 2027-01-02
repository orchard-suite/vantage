/**
 * A decision record and its registry, as every surface sees them (API,
 * MCP, pages). The input schemas are the one definition of what a writer
 * may send; the stored rows are repo.ts's business.
 */
import { z } from 'zod';
import { TopicName } from '../scopes/topics.ts';
import { isRegistryPrefix, SupportSchema, SUPPORTS_MAX, type SupportLine } from '@vantage/model';
import { MARKS, type Marks } from '../tracking/footing.ts';
import { AskSchema, SAID_MAX, type RecordAsk } from './ask.ts';
import type { FirstWords } from '../tracking/questions.ts';

/** The longest title a record keeps. */
export const RECORD_TITLE_MAX = 200;

/** A declined record is a proposal its decision makers turned down (VAN-3069): it keeps its body and number and sets no line. */
export const STATUSES = ['proposed', 'accepted', 'declined', 'deprecated', 'superseded'] as const;
export type DecisionStatus = (typeof STATUSES)[number];
export const StatusSchema = z.enum(STATUSES);

export const STATUS_LABEL: Record<DecisionStatus, string> = { proposed: 'Proposed', accepted: 'Accepted', declined: 'Declined', deprecated: 'Deprecated', superseded: 'Superseded' };

export const CategorySchema = z.object({ digit: z.number().int().min(0).max(9), name: z.string().trim().min(1).max(60) }).strict();
export type Category = z.infer<typeof CategorySchema>;

export const CategoriesSchema = z
  .array(CategorySchema)
  .min(1)
  .max(10)
  .refine((cs) => new Set(cs.map((c) => c.digit)).size === cs.length, 'each digit names one category');

/** The scheme a registry gets when its maker names none. */
export const DEFAULT_CATEGORIES: readonly Category[] = [
  { digit: 0, name: 'Governance' },
  { digit: 1, name: 'Infrastructure' },
  { digit: 2, name: 'Security' },
  { digit: 3, name: 'Data' },
  { digit: 4, name: 'Compute' },
  { digit: 5, name: 'Development' },
  { digit: 6, name: 'Operations' },
];

export const PrefixSchema = z
  .string()
  .trim()
  .refine(isRegistryPrefix, 'a prefix is 2 to 12 upper-case letters and digits, starting with a letter, and is not ADR');

export const RegistryInputSchema = z
  .object({
    prefix: PrefixSchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000).optional(),
    categories: CategoriesSchema.optional(),
  })
  .strict();
export type RegistryInput = z.infer<typeof RegistryInputSchema>;

export const RegistryPatchSchema = z
  .object({ name: z.string().trim().min(1).max(120).optional(), description: z.string().max(2000).optional(), categories: CategoriesSchema.optional() })
  .strict();
export type RegistryPatch = z.infer<typeof RegistryPatchSchema>;

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date as YYYY-MM-DD');
const Markdown = z.string().max(100_000);

export const AlternativeSchema = z
  .object({ option: z.string().trim().min(1).max(300).describe('The option, in a few words'), rejected: Markdown.describe('Why it was not chosen, as Markdown') })
  .strict();
export type Alternative = z.infer<typeof AlternativeSchema>;

/** The longest a position's line may be: the rule people follow, in one sentence. */
export const LINE_MAX = 200;

const Word = z.string().trim().min(1).max(40);

/** The longest a facet may be, on a scope and in a line's reach: room for a role prefix and a 40 character key, as a catalog names its teams. */
export const FACET_MAX = 100;
const Facet = z.string().trim().min(1).max(FACET_MAX);
const Ref = z.string().trim().min(1).max(300);

/** Where a line reaches: its own scope, the scopes below unless `below` is false, every scope that carries one of its facets, and, inside a repository, the paths it names. */
export const ReachSchema = z
  .object({
    below: z.boolean().default(true).describe('Whether the scopes below its own are bound too'),
    facets: z.array(Facet).max(20).default([]).describe('Scopes elsewhere in the tree that carry one of these facets are bound too'),
    paths: z.array(Ref).max(50).default([]).describe('Inside a repository, the paths the line binds; none is the whole repository'),
  })
  .strict();

/**
 * The line a record sets for its scope's standard (VAN-3018). The binding
 * word and who it binds come from the estate's lists, checked when the
 * record is written and again by the machine gate.
 */
export const PositionSchema = z
  .object({
    line: z.string().trim().min(1).max(LINE_MAX).describe('The rule people follow, at most 200 characters'),
    binding: Word.describe("The binding word from the estate's list: must, should, or may by default"),
    binds: z.array(Word).min(1).max(10).describe("Who it binds, from the estate's list: people, agents, systems by default"),
    locked: z.boolean().default(false).describe('Locked against departures: no exception, or only from the scope the estate names'),
    reach: ReachSchema.default({ below: true, facets: [], paths: [] }),
    topic: TopicName.optional().describe('The topic it sets a rule on; where the tree hands the topic to its space, the line reaches from the scope that handed it (VAN-3075)'),
    enforced_by: z.array(Ref).max(20).default([]).describe('The mechanisms that enforce it, as things in the catalog'),
    checked_by: z.array(Ref).max(20).default([]).describe("The judge's rules that check it, as pack.rule"),
  })
  .strict();
export type Position = z.output<typeof PositionSchema>;
export type PositionInput = z.input<typeof PositionSchema>;

/** How a record stands against a line it inherits (VAN-3019): it builds to it, refines it with a stricter line, or departs from it. */
export const STANCES = ['builds', 'refines', 'departs'] as const;
export type Stance = (typeof STANCES)[number];

/** One entry of a record's map of inherited lines, as a writer sends it. */
export const InheritSchema = z
  .object({
    line: Ref.describe('The record that sets the inherited line: PAY-3001'),
    stance: z.enum(STANCES).describe('builds, refines (a stricter line of its own), or departs (needs an exception)'),
    edition: z
      .string()
      .trim()
      .regex(/^[^@\s]+@\d+$/, 'an edition is <scope>@<n>, as standard/<scope> names it')
      .describe("The edition of the record's own scope it read: payments@4"),
  })
  .strict();
export type InheritInput = z.infer<typeof InheritSchema>;

/** An inherited line as a record keeps it: the line's record by id, so a move keeps it. */
export interface Inherit {
  readonly line: string;
  readonly stance: Stance;
  readonly scope: string;
  readonly version: number;
}

/** A name a record retires, and what replaces it (VAN-3072): the stale-reference detector finds it in older records that still use it. */
export const RetireSchema = z
  .object({
    name: z.string().trim().min(2).max(120).describe('The name as older records write it: `people: true`'),
    use: z.string().trim().min(1).max(200).describe('What replaces it, as a record should now write it'),
  })
  .strict();
export type Retire = z.infer<typeof RetireSchema>;

/** A box or a view a record governs: `document` is `workspace/document`, or a document slug in the registry's own workspace. */
export const GovernsSchema = z
  .object({
    document: z.string().trim().min(1).max(200),
    box: z.string().trim().min(1).max(200).optional(),
    view: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .refine((g) => (g.box === undefined) !== (g.view === undefined), 'name a box or a view, one per link');
export type GovernsInput = z.infer<typeof GovernsSchema>;

const fields = {
  title: z.string().trim().min(1).max(RECORD_TITLE_MAX),
  decidedOn: Day.optional(),
  deciders: z.array(z.string().trim().min(1).max(120)).max(30),
  authors: z.array(z.string().trim().min(1).max(120)).max(30),
  owner: z.string().trim().min(1).max(120),
  context: Markdown,
  decision: Markdown,
  /** What the writing agent worked out (VAN-0015): advice, never binding. */
  design: Markdown,
  /** The words of its person the Decision rests on, as its writer heard them (VAN-0015). */
  said: z.array(z.string().trim().min(1).max(SAID_MAX)).max(50),
  /** The batch it was drafted in with like records, such as one per program from one template: the Inbox shows a batch as one card. */
  batch: z.string().trim().min(1).max(120),
  /** What it asks the person it waits on (VAN-0024): required while it is proposed. */
  ask: AskSchema,
  consequences: Markdown,
  alternatives: z.array(AlternativeSchema).max(30),
  related: z.array(z.string().trim().min(1)).max(50),
  position: PositionSchema.nullable(),
  governs: z.array(GovernsSchema).max(200),
  /** Write only, always refused: a record never amends another (VAN-3087); the field is read to say so. */
  amends: z.array(z.string().trim().min(1)).max(50),
  inherits: z.array(InheritSchema).max(100),
  retires: z.array(RetireSchema).max(20),
  /** What the decision rests on (VAN-3221): a line for each reason, with its source. */
  restsOn: z.array(SupportSchema).max(SUPPORTS_MAX),
  /** Write only, never kept: the writer read the records on the record's seams of the spine and changes none it does not name (VAN-3072). */
  changes: z.literal('none').optional(),
  /** Write only, never kept: the words of the old record's Decision a successor abandons, its 180 (VAN-3087). */
  reverses: z.string().trim().min(1).max(2000).optional(),
  /** Write only, never kept: the records whose Decision, in force, the write carries into this one; their words back it (VAN-0015). */
  carries: z.array(z.string().trim().min(1).max(40)).max(50).optional(),
  /** Write only, never kept: for each record it leans on whose Design nobody has run, that it builds on that record's Decision alone (VAN-0015). */
  builds: z.record(z.string().trim().min(1).max(40), z.literal('decision')).optional(),
};

export const DecisionCreateSchema = z
  .object({
    ...fields,
    category: z.number().int().min(0).max(9),
    status: z.enum(['proposed', 'accepted']).default('accepted'),
    /** The people who decide it: a proposal waits on them, and on its owner when it names none. */
    deciders: fields.deciders.default([]),
    /** Who drafted it; the writer when absent. */
    authors: fields.authors.optional(),
    /** The one person whose authority it needs; its scope's steward when absent. */
    owner: fields.owner.optional(),
    decidedOn: Day,
    /** Last updated; today in the estate's time zone (TIME_ZONE) when absent. */
    updatedOn: Day.optional(),
    design: fields.design.default(''),
    said: fields.said.default([]),
    /** Write only, never kept: on a record accepted as it is written, the writer's mark on each open item it would make stale (VAN-0025). */
    touches: z.record(z.string().trim().min(1).max(40), z.enum(MARKS)).optional(),
    batch: fields.batch.optional(),
    ask: fields.ask.optional(),
    alternatives: fields.alternatives.default([]),
    related: fields.related.default([]),
    position: fields.position.optional(),
    governs: fields.governs.default([]),
    amends: fields.amends.optional(),
    inherits: fields.inherits.default([]),
    retires: fields.retires.default([]),
    restsOn: fields.restsOn.default([]),
  })
  .strict();
export type DecisionCreate = z.input<typeof DecisionCreateSchema>;

export const DecisionPatchSchema = z
  .object({
    title: fields.title.optional(),
    /** superseded only with supersededBy, or on a record already marked so. */
    status: StatusSchema.optional(),
    decidedOn: Day.optional(),
    deciders: fields.deciders.optional(),
    authors: fields.authors.optional(),
    /** null takes the owner off: the record then waits as VAN-3069 says. */
    owner: fields.owner.nullable().optional(),
    context: Markdown.optional(),
    decision: Markdown.optional(),
    design: Markdown.optional(),
    said: fields.said.optional(),
    /** null takes the record out of its batch. */
    batch: fields.batch.nullable().optional(),
    /** null takes the ask off, which only an accepted record may do. */
    ask: fields.ask.nullable().optional(),
    consequences: Markdown.optional(),
    alternatives: fields.alternatives.optional(),
    related: fields.related.optional(),
    position: fields.position.optional(),
    governs: fields.governs.optional(),
    amends: fields.amends.optional(),
    inherits: fields.inherits.optional(),
    retires: fields.retires.optional(),
    restsOn: fields.restsOn.optional(),
    changes: fields.changes,
    reverses: fields.reverses,
    carries: fields.carries,
    builds: fields.builds,
    /** Write only, never kept: the writer's mark on each approved item the write would make stale, by key (VAN-3111). */
    touches: z.record(z.string().trim().min(1).max(40), z.enum(MARKS)).optional(),
    /** The record in the same registry that replaced this one, for a record superseded with none named. */
    supersededBy: z.string().trim().min(1).max(40).optional(),
    /** The record this one replaced, when that record is superseded with no successor named. */
    supersedes: z.string().trim().min(1).max(40).optional(),
    updatedOn: Day.optional(),
    /** A fix to dates or wording: Last updated stays as it was. */
    minor: z.boolean().optional(),
    message: z.string().max(500).optional(),
  })
  .strict();
export type DecisionPatch = z.input<typeof DecisionPatchSchema>;

export interface Registry {
  readonly id: string;
  readonly prefix: string;
  readonly name: string;
  readonly description: string;
  readonly categories: readonly Category[];
  readonly workspace: string;
  readonly workspaceId: string;
  readonly createdAt: string;
}

export interface Governs {
  readonly workspace: string;
  readonly document: string;
  readonly documentName: string;
  readonly box?: string;
  readonly view?: string;
}

/** One open challenge to a record (VAN-0015), as the record shows it. */
export interface RecordChallenge {
  /** Its conflict number: `conflicts/<number>` reads it whole. */
  readonly number: number;
  /** The passage of the Decision it challenges. */
  readonly passage: string;
  /** How many passages of the record its better way changes, when more than that one. */
  readonly changes?: number;
  /** The words that would replace the passage; null when a record would replace this one. */
  readonly better: string | null;
  /** The proposed record that would replace this one. */
  readonly by: DecisionStub | null;
  /** Why this way is better, as its filer said. */
  readonly reason: string;
  /** Whether its rulers declined the change and a better one is owed. */
  readonly declined: boolean;
  readonly filed: string;
}


/** A record linked from another: its citation and enough to show it. */
export interface DecisionStub {
  readonly id: string;
  readonly ref: string;
  readonly title: string;
  readonly status: DecisionStatus;
}

export interface Decision {
  readonly id: string;
  /** SHOP-2001 */
  readonly ref: string;
  /** adr:<ULID> */
  readonly machineRef: string;
  /** Citations the record held before it moved, oldest first; each still resolves to it. */
  readonly aliases: readonly string[];
  readonly registry: string;
  readonly workspace: string;
  readonly number: number;
  readonly category: number;
  readonly categoryName: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly decidedOn: string | null;
  readonly updatedOn: string;
  readonly deciders: readonly string[];
  /** Who drafted it (VAN-3073). */
  readonly authors: readonly string[];
  /** The one person whose authority it needs and whose approval accepts it; null when it names none. */
  readonly owner: string | null;
  /** A move to another scope that waits on its new owner while the accepted record stands where it is. */
  readonly promotion: Promotion | null;
  /** A change its writer may not make alone, waiting on the record's rulers while the record stands as accepted (VAN-3087). */
  readonly revision: PendingRevision | null;
  readonly context: string;
  /** What its person decided: the one part that binds (VAN-0015). */
  readonly decision: string;
  /** What the writing agent worked out: advice any agent betters, with a reason. */
  readonly design: string;
  /** The words of its person the Decision rests on, as its writer heard them; empty to every reader but its deciders (VAN-0030). */
  readonly said: readonly string[];
  /** What its person decided, as the hub wrote it from `said` for every reader: only the decision, cleaned up, in their voice (VAN-0030). */
  readonly words: readonly string[];
  /** The batch it was drafted in with like records; null for a record drafted alone. */
  readonly batch: string | null;
  /** What it asks the person it waits on (VAN-0024); null on a record that asks nothing. */
  readonly ask: RecordAsk | null;
  /** What its agent first asked, where the hub said it again in plainer words. */
  readonly askFirst?: readonly FirstWords[];
  /** Why nobody has run its Design yet, in words; null once work that follows it is done, or when it has no Design. */
  readonly unproven: string | null;
  /** The open challenges to its Decision, oldest first: each a better way an agent found, waiting on its rulers. */
  readonly challenges: readonly RecordChallenge[];
  readonly consequences: string;
  readonly alternatives: readonly Alternative[];
  readonly related: readonly DecisionStub[];
  readonly position: Position | null;
  readonly supersedes: DecisionStub | null;
  readonly supersededBy: DecisionStub | null;
  /** Its map of inherited lines (VAN-3019). */
  readonly inherits: readonly { readonly line: DecisionStub; readonly stance: Stance; readonly edition: string }[];
  /** The names it retires, each with what replaces it (VAN-3072). */
  readonly retires: readonly Retire[];
  /** What it rests on, as its writer wrote each line (VAN-3221); the graph says which still holds. */
  readonly restsOn: readonly SupportLine[];
  /** The other ends of typed relations, kept by the records that name this one. */
  readonly refinedBy: readonly DecisionStub[];
  readonly departedBy: readonly DecisionStub[];
  readonly governs: readonly Governs[];
  /** Who made it accepted and when (VAN-3022); null while it is proposed or declined, or when the hub never saw it accepted. */
  readonly accepted: Acceptance | null;
  /** Who it waits on while it is proposed or its promotion waits (VAN-2016); null otherwise. */
  readonly waitsOn: WaitsOn | null;
  /** Whom its position would bind, in words, while it is proposed (VAN-3092). */
  readonly reach?: string;
}

/** Who a waiting record waits on: its rulers by address, how many must accept, and the approvals its revision has. */
export interface WaitsOn {
  readonly rulers: readonly string[];
  readonly needs: number;
  readonly approvals: readonly { readonly by: string; readonly for: string | null; readonly agent: string | null; readonly at: string }[];
  /** Whether it waited past its policy's escalation, so the layer above rules too. */
  readonly escalated: boolean;
  /** The layer whose policy names its rulers; null for the default chain (VAN-3073). */
  readonly policy: string | null;
  /** The ruling someone suggested for its rulers, while it still stands (VAN-3158). */
  readonly suggested?: RulingSuggestion;
}

/** A suggested ruling that stands on a waiting record (VAN-3158): what it picks, the note with why, who suggested it, and when (ISO). */
export interface RulingSuggestion {
  readonly ruling: 'accept' | 'decline';
  readonly note: string;
  readonly by: string;
  readonly at: string;
}

/** A pending promotion as a reader sees it: where it goes, who must approve it, who asked, and when. */
export interface Promotion {
  /** The registry it moves to. */
  readonly to: string;
  readonly owner: string;
  /** The person who asked, as the hub shows them; null when they are gone. */
  readonly by: string | null;
  /** ISO time. */
  readonly at: string;
}

/** A pending revision as a reader sees it: who proposed it and why, what it changes, and the diff against the record as it reads now. */
export interface PendingRevision {
  /** The person who proposed it, as the hub shows them; null when they are gone. */
  readonly by: string | null;
  /** The agent that wrote it for them; null when the person did. */
  readonly via: string | null;
  /** ISO time. */
  readonly at: string;
  readonly why: string;
  /** The fields it changes, in the text form's words. */
  readonly fields: readonly string[];
  /** The record's content, line by line: `- ` the record as it reads now, `+ ` with the revision, `  ` both. On a clash, `- ` is the record as it read when the revision was proposed. */
  readonly diff: readonly string[];
  /** The record changed since it was proposed, and the hub carried the revision onto the record as it reads now. */
  readonly moved: boolean;
  /** The record and the revision changed the same lines, so it is back with its proposer: what changed in the record since, in the diff's form. null when it carries. */
  readonly clash: readonly string[] | null;
  /** The reader proposed it. */
  readonly mine: boolean;
  /** Its proposer's mark on each open item that rests on the record; absent when they marked none. */
  readonly touches?: Marks;
}

/** The write or ruling that made a record accepted: the person, the agent that wrote it for them, and when. */
export interface Acceptance {
  /** The person's name as the hub shows it; null when they are gone from the hub. */
  readonly by: string | null;
  /** The person's id in the hub, what a page draws their face by; null when they are gone from the hub. */
  readonly userId: string | null;
  /** The agent that wrote it for them; null when the person did. */
  readonly via: string | null;
  /** ISO time. */
  readonly at: string;
}

export interface DecisionRevision {
  readonly id: string;
  readonly message: string;
  readonly author: string | null;
  readonly surface: string;
  readonly createdAt: string;
  readonly snapshot: Record<string, unknown>;
}
