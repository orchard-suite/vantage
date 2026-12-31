/**
 * A tracker's setup as a mirror's connector reads it (VAN-3052): the
 * statuses its project's work moves through, the moves its workflows allow
 * who may make each, and what each asks for and sets
 * (VAN-3175), what a new ticket needs, and the boards its people look at. The
 * hub makes the statuses and moves the mirror kind's lifecycle and each
 * board a shared view of that kind's board (VAN-3101), and each version a
 * milestone (VAN-3071), and each component a value of a field with a rule for
 * whom it assigns, and each shared dashboard a dashboard of the
 * mirror's space (`dashboards.ts`). With them come the custom fields the
 * mapping reads, by id and name, as boards' filters name them. It keeps
 * the tracker's own names; the hub decides what each becomes. About once a
 * day it also carries what the team uses in the tracker (`uses`), for the
 * move report.
 */
import { z } from 'zod';
import { SetupDashboardsSchema } from './dashboards.ts';
import { TicketPersonSchema } from './ticket.ts';
import { TrackerUsesSchema, USE_THINGS_MAX } from './uses.ts';

/** The most statuses, boards, and columns of one board a setup carries. */
export const SETUP_STATUSES_MAX = 300;
export const SETUP_BOARDS_MAX = 100;
export const SETUP_COLUMNS_MAX = 60;
export const SETUP_FIELDS_MAX = 2000;
export const SETUP_WORKFLOWS_MAX = 200;
export const SETUP_TRANSITIONS_MAX = 1000;
export const SETUP_RULES_MAX = 100;
/** The most fields one rule, one form, or one ticket type asks for. */
export const SETUP_ASKS_MAX = 200;
export const SETUP_VERSIONS_MAX = 5000;
export const SETUP_COMPONENTS_MAX = 1000;
/** The longest a version's description may be; a longer one is cut where it is read. */
export const VERSION_DESCRIPTION_MAX = 20_000;

export const SetupStatusSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    class: z.enum(['not-started', 'in-progress', 'done']).describe("Where the tracker files it: to do, in progress, or done"),
    types: z.array(z.string().min(1).max(200)).max(200).describe('The ticket types whose workflow holds it'),
  })
  .strict();

export const SetupBoardSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    type: z.string().max(50).describe('scrum, kanban, or simple, as the tracker says'),
    columns: z
      .array(
        z
          .object({
            name: z.string().min(1).max(200),
            statuses: z.array(z.string().min(1).max(100)).max(SETUP_STATUSES_MAX).describe('The ids of the statuses it holds, in the order the tracker lists them'),
            max: z.number().int().min(1).max(10000).optional().describe('The most work it holds'),
          })
          .strict(),
      )
      .max(SETUP_COLUMNS_MAX),
    filter: z.string().max(4000).optional().describe("The board's filter as the tracker writes it (JQL)"),
    unread: z.string().max(500).optional().describe('Why its filter could not be read, when it could not'),
  })
  .strict();

/** One way the tracker says who may make a move, in its own words; the hub maps each to a role of its own. */
export const SetupWhoSchema = z
  .object({
    is: z
      .enum(['role', 'group', 'permission', 'assignee', 'reporter', 'field', 'person', 'rule'])
      .describe("What it names: a project role, a group, a permission, the ticket's assignee or reporter, whoever a field of the ticket names, people by their accounts, or a rule alone, which keeps every person off the move"),
    name: z.string().min(1).max(300).describe('As the tracker names it; people named by account are only counted'),
    id: z.string().min(1).max(200).optional().describe("The tracker's id of a role, a group, or a field"),
  })
  .strict();

/** A field of the tracker, by its id and by the name a mapping may give it. */
export const SetupFieldSchema = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(300) }).strict();

const asksFor = z.array(SetupFieldSchema).max(SETUP_ASKS_MAX);

