/**
 * The push shape: what every connector produces and what the push endpoint
 * accepts. One batch is one observation of one source at one moment.
 */
import { z } from 'zod';
import { AnswerSchema, ANSWERS_MAX, IntakeSchema, INTAKE_MAX } from './hub-requests.ts';
import { OPEN_ITEM_KINDS, ITEM_SEVERITIES, REPOSITORY } from '@vantage/model';
import { FilledTicketSchema, TicketSchema, type FilledTicket, type Ticket } from './trackers/ticket.ts';
import { TrackerSetupSchema } from './trackers/setup.ts';
import { PAGES_MAX, WikiSchema, type Wiki, type WikiPage } from './wiki/page.ts';
import { TimeSchema } from './time-schema.ts';
import { EndedSchema } from './tickets.ts';

/** Any JSON value. Facts arrive nested from sources; a mapping flattens them for display. */
export type FactValue = string | number | boolean | null | FactValue[] | { [key: string]: FactValue };

export const FactValueSchema: z.ZodType<FactValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(FactValueSchema), z.record(z.string(), FactValueSchema)]),
);

export const RELATION_KINDS = ['sync', 'async', 'data', 'deploy', 'auth', 'observe', 'manage'] as const;

/** Something open against an entity right now: an issue, a firing alert, a pull request, an incident. */
export const OpenItemSchema = z
  .object({
    id: z.string().min(1).describe('Stable within the source, for example the issue key or the alert fingerprint'),
    kind: z.enum(OPEN_ITEM_KINDS),
    title: z.string().min(1),
    url: z.string().optional().describe('Where the source shows the item'),
    severity: z.enum(ITEM_SEVERITIES).optional().describe('critical, high, medium, low, or info; the badge takes the worst'),
    status: z.string().optional().describe("The source's own word for where it stands"),
    updated: z.string().datetime({ offset: true }).optional().describe('When the source last changed it'),
  })
  .strict();

/**
 * Where an item that is not reported on its entity points: an observed key
 * (`slug:id`, of any connector in the workspace), or every observed entity
 * whose fact carries a value (a repository, a service name).
 */
export const ItemTargetSchema = z.union([
  z.object({ key: z.string().min(1).describe('An observed entity key, slug:id') }).strict(),
  z.object({ fact: z.string().min(1).describe('A fact name on observed entities'), value: z.string().min(1).describe('The value that fact must carry') }).strict(),
]);

export const BatchItemSchema = OpenItemSchema.extend({ target: ItemTargetSchema, ended: EndedSchema.optional().describe('For a ticket its tracker dropped: how it ended there') }).strict();

/** How a person reads one fact: the source's own title for it and its value as the source formats it. */
export const DisplayFactSchema = z
  .object({
    fact: z.string().min(1).describe('The fact this shows, a key of facts'),
    label: z.string().min(1).describe('What the fact is called, such as "Cost last month"'),
    value: z.string().describe('Its value as a person reads it, such as "$1,152"'),
  })
  .strict();

export const BatchEntitySchema = z
  .object({
    id: z.string().min(1).describe('Stable within the source'),
    type: z.string().min(1).describe('Profile type, or a source type the mapping resolves'),
    name: z.string().min(1),
    parent: z.string().min(1).optional().describe('Id of the containing entity in the same source'),
    facts: z.record(z.string(), FactValueSchema).optional(),
    url: z.string().optional().describe('Where the source shows this entity'),
    tags: z.array(z.string()).optional(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    items: z.array(OpenItemSchema).optional().describe('What is open against this entity now; an entity sent without it has nothing open'),
    display: z.array(DisplayFactSchema).optional().describe('The facts a box shows, in order, each with its label and value as text; without it a box shows every fact by its key. Facts stay the raw values that filters and colors read'),
    formerly: z.array(z.string().min(1)).optional().describe('Every other id the source reads as this entity, such as the id it had before its kind was renamed or merged into another; whatever was kept under one moves to this id'),
  })
  .strict();

export const BatchRelationSchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    label: z.string().optional(),
    kind: z.enum(RELATION_KINDS).optional(),
    tags: z.array(z.string()).optional(),
    description: z.string().optional().describe('What a reader sees on click: the evidence behind the arrow'),
  })
  .strict();

