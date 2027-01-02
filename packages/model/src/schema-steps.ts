/** The acts a job does, the steps of the work a space sets the doer of (VAN-3134, VAN-3135), and the states where work nobody moves sits. */
import { z } from 'zod';

export const JOB_ACTS = ['triage'] as const;
export type JobAct = (typeof JOB_ACTS)[number];

/**
 * The steps of the work whose doer a space sets (VAN-3135), each with its
 * levels from the least friction to the most: who approves the plan (the
 * agent, in its person's session or under a delegation, or a person), and
 * who checks built work (its proof, a second agent that never held it, or a
 * person). The first level is the default. Triage is the third such step:
 * the triage job installed in the space does it, else a person (VAN-3134).
 */
export const STEP_LEVELS = { plan: ['agent', 'person'], check: ['proof', 'agent', 'person'] } as const;
export type Step = keyof typeof STEP_LEVELS;
export const STEPS = ['plan', 'check'] as const satisfies readonly Step[];
export type StepLevel<S extends Step = Step> = (typeof STEP_LEVELS)[S][number];
export type StepLevels = { readonly [S in Step]: StepLevel<S> };

/** Who does each step a space or a kind sets: a level for each, any left out taking its default. */
export const StepLevelsSchema = z
  .object({
    plan: z.enum(STEP_LEVELS.plan).optional().describe('Who approves the plan: agent (the default: its person, their agent in a session, or an agent under a standing delegation) or person (a person presses approve)'),
    check: z.enum(STEP_LEVELS.check).optional().describe('Who checks built work: proof (the default: the hub passes it once every line is ticked, its commits landed, and their pipeline is green), agent (a second agent that never held the item), or person (a person who did not work it)'),
  })
  .strict();

/** Who a lane may name beside a person or a team: the space's owner and writers, its owner's managers up the org tree, its stakeholders, the filers it names, or everyone in the organization. */
export const LANE_GROUPS = ['writers', 'managers', 'stakeholders', 'filers', 'org'] as const;
export type LaneGroup = (typeof LANE_GROUPS)[number];

/** The most lanes a space keeps, and the most holders one names. */
export const LANES_MAX = 8;
const HOLDERS_MAX = 50;

/** What a lane asks of a change its people send: whether it is weighed when it arrives, and the least its plan and its check take. */
export const LaneGateSchema = z
  .object({
    weigh: z.boolean().describe("Whether a change from this lane is weighed against the program's lines before anyone accepts it (VAN-3148)"),
    plan: z.enum(STEP_LEVELS.plan).optional().describe('Who approves the plan of work that came from this lane, at least'),
    check: z.enum(STEP_LEVELS.check).optional().describe('Who checks work that came from this lane, at least'),
  })
  .strict();

/** The longest target a lane sets, in working hours: a working year. */
export const TARGET_HOURS_MAX = 2000;
const TargetHours = z.number().positive().max(TARGET_HOURS_MAX);

/** How fast a space promises a lane its answer and its fix (VAN-3155 point 16), in hours of the organization's working time. */
export const LaneTargetsSchema = z
  .object({
    answer: TargetHours.optional().describe('Working hours until the first answer from the team, at most: 4'),
    resolve: TargetHours.optional().describe('Working hours until a question or a problem is resolved, at most: 24. A change has none: it shows the forecast of its work'),
  })
  .strict();

/** The most conditions a lane's catalog list keeps. */
const LIST_CLAUSES_MAX = 5;
const FieldName = z.string().trim().regex(/^[\w-]{1,100}$/, 'a field of the catalog, by its id');

/**
 * A list in the catalog that holds a lane (VAN-3163 point 1): people outside
 * the organization, each known by the thing of the list they belong to. The
 * hub asks the catalog for each mail, and keeps none of the list.
 */
export const LaneListSchema = z
  .object({
    kind: z.string().trim().regex(/^[a-z][a-z0-9_]{0,99}$/, "a kind of thing, by its blueprint's id").describe('The kind of thing on the list, as the catalog names it: account'),
    filter: z
      .array(z.object({ field: FieldName, op: z.enum(['eq', 'neq', 'contains', 'exists']), value: z.string().trim().max(200).default('') }).strict())
      .max(LIST_CLAUSES_MAX)
      .optional()
      .describe('Only the things that meet every one of these: [{ field: stage, op: eq, value: live }]'),
    contacts: z.string().trim().regex(/^(<-)?[\w:-]{1,100}(\.(<-)?[\w:-]{1,100}){0,3}$/, 'a relation of the kind, by its id').describe("The relation from a thing to its contacts: contacts. A dot goes one relation further, and <-kind:relation follows one that points at the thing"),
    address: FieldName.default('email').describe('The field of a contact that holds its mail address'),
    add: z.string().trim().min(1).max(200).describe("The id of the catalog's action that adds a contact to a thing on the list. It runs on that kind, and takes the address as an input named as the address field is"),
  })
  .strict();
export type LaneList = z.infer<typeof LaneListSchema>;