/** What a rule does with the ticket's own fields, for the hub to do the same (VAN-3175 point 5). */
export const SetupDoesSchema = z.discriminatedUnion('is', [
  z.object({ is: z.literal('needs'), fields: asksFor }).strict().describe('Refuses the move until each of these is filled'),
  z.object({ is: z.literal('form'), fields: asksFor }).strict().describe('Shows these as the move is made'),
  z.object({ is: z.literal('set'), field: SetupFieldSchema, value: z.string().min(1).max(2000).nullable().describe('An option by its name; null clears the field') }).strict(),
  z.object({ is: z.literal('owner'), field: SetupFieldSchema, to: z.enum(['asker', 'actor', 'none']).describe('Whoever asked for the ticket, whoever makes the move, or nobody') }).strict(),
]);

/** A rule of a transition other than who may make it. */
export const SetupRuleSchema = z
  .object({
    part: z.enum(['condition', 'validator', 'action', 'trigger', 'screen']).describe('Where the tracker keeps it: what must hold before the move shows, what is checked as it is made, what it does after, what makes it by itself, or the form it opens'),
    key: z.string().min(1).max(300).describe("The tracker's own key of the rule"),
    says: z.string().min(1).max(500).describe('The rule in a few words'),
    does: SetupDoesSchema.optional().describe('What it asks for or sets, when a move of any tracker could; absent for every other rule'),
  })
  .strict();

export const SetupTransitionSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(300),
    from: z.array(z.string().min(1).max(100)).max(SETUP_STATUSES_MAX).optional().describe('The ids of the statuses it leaves; absent when it leaves any status'),
    to: z.string().min(1).max(100).describe('The id of the status it enters'),
    who: z.array(z.array(SetupWhoSchema).min(1).max(100)).max(20).optional().describe('Who may make it: the person must be one of every list; absent when the tracker names nobody'),
    rules: z.array(SetupRuleSchema).max(SETUP_RULES_MAX).optional(),
  })
  .strict();

export const SetupWorkflowSchema = z
  .object({
    name: z.string().min(1).max(300),
    types: z.array(z.string().min(1).max(200)).min(1).max(200).describe('The ticket types that follow it'),
    transitions: z.array(SetupTransitionSchema).max(SETUP_TRANSITIONS_MAX),
    creates: z.array(SetupRuleSchema).max(SETUP_RULES_MAX).optional().describe('The rules on the move that makes a ticket, other than who may make one'),
  })
  .strict();

export const SetupCreateSchema = z
  .object({
    type: z.string().min(1).max(200).describe('The ticket type'),
    needs: asksFor.describe('The fields a new ticket of it must fill, which the tracker does not fill itself'),
  })
  .strict();

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const SetupVersionSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(300),
    description: z.string().max(VERSION_DESCRIPTION_MAX).optional(),
    start: day.optional().describe('The day work on it starts'),
    date: day.optional().describe('The day it is due, or the day it was released'),
    released: z.boolean(),
    archived: z.boolean(),
  })
  .strict();

export const SetupComponentSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(300),
    assignee: TicketPersonSchema.optional().describe('Whom the tracker gives a new ticket in it; absent when the project decides, or nobody gets it'),
  })
  .strict();

/** The most automation rules a setup carries, and the most steps of one. */
export const SETUP_AUTOMATIONS_MAX = 100;
export const SETUP_STEPS_MAX = 100;

const text = z.string().max(4000);
const name = z.string().min(1).max(300);

/** What starts a tracker's rule, by the names the tracker gives its things; `none` names a start the hub has no form for. */
export const SetupStartSchema = z.union([
  z.object({ on: z.enum(['created', 'noted']) }).strict(),
  z.object({ on: z.literal('moved'), from: z.array(name).max(100).optional(), to: z.array(name).max(100).optional() }).strict(),
  z.object({ on: z.literal('changed'), fields: z.array(name).max(100).optional() }).strict(),
  z.object({ on: z.literal('linked'), links: z.array(name).max(100).optional() }).strict(),
  z.object({ at: z.string().max(120).describe('Five cron fields'), find: text.optional() }).strict(),
  z.object({ press: name }).strict(),
  z.object({ none: name }).strict(),
]);

/** Whom a tracker's rule names: an account by its id, or the item's assignee, its reporter, or who set it off. */
export const SetupPersonSchema = z.union([z.object({ id: z.string().min(1).max(200) }).strict(), z.enum(['assignee', 'reporter', 'actor', 'nobody'])]);