/** The most tickets one push carries, whatever their bytes. */
export const TICKETS_MAX = 5_000;

/** The most deployments one push carries; a run that read more sends them in slices (`splitBatch`). */
export const DEPLOYMENTS_MAX = 2_000;

/** The most characters of one file's change a batch carries; the rest is cut with a marker. */
export const PATCH_MAX = 4_000;

/** The most warnings one batch carries, and the longest each may be. */
export const WARNINGS_MAX = 50;
export const WARNING_MAX = 500;

/** A run's warnings as a batch carries them: each cut to fit, and past the most, one line that counts the rest. A warning never refuses its push. */
export function batchWarnings(all: readonly string[]): string[] {
  const fit = [...new Set(all)].map((w) => (w.length > WARNING_MAX ? `${w.slice(0, WARNING_MAX - 1)}…` : w)).filter((w) => w.trim().length);
  return fit.length <= WARNINGS_MAX ? fit : [...fit.slice(0, WARNINGS_MAX - 1), `and ${fit.length - WARNINGS_MAX + 1} more warnings`];
}

/** An item's key as a commit names it, in any form, such as SW-12 (VAN-3059). */
export const WORK_KEY = /^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/;
/** One Done when line of an item, as a commit's Meets line names it: the key and the line's place, from 1 (VAN-3128). */
export const MEETS_LINE = /^[A-Z][A-Z0-9]{1,11}-\d{1,9}#[1-9]\d{0,2}$/;

/** The release that first carried a commit (VAN-3057): its tag, and when its commit landed on the branch. */
export const ReleaseSchema = z.object({ tag: z.string().min(1).max(200), at: z.string().datetime({ offset: true }) }).strict();

/** A branch that carries a commit (VAN-3059): its name, and when the commit was first seen on it. */
export const BranchCarrySchema = z.object({ name: z.string().min(1).max(200), at: z.string().datetime({ offset: true }) }).strict();

/** The first deployment to an environment that carries a commit (VAN-3059): the environment, when it finished, and the commit it ran. */
export const DeployCarrySchema = z.object({ environment: z.string().min(1).max(100), at: z.string().datetime({ offset: true }), revision: z.string().regex(/^[0-9a-f]{7,64}$/) }).strict();

/** The first version a pipeline's tests all passed on that carries a commit (VAN-3171): the pipeline, when its last run finished, and the commit it tested. */
export const TestCarrySchema = z.object({ pipeline: z.string().min(1).max(200), at: z.string().datetime({ offset: true }), revision: z.string().regex(/^[0-9a-f]{7,64}$/) }).strict();

/**
 * A feature switch a switch store keeps (VAN-3171): its name, the label it
 * is set under and the tier the binding maps that label to, whether it is
 * on, and the items its work tag names. A switch that names no item is
 * never sent.
 */
export const SwitchSchema = z
  .object({
    id: z.string().min(1).max(500).describe('Stable within the source: the store, the switch, and its label'),
    name: z.string().min(1).max(200),
    label: z.string().max(100).describe('The label it is set under, as the store names it; empty for none'),
    tier: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional().describe("The tier the source's binding maps the label to; absent when it maps none"),
    on: z.boolean(),
    items: z.array(z.string().regex(WORK_KEY)).min(1).max(50).describe('The item keys its work tag names'),
    at: z.string().datetime({ offset: true }).describe('When the store last changed it'),
    url: z.string().url().optional(),
  })
  .strict();

/** One deployment a catalog recorded (VAN-3059): the commit an environment ran, from which repository, and when it finished. */
/**
 * A named check the hub asks a run to call (VAN-3063): for an item, by its
 * key, the path under the connector's own URL, what to send, the value to
 * read from the answer, and the values that pass it.
 */