/** One group of askers a space's owner names (VAN-3155 point 1): who is in it, its gate, and its targets. */
export const LaneSchema = z
  .object({
    name: z.string().trim().min(1).max(40).describe('What the space calls this group of askers: Managers'),
    holders: z.array(z.string().trim().min(1).max(254)).max(HOLDERS_MAX).describe('Who is in it: an email, team:<slug>, writers, managers, stakeholders, filers, or org. The last lane takes everyone the others leave, so it may name nobody'),
    catalog: LaneListSchema.optional().describe('In place of holders: a list in the catalog whose contacts are in it, each a person outside the organization who writes to the space by mail'),
    gate: LaneGateSchema,
    targets: LaneTargetsSchema.optional().describe('How fast a request from this lane is answered and resolved, in working hours; none promises nothing'),
  })
  .strict();
export type LaneTargets = z.infer<typeof LaneTargetsSchema>;
export type LaneGate = z.infer<typeof LaneGateSchema>;
export type Lane = z.infer<typeof LaneSchema>;

/** A space's lanes, highest first: an asker is in the first that holds them, else the last. */
export const LanesSchema = z
  .array(LaneSchema)
  .min(1)
  .max(LANES_MAX)
  .superRefine((lanes, at) => {
    const names = new Set<string>();
    lanes.forEach((l, i) => {
      const name = l.name.toLowerCase();
      if (names.has(name)) at.addIssue({ code: 'custom', path: [i, 'name'], message: `two lanes are named ${l.name}` });
      names.add(name);
      if (l.catalog && l.holders.length) at.addIssue({ code: 'custom', path: [i, 'holders'], message: `${l.name} is held by a list in the catalog, so it names nobody itself` });
      if (l.catalog && i === lanes.length - 1) at.addIssue({ code: 'custom', path: [i, 'catalog'], message: `${l.name} is the last lane, which takes everyone else; put the lane of a catalog list above it` });
      if (!l.holders.length && !l.catalog && i < lanes.length - 1) at.addIssue({ code: 'custom', path: [i, 'holders'], message: `${l.name} names nobody; only the last lane may, since it takes everyone else` });
    });
  });

/** The lanes of a space that names none: its team, its owner's managers, and everyone else, who alone are weighed. */
export const DEFAULT_LANES: readonly Lane[] = [
  { name: 'Team', holders: ['writers'], gate: { weigh: false } },
  { name: 'Managers', holders: ['managers'], gate: { weigh: false } },
  { name: 'Outside', holders: [], gate: { weigh: true } },
];

/** The one lane of a person's own space (VAN-3155 point 19): the person's manager, whose request goes straight to a yes or a no. */
export const OWN_LANES: readonly Lane[] = [{ name: 'Manager', holders: ['managers'], gate: { weigh: false } }];

/** A kind's own word on Sprout's work at one of its steps (VAN-5043 point 7), laid over the step it keeps from its lifecycle or its base. */
export const StepSproutSchema = z
  .object({
    button: z.string().min(1).max(40).optional().describe("The step's Sprout button, in place of the one its lifecycle names: Shape it with Sprout"),
    instructions: z.string().min(1).max(4000).optional().describe('How this program does the step, for Sprout: what it checks, what a finished step looks like here. Sprout reads it when the button opens it, in place of the guide\'s topic'),
  })
  .strict();
export type StepSprout = z.infer<typeof StepSproutSchema>;

/** A kind's word on Sprout's work at each step it keeps, by state id. */
export const KindSproutSchema = z
  .record(z.string().regex(/^[a-z][a-z0-9-]*$/), StepSproutSchema)
  .describe("Sprout's work at each step this kind keeps, by state id (VAN-5043 point 7): the step's button, and how this program does the step. Laid over the lifecycle's own or the base's, so a kind that draws no lifecycle of its own sets it too. Edited on the kind's flow page");

/** Who does a state's step, as the state names it: the job installed in its space, or a person with Sprout (VAN-3134, VAN-5043). */

export const STEP_WORK = {
  job: z.enum(JOB_ACTS).optional().describe('Where an item waits on the job installed in its space that does this (VAN-3134): triage. It waits on no person there; a move into it fires that job, and the job moves it on'),
  sprout: z.string().min(1).max(40).optional().describe("The button that does this step's work with Sprout, the hub's agent (VAN-5043): Shape it with Sprout. A step whose work is a person's names one; a step whose work is an agent's or the hub's names none. Sprout opens on the item with this step's job and the move that ends it"),
  guide: z.string().regex(/^guide#[a-z0-9-]+$/, 'a guide topic: guide#<topic>').optional().describe("The guide's topic that says how this step's work is done (VAN-5043), as guide#<topic>; Sprout reads it when it opens on the step"),
};

/** Where work nobody moves sits: started work paused, and work its owner set aside. */
export const STATE_REST = {
  rest: z.boolean().optional().describe('Started work nobody is on now (VAN-3164): an in-progress state the hub\'s `work stops` move lands in, so the item reads as started and at rest, never as not started. Proof moves it on once someone is on it again. At most one state rests'),
  aside: z.boolean().optional().describe('Work its owner set aside: a not-started state an item keeps its progress in while it counts against no epic, and no roadmap health finding asks anything of it. At most one state is aside'),
};