/** A field and what a rule sets it to: a text that may hold the tracker's own smart values, or null to clear it. */
const SetupSetSchema = z.object({ field: name, value: text.nullable() }).strict();

/**
 * One step of a tracker's rule. `outside` is one that reaches past the
 * tracker, said in words: where it sends and what it carries never leave
 * the tracker, since either may hold a secret. `none` is one the hub has
 * no form for, in words too.
 */
export type SetupStep =
  | { readonly ask: { readonly jql?: string | undefined; readonly parts?: string | undefined }; readonly then: SetupStep[]; readonly else?: SetupStep[] | undefined }
  | { readonly each: 'item' | 'parent' | 'parts' | 'links'; readonly links?: string[] | undefined; readonly find?: string | undefined; readonly then: SetupStep[] }
  | { readonly move: string }
  | { readonly give: z.output<typeof SetupPersonSchema> }
  | { readonly set: { readonly field: string; readonly value: string | null }[] }
  | { readonly note: string }
  | { readonly file: { readonly type?: string | undefined; readonly part?: true | undefined; readonly relates?: true | undefined; readonly give?: z.output<typeof SetupPersonSchema> | undefined; readonly set: { readonly field: string; readonly value: string | null }[] } }
  | { readonly tell: { readonly who: z.output<typeof SetupPersonSchema>[]; readonly say: string } }
  | { readonly outside: string }
  | { readonly none: string };

export const SetupStepSchema: z.ZodType<SetupStep> = z.lazy(() =>
  z.union([
    z.object({ ask: z.object({ jql: text.optional(), parts: text.optional() }).strict(), then: z.array(SetupStepSchema).max(SETUP_STEPS_MAX), else: z.array(SetupStepSchema).max(SETUP_STEPS_MAX).optional() }).strict(),
    z.object({ each: z.enum(['item', 'parent', 'parts', 'links']), links: z.array(name).max(100).optional(), find: text.optional(), then: z.array(SetupStepSchema).max(SETUP_STEPS_MAX) }).strict(),
    z.object({ move: name }).strict(),
    z.object({ give: SetupPersonSchema }).strict(),
    z.object({ set: z.array(SetupSetSchema).min(1).max(100) }).strict(),
    z.object({ note: text }).strict(),
    z.object({ file: z.object({ type: name.optional(), part: z.literal(true).optional(), relates: z.literal(true).optional(), give: SetupPersonSchema.optional(), set: z.array(SetupSetSchema).max(100) }).strict() }).strict(),
    z.object({ tell: z.object({ who: z.array(SetupPersonSchema).min(1).max(100), say: text }).strict() }).strict(),
    z.object({ outside: name }).strict(),
    z.object({ none: name }).strict(),
  ]),
);

export const SetupAutomationSchema = z
  .object({
    id: z.string().min(1).max(100),
    name,
    alone: z.literal(true).optional().describe('No other rule starts it'),
    when: SetupStartSchema,
    steps: z.array(SetupStepSchema).max(SETUP_STEPS_MAX),
  })
  .strict();

/** One time a service desk promises: the goal most of its tickets carry on that clock. */
export const SetupTargetSchema = z
  .object({
    name: z.string().min(1).max(300),
    minutes: z.number().int().positive().describe('The goal, in the minutes its clock counts'),
    tickets: z.number().int().min(1).describe('How many of the tickets read carry it'),
    others: z.array(z.number().int().positive()).max(20).optional().describe('The other goals its tickets carry, as one by priority'),
    measures: z.enum(['answer', 'resolve']).optional().describe('The first answer, or the whole request; absent for a clock on a step between'),
    around: z.literal(true).optional().describe('Its clock runs day and night'),
  })
  .strict();

/** What a service desk holds beside its project (VAN-3155 point 18). */
export const SetupDeskSchema = z
  .object({
    types: z.array(z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(300), about: z.string().max(1000).optional(), of: z.string().min(1).max(200).optional().describe('The ticket type it makes') }).strict()).max(USE_THINGS_MAX),
    queues: z.array(z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(300), query: z.string().max(4000).optional() }).strict()).max(USE_THINGS_MAX),
    targets: z.array(SetupTargetSchema).max(SETUP_FIELDS_MAX),
    unread: z.array(z.object({ part: z.enum(['request types', 'queues', 'targets']), why: z.string().min(1).max(500), reach: z.string().min(1).max(300) }).strict()).optional().describe('Each part the tracker refused, and the reach that opens it'),
  })
  .strict();