export const CheckCallSchema = z
  .object({
    item: z.string().min(1).max(64),
    check: z.string().min(1).max(40),
    path: z.string().max(500).optional().describe('Added to the connector\'s URL; absent, the URL itself'),
    method: z.enum(['GET', 'POST']),
    body: z.record(z.string(), z.string()).optional(),
    read: z.string().min(1).max(200).describe('JSONPath to the value read'),
    pass: z.array(z.union([z.string(), z.number(), z.boolean()])).min(1).max(20),
    timeout: z.number().int().min(1).max(60).describe('Seconds the call may take'),
  })
  .strict();
export type CheckCall = z.output<typeof CheckCallSchema>;

/** A check's answer as a run reports it: passed or failed, the value it read, and why the call gave none. */
export const CheckAnswerSchema = z
  .object({
    item: z.string().min(1).max(64),
    check: z.string().min(1).max(40),
    pass: z.boolean(),
    read: z.string().max(200).optional(),
    error: z.string().max(500).optional(),
    missing: z.literal(true).optional().describe('The call worked and what it asked for is not there: the service answered 404, or its answer holds nothing at the path. A failed call that says nothing of the kind leaves it out'),
  })
  .strict();
export type CheckAnswer = z.output<typeof CheckAnswerSchema>;

export const DeploymentSchema = z
  .object({
    id: z.string().min(1).max(300).describe("Stable within the source: the catalog entity's id"),
    repository: z.string().regex(REPOSITORY, 'host/owner/name'),
    environment: z.string().min(1).max(100).describe('The environment it ran in, as the source names it, lower case'),
    tier: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/).optional().describe("The tier the source's binding maps that environment to (VAN-3171); absent when it maps none"),
    sha: z.string().regex(/^[0-9a-f]{40,64}$/).describe('The commit it ran'),
    at: z.string().datetime({ offset: true }).describe('When it finished'),
    status: z.enum(['succeeded', 'failed']).default('succeeded').describe('How it ended; only a succeeded deployment is evidence that carries a commit'),
    url: z.string().url().optional(),
    approvals: z
      .array(z.object({ by: z.string().min(3).max(320).describe('Who approved it, by address'), at: z.string().datetime({ offset: true }).describe('When') }).strict())
      .max(20)
      .optional()
      .describe('The approvals given in the pipeline run that made it (VAN-3171 point 5): a gate whose role the approver holds is met by it'),
  })
  .strict();

/** What the hub serves a code reader so it can find a commit's delivery evidence: branch globs, tiers, and their deployments, each environment served as the tier its binding maps it to (VAN-3171). */
export const DeliverySchema = z
  .object({
    branches: z.array(z.string().min(1).max(200)).max(50).default([]).describe('Globs of the branches a kind names as evidence'),
    environments: z.array(z.string().min(1).max(100)).max(50).default([]).describe('The tiers a kind names as evidence (VAN-3171), lower case'),
    kinds: z.array(z.string().regex(/^[A-Z][A-Z0-9]{1,11}$/)).max(500).optional().describe('The key codes the hub has: a key of any other code, such as a record citation or SHA-256, names no item, and the run spends no forge call on it'),
    deployments: z
      .array(z.object({ repository: z.string().regex(REPOSITORY), environment: z.string().min(1).max(100), sha: z.string().regex(/^[0-9a-f]{40,64}$/), at: z.string().datetime({ offset: true }) }).strict())
      .max(5000)
      .default([])
      .describe('Succeeded deployments to those tiers of the repositories the connector reads, each `environment` the tier'),
    tests: z.array(z.string().min(1).max(200)).max(50).default([]).describe('Globs of the pipelines whose passed tests a kind names as evidence (VAN-3171): the forge that ran them answers which carry a commit'),
  })
  .strict();

const carried = {
  branches: z.array(BranchCarrySchema).max(20).optional().describe('The branches that carry it, for a commit that names an item: the run\'s own branch, and any the hub names as evidence'),
  deployed: z.array(DeployCarrySchema).max(20).optional().describe('Per tier the hub names, the first deployment that carries it'),
  tested: z.array(TestCarrySchema).max(20).optional().describe('Per pipeline glob the hub names, the first version that carries it whose test runs in that pipeline all passed (VAN-3171)'),
};

/** What one commit changed: the files, each with the start of its diff, and the items it names. */
export const CommitSchema = z
  .object({
    sha: z.string().regex(/^[0-9a-f]{7,64}$/),
    at: z.string().datetime({ offset: true }).optional().describe('When it landed on the branch'),
    title: z.string().max(500).optional().describe('The first line of its message'),
    author: z.object({ name: z.string().max(200).optional(), email: z.string().max(320).optional() }).strict().optional().describe('Who wrote it, as git records it (VAN-3098): the hub counts the commit for the person whose git identity or work email this is'),
    work: z.array(z.string().regex(WORK_KEY)).max(50).optional().describe('The item keys it names in any form (VAN-3059): its message, its pull or merge request, and that request\'s branch; the hub links the commit to the item of each known kind as proof'),
    closes: z.array(z.string().regex(WORK_KEY)).max(50).optional().describe('The keys among work it says are done: a closing word, or #done'),
    meets: z.array(z.string().regex(MEETS_LINE)).max(50).optional().describe('The Done when lines it says it meets, each as KEY#n with n the line\'s place from 1: a Meets line (VAN-3128)'),
    features: z.array(z.string().min(1).max(200)).max(50).optional().describe('The features it says it changes: a Feature line, each an id in the repository\'s own list, a whole key, or none (VAN-3201)'),
    handoff: z.string().min(1).max(400).optional().describe('What it leaves for the next builder of the items it names: its Handoff line (VAN-3211)'),
    release: ReleaseSchema.optional().describe('The first release that carries it, read for a commit that names an item'),
    ...carried,
    files: z.array(z.object({ path: z.string().min(1), patch: z.string().max(PATCH_MAX + 100).optional() }).strict()).max(300),
  })
  .strict();

/** Whether a named commit's pipeline passed release-damnit verify (VAN-3070): verified with the pipeline, when it finished, and the check; running while none has finished; refused with why. */
export const VerifySchema = z
  .object({
    state: z.enum(['verified', 'running', 'refused']),
    pipeline: z.string().min(1).max(100).optional().describe('The forge\'s id of the pipeline: a GitHub workflow run or a GitLab pipeline'),
    at: z.string().datetime({ offset: true }).optional().describe('When the verified pipeline finished'),
    check: z.string().max(300).optional().describe('The check the landing proof says passed'),
    landed: z
      .array(z.string().regex(/^[0-9a-f]{40,64}$/))
      .max(250)
      .optional()
      .describe('The commits the verified landing brought to its branch: the commit, and every commit its history holds that its first parent\'s does not. Each is verified with it'),
    refused: z.string().max(300).optional(),
  })
  .strict();

/** One commit a person named as proof, as the run checked it: `full` and `at` when it is on the branch, `refused` when it is not or the forge has no such commit. */
export const CheckedSchema = z
  .object({
    sha: z.string().regex(/^[0-9a-f]{7,64}$/).describe('The hash as the person named it'),
    full: z.string().regex(/^[0-9a-f]{40,64}$/).optional(),
    at: z.string().datetime({ offset: true }).optional().describe('When it landed, as the forge reports it'),
    refused: z.string().max(300).optional(),
    release: ReleaseSchema.optional().describe('The first release that carries it'),
    verify: VerifySchema.optional().describe('For a commit named as a pipeline (VAN-3070): whether its pipeline passed release-damnit verify'),
    ...carried,
  })
  .strict();