export const TrackerSetupSchema = z
  .object({
    statuses: z.array(SetupStatusSchema).max(SETUP_STATUSES_MAX),
    workflows: z.array(SetupWorkflowSchema).max(SETUP_WORKFLOWS_MAX).optional().describe('The moves each workflow of the project allows, and who may make each; absent when they were not read'),
    workflows_unread: z.string().min(1).max(500).optional().describe('Why the workflows, or those of some ticket types, were not read'),
    creates: z.array(SetupCreateSchema).max(200).optional().describe('What each ticket type needs as a ticket is made; absent when it was not read'),
    creates_unread: z.string().min(1).max(500).optional().describe('Why it was not read'),
    boards: z.array(SetupBoardSchema).max(SETUP_BOARDS_MAX),
    fields: z
      .array(z.object({ id: z.string().min(1).max(100), name: z.string().min(1).max(300), several: z.literal(true).optional().describe('One ticket holds several of its values') }).strict())
      .max(SETUP_FIELDS_MAX)
      .optional()
      .describe("The custom fields the mapping reads, each by its id and its name on the site, so a mapping that names a field by its id reads a filter that names it by its name"),
    uses: TrackerUsesSchema.optional().describe('What the team uses in the tracker, on a run that read it (about once a day)'),
    versions: z
      .object({
        list: z.array(SetupVersionSchema).max(SETUP_VERSIONS_MAX),
        unread: z.string().max(500).optional().describe('What of them was not read, and why, when some or all were not'),
      })
      .strict()
      .optional()
      .describe("The project's versions, each a milestone in the mirror's space"),
    components: z
      .object({
        list: z.array(SetupComponentSchema).max(SETUP_COMPONENTS_MAX),
        unread: z.string().max(500).optional().describe('What of them was not read, and why, when some or all were not'),
      })
      .strict()
      .optional()
      .describe("The project's components, each with whom it gives new tickets to"),
    automations: z
      .object({
        list: z.array(SetupAutomationSchema).max(SETUP_AUTOMATIONS_MAX),
        off: z.number().int().min(0).optional().describe('How many of its rules are off there, and so are not read'),
        unread: z.string().max(500).optional().describe('What of them was not read, and why, when some or all were not'),
      })
      .strict()
      .optional()
      .describe("The rules the project's automation runs, each a rule of the mirror's kinds (VAN-3176)"),
    desk: SetupDeskSchema.optional().describe('Its request types, queues, and promised times, when the project is a service desk'),
    dashboards: SetupDashboardsSchema.optional().describe("The tracker's shared dashboards with a tile on the project, each a dashboard in the mirror's space"),
  })
  .strict();

export type SetupStatus = z.output<typeof SetupStatusSchema>;
export type SetupWho = z.output<typeof SetupWhoSchema>;
export type SetupRule = z.output<typeof SetupRuleSchema>;
export type SetupField = z.output<typeof SetupFieldSchema>;
export type SetupDoes = z.output<typeof SetupDoesSchema>;
export type SetupCreate = z.output<typeof SetupCreateSchema>;
export type SetupTransition = z.output<typeof SetupTransitionSchema>;
export type SetupWorkflow = z.output<typeof SetupWorkflowSchema>;
export type SetupBoard = z.output<typeof SetupBoardSchema>;
export type SetupVersion = z.output<typeof SetupVersionSchema>;
export type SetupComponent = z.output<typeof SetupComponentSchema>;
export type SetupStart = z.output<typeof SetupStartSchema>;
export type SetupPerson = z.output<typeof SetupPersonSchema>;
export type SetupAutomation = z.output<typeof SetupAutomationSchema>;
export type SetupTarget = z.output<typeof SetupTargetSchema>;
export type SetupDesk = z.output<typeof SetupDeskSchema>;
export type TrackerSetup = z.output<typeof TrackerSetupSchema>;