const ShipPipelineSchema = z
  .object({
    id: z.string().min(1).max(100),
    state: z.enum(['running', 'passed', 'failed', 'cancelled']),
    held: z.boolean().optional().describe('It waits for a person to press on'),
    at: z.string().datetime({ offset: true }).optional().describe('When it finished'),
    name: z.string().max(100).optional(),
    url: z.string().max(1000).optional().describe('Its page at the forge'),
    failed: z.array(z.string().max(100)).max(10).optional().describe('The jobs that failed'),
  })
  .strict();

/** Where a commit an item waits on stands: as it landed, the first release that carries it, and its pipeline; `newest` is the newest pipeline that carries it, when that is another one. */
export const ShipSchema = z
  .object({
    sha: z.string().regex(/^[0-9a-f]{7,64}$/).describe('The hash as the wait names it'),
    landed: z.object({ sha: z.string().regex(/^[0-9a-f]{40,64}$/), at: z.string().datetime({ offset: true }) }).strict().optional().describe('The commit it landed on the branch as'),
    releases: z.boolean().optional().describe('The repository cuts releases'),
    release: ReleaseSchema.optional(),
    pipeline: ShipPipelineSchema.optional(),
    newest: ShipPipelineSchema.optional(),
    hidden: z.string().max(300).optional().describe('Why the forge would not show its pipelines'),
    refused: z.string().max(300).optional().describe('Why nothing will ever come of it'),
  })
  .strict();

/** A repository's recent history on one branch, oldest first, for the hub to read which docs a change may have made stale. */
export const ChangesSchema = z
  .object({
    repository: z.string().regex(REPOSITORY, 'host/owner/name').describe('The repository as host/owner/name, as a document names it in docs.repository'),
    branch: z.string().min(1),
    counted: z.boolean().optional().describe("The branch is the repository's default branch (VAN-3098): the hub counts each of its commits for its author, on the day it landed"),
    head: z.string().regex(/^[0-9a-f]{7,64}$/),
    commits: z.array(CommitSchema).max(1000).describe('Oldest first; the head is last'),
    releases: z.boolean().optional().describe('The run read a release on the branch (VAN-3057): the hub then asks it to check each commit an item holds as proof that left this history before a release carried it'),
    checked: z.array(CheckedSchema).max(200).optional().describe('The commits the hub asked the run to check (VAN-3037), each as asked: on the branch with its full hash and landing time, or why not'),
    ships: z.array(ShipSchema).max(200).optional().describe('Where each commit an item waits on stands'),
  })
  .strict();

export const BatchSchema = z
  .object({
    source: z.string().min(1).describe('Source id, unique per org'),
    observed: z.string().datetime({ offset: true }).describe('When the source was read'),
    partial: z.boolean().optional().describe('True when this batch is one slice of a run; entities absent from it are not missing'),
    entities: z.array(BatchEntitySchema),
    relations: z.array(BatchRelationSchema).default([]),
    items: z.array(BatchItemSchema).optional().describe('Open items that point at entities by key or by fact, for sources that track work rather than things'),
    changes: z.array(ChangesSchema).optional().describe('Recent history of repositories, for sources that read code; the hub keeps the latest per repository'),
    deployments: z.array(DeploymentSchema).max(DEPLOYMENTS_MAX).optional().describe('Deployments a catalog recorded, for a source that reads one (VAN-3059); the hub keeps them per source'),
    checks: z.array(CheckAnswerSchema).max(500).optional().describe('The answers to the named checks the hub asked the run to call (VAN-3063); the hub keeps each as an event on its item'),
    switches: z.array(SwitchSchema).max(2000).optional().describe("The feature switches a switch store keeps that name items (VAN-3171); the hub keeps each change as an event on the items it names"),
    intake: z.array(IntakeSchema).max(INTAKE_MAX).optional().describe("A vantage-hub connector's intake (VAN-3213): the requests on the other hub meant for this space that no item here answers yet, each with its text; the hub keeps exactly these, so a request missing from a read is answered or gone"),
    answers: z.array(AnswerSchema).max(ANSWERS_MAX).optional().describe("A vantage-hub connector's answers (VAN-3213): the items on the other hub that came from requests here; the hub names each as its requests' proof"),
    tickets: z.array(TicketSchema).max(TICKETS_MAX).optional().describe("A tracker mirror's tickets (VAN-3076): every one on its first read, then those the tracker changed; the hub writes each into the mirror's workspace"),
    filled: z
      .object({
        fields: z.array(z.string().min(1)).min(1).max(500).describe('The tracker fields this read carries, by the names the mapping knows them by'),
        tickets: z.array(FilledTicketSchema).max(TICKETS_MAX).describe('Each ticket read, with its values of those fields alone'),
        done: z.boolean().optional().describe('The read has reached the last ticket: every item now carries these fields'),
      })
      .strict()
      .optional()
      .describe("A tracker mirror's read of a few fields alone across every ticket, to fill labels its items do not carry yet; the hub writes only those labels, onto items it already holds"),
    wiki: WikiSchema.optional().describe("A wiki mirror's space (VAN-3202): its whole tree on every run, and the text of the pages that changed; the hub writes them into the mirror's space"),
    setup: TrackerSetupSchema.optional().describe("A tracker mirror's setup (VAN-3052): its project's statuses, boards, and versions, read on every run; the hub makes them the mirror kind's lifecycle, its board's shared views, and milestones"),
    complete: z.boolean().optional().describe("A tracker mirror has read every ticket of its project, in this run or the ones before, and owes no file (VAN-3078); said on the run's last push, so a copy finishes once every push before it is written"),
    full: z.boolean().optional().describe("A tracker mirror read every ticket of its project in this run, not only those changed since the last (VAN-3078): it supersedes every push of an earlier run, so a copy whose push failed for good finishes on such a run"),
    time: TimeSchema.optional().describe("A time system's whole periods (VAN-3097): hours, planned hours, and labor cost by project and month, with the people, charge lines, and calendars they name; the hub replaces what it held for those periods"),
    warnings: z.array(z.string().min(1).max(WARNING_MAX)).max(WARNINGS_MAX).optional().describe("What the run read short of what it was asked, such as a field its tracker does not have; the hub keeps them in the run's warnings"),
  })
  .strict();

export type BatchEntity = z.output<typeof BatchEntitySchema>;
export type BatchRelation = z.output<typeof BatchRelationSchema>;
export type OpenItem = z.output<typeof OpenItemSchema>;
export type DisplayFact = z.output<typeof DisplayFactSchema>;
export type ItemTarget = z.output<typeof ItemTargetSchema>;
export type BatchItem = z.output<typeof BatchItemSchema>;
export type Batch = z.output<typeof BatchSchema>;
export type Changes = z.output<typeof ChangesSchema>;
export type CheckedCommit = z.output<typeof CheckedSchema>;
export type Verify = z.output<typeof VerifySchema>;
export type Ship = z.output<typeof ShipSchema>;
export type Deployment = z.output<typeof DeploymentSchema>;
export type Delivery = z.output<typeof DeliverySchema>;
export type BranchCarry = z.output<typeof BranchCarrySchema>;
export type DeployCarry = z.output<typeof DeployCarrySchema>;
export type TestCarry = z.output<typeof TestCarrySchema>;
export type Switch = z.output<typeof SwitchSchema>;
export type BatchInput = z.input<typeof BatchSchema>;
export type RelationKind = (typeof RELATION_KINDS)[number];

export function batchJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(BatchSchema, { target: 'draft-2020-12', io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
}

/** The key an observed model files an entity under. */
export function entityKey(source: string, id: string): string {
  return `${source}:${id}`;
}

/** The key an observed model files a relation under; label and kind make two arrows between the same pair distinct. */
export function relationKey(source: string, r: Pick<BatchRelation, 'from' | 'to' | 'label' | 'kind'>): string {
  return `${source}:${r.from}>${r.to}#${r.label ?? ''}#${r.kind ?? ''}`;
}

/** The text of a target, the part of an item's key that tells two pointers of one item apart. */
export function targetText(t: ItemTarget): string {
  return 'key' in t ? t.key : `${t.fact}=${t.value}`;
}

/** The key an observed model files a batch-level item under. */
export function batchItemKey(source: string, item: Pick<BatchItem, 'id' | 'target'>): string {
  return `${source}:${item.id}@${targetText(item.target)}`;
}

/**
 * Folds the slices of one run into one full batch. The result is full
 * (not partial) only when every slice came from the same source; a later
 * slice's entity replaces an earlier one with the same id.
 */
export function mergeBatches(batches: readonly Batch[], observed: string): Batch {
  const first = batches[0];
  if (!first) throw new Error('mergeBatches needs at least one batch');
  const entities = new Map<string, BatchEntity>();
  const relations = new Map<string, BatchRelation>();
  const items = new Map<string, BatchItem>();
  const changes = new Map<string, Changes>();
  const deployments = new Map<string, Deployment>();
  const tickets = new Map<string, Ticket>();
  const checks: CheckAnswer[] = [];
  const switches = new Map<string, Switch>();
  const pages = new Map<string, WikiPage>();
  let wiki: Wiki | undefined;
  const filled = new Map<string, FilledTicket>();
  for (const b of batches) {
    for (const t of b.filled?.tickets ?? []) filled.set(t.key, t);
    if (b.wiki) {
      for (const p of b.wiki.pages ?? []) pages.set(p.id, p);
      wiki = { ...b.wiki, ...(b.wiki.tree ? { tree: b.wiki.tree } : wiki?.tree ? { tree: wiki.tree } : {}) };
    }
    checks.push(...(b.checks ?? []));
    for (const t of b.tickets ?? []) tickets.set(t.key, t);
    for (const d of b.deployments ?? []) deployments.set(d.id, d);
    for (const w of b.switches ?? []) switches.set(w.id, w);
    for (const c of b.changes ?? []) changes.set(c.repository, c);
    if (b.source !== first.source) throw new Error(`mergeBatches: sources differ (${first.source}, ${b.source})`);
    for (const e of b.entities) entities.set(e.id, e);
    for (const r of b.relations) relations.set(relationKey(b.source, r), r);
    for (const i of b.items ?? []) items.set(batchItemKey(b.source, i), i);
  }
  // A tracker mirror's word on its read holds for the run, whichever slice said it.
  const warned = batchWarnings(batches.flatMap((b) => b.warnings ?? []));
  // The newest setup a slice carried is the run's.
  const setup = batches.findLast((b) => b.setup)?.setup;
  const fill = batches.find((b) => b.filled)?.filled;
  // A hub's intake and answers are each one whole read: the newest slice that carried one is the run's.
  const intake = batches.findLast((b) => b.intake)?.intake;
  const answers = batches.findLast((b) => b.answers)?.answers;
  const said = { ...(fill ? { filled: { fields: fill.fields, tickets: [...filled.values()], ...(batches.some((b) => b.filled?.done) ? { done: true } : {}) } } : {}), ...(wiki ? { wiki: { ...wiki, pages: [...pages.values()] } } : {}), ...(setup ? { setup } : {}), ...(batches.some((b) => b.complete) ? { complete: true } : {}), ...(batches.some((b) => b.full) ? { full: true } : {}), ...(intake ? { intake } : {}), ...(answers ? { answers } : {}), ...(warned.length ? { warnings: warned } : {}) };
  return { source: first.source, observed, entities: [...entities.values()], relations: [...relations.values()], ...said, ...(items.size ? { items: [...items.values()] } : {}), ...(changes.size ? { changes: [...changes.values()] } : {}), ...(deployments.size ? { deployments: [...deployments.values()] } : {}), ...(tickets.size ? { tickets: [...tickets.values()] } : {}), ...(checks.length ? { checks } : {}), ...(switches.size ? { switches: [...switches.values()] } : {}) };
}

/** The most bytes a runner sends in one push; the hub refuses a body over 20 MB, and this leaves it room. */
export const PUSH_SLICE_BYTES = 8_000_000;

const bytesOf = (v: unknown): number => Buffer.byteLength(JSON.stringify(v));

/**
 * A run's batch as the pushes that carry it, each at most `max` bytes when
 * its parts allow. A batch that fits goes whole. One that does not sends
 * a tracker's setup first, then its repository histories, tickets, and
 * deployments, packed into partial slices (the hub keeps each repository's
 * history and each deployment on its own), and the rest last as the full
 * read, so what the run did not
 * see is still marked missing.
 */
export function splitBatch(batch: Batch, max: number = PUSH_SLICE_BYTES): Batch[] {
  if (
    (!batch.changes?.length && !batch.tickets?.length && !batch.wiki?.pages?.length && !batch.deployments?.length) ||
    (bytesOf(batch) <= max && (batch.tickets?.length ?? 0) <= TICKETS_MAX && (batch.wiki?.pages?.length ?? 0) <= PAGES_MAX && (batch.deployments?.length ?? 0) <= DEPLOYMENTS_MAX)
  )
    return [batch];
  const { changes, tickets, deployments, setup, wiki, ...rest } = batch;
  const empty: Batch = { source: batch.source, observed: batch.observed, partial: true, entities: [], relations: [] };
  // A tracker's setup goes first, so the hub writes every ticket of the run by the mapping it makes; a wiki's tree goes first too, so every page has its place before its text lands.
  const shell = wiki ? { system: wiki.system, site: wiki.site, space: wiki.space } : undefined;
  const pages = shell ? packedPages(empty, shell, wiki?.pages ?? [], max) : [];
  const out = [...(setup ? [{ ...empty, setup }] : []), ...(shell && wiki?.tree ? [{ ...empty, wiki: { ...shell, tree: wiki.tree } }] : []), ...packed(empty, 'changes', changes ?? [], max), ...packed(empty, 'tickets', tickets ?? [], max), ...packed(empty, 'deployments', deployments ?? [], max), ...pages];
  out.push(rest);
  return out;
}

/** A wiki's pages packed into partial slices of at most `max` bytes and PAGES_MAX pages each, where each page allows. */
function packedPages(empty: Batch, shell: Omit<Wiki, 'tree' | 'pages'>, parts: readonly WikiPage[], max: number): Batch[] {
  const base = bytesOf({ ...empty, wiki: { ...shell, pages: [] } });
  const out: Batch[] = [];
  let pack: WikiPage[] = [];
  let size = base;
  for (const p of parts) {
    const s = bytesOf(p) + 1;
    if (pack.length && (size + s > max || pack.length >= PAGES_MAX)) {
      out.push({ ...empty, wiki: { ...shell, pages: pack } });
      pack = [];
      size = base;
    }
    pack.push(p);
    size += s;
  }
  if (pack.length) out.push({ ...empty, wiki: { ...shell, pages: pack } });
  return out;
}

/** Parts of one list packed into partial slices of at most `max` bytes each, where each part allows. */
function packed<K extends 'changes' | 'tickets' | 'deployments'>(empty: Batch, key: K, parts: NonNullable<Batch[K]>, max: number): Batch[] {
  const base = bytesOf({ ...empty, [key]: [] });
  const out: Batch[] = [];
  let pack: unknown[] = [];
  let size = base;
  // A slice of tickets or deployments is also held to the count a push takes, however small each one is.
  const most = key === 'tickets' ? TICKETS_MAX : key === 'deployments' ? DEPLOYMENTS_MAX : Infinity;
  for (const c of parts) {
    const s = bytesOf(c) + 1;
    if (pack.length && (size + s > max || pack.length >= most)) {
      out.push({ ...empty, [key]: pack });
      pack = [];
      size = base;
    }
    pack.push(c);
    size += s;
  }
  if (pack.length) out.push({ ...empty, [key]: pack });
  return out;
}
