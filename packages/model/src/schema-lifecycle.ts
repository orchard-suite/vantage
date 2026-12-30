/**
 * A lifecycle's states and moves, and what a kind changes from its base's
 * (VAN-3179 point 3). A kind on a base never draws its steps whole: it
 * names only what it does differently, and the hub lays that over the base
 * each time either is saved, so a fix to the base reaches it.
 */
import { z } from 'zod';
import { EvidenceEntrySchema } from './schema-evidence.ts';
import { MOVE_FIELDS } from './schema-move-fields.ts';
import { JOB_ACTS, STATE_REST, STEP_WORK, STEPS } from './schema-steps.ts';

const text = z.union([z.string(), z.number()]).transform((v) => String(v));

/** The four classes every state falls in, so a roadmap, a list, or a report reads any kind the same way. */
export const STATE_CLASSES = ['not-started', 'in-progress', 'done', 'parked'] as const;
export type StateClass = (typeof STATE_CLASSES)[number];

/** Who a move may name without the kind declaring it: `owner` is the person or team that answers for the item; `proof` is the hub, moving an item when its proof says so. */
/** `job` is the agent of a job installed in the item's space; a person never holds it (VAN-3134). `lead` is a lead of the item's space; `rule` is a rule of the kind alone, so nobody holds it (VAN-3175). */
export const BUILT_IN_ROLES: readonly string[] = ['author', 'holder', 'asker', 'owner', 'proof', 'job', 'lead', 'rule'];

/**
 * Who makes a move, beside the roles that narrow it (VAN-3063): `people`,
 * `agents`, or both. A move that names only people keeps agents off it; one
 * that names only agents keeps people off it; one that names neither, or
 * both, is open to both, as its roles allow.
 */
export const MOVE_ACTORS = ['people', 'agents'] as const;
export type MoveActor = (typeof MOVE_ACTORS)[number];

export const LifecycleStateSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/, 'lower case letters, digits, and dashes'),
    text: z.string().min(1).describe('The state as people say it: In review'),
    class: z.enum(STATE_CLASSES).describe('not-started, in-progress, done, or parked'),
    page: z.string().optional().describe('A Markdown page beside the document that says how to do the work in this state'),
    ...STEP_WORK,
    waits: z.boolean().optional().describe('Retired (VAN-3137): read and ignored. A question is a fact on the item, asked in any state, never a state to move into'),
    evidence: z.array(EvidenceEntrySchema).min(1).max(10).optional().describe('What puts an item here on its own (VAN-3059): any one entry that carries every commit naming the item. A state with evidence is a stage of the kind\'s delivery path'),
    optional: z.boolean().optional().describe('In a binding lifecycle: a kind built on it may leave this state out, joining each proof move into it to the proof moves out of it'),
    limit: z.number().int().min(1).max(10000).optional().describe('Work in flight this state holds (VAN-3043): past it, every board that shows it is marked, and the agent queue gives out no item whose next step would be into it. A person\'s move still lands'),
    ...STATE_REST,
    description: z.string().optional(),
  })
  .strict();

/** One need a move names, or several joined by `|`, any one of which meets it. */
const NEED_ATOM = '(note|revision|owner|scope|criteria|ticked|answered|aligned|cited|work|label:[a-z][a-z0-9_]*|link:[a-z][a-z-]*)';
const NEED = new RegExp(`^${NEED_ATOM}(\\|${NEED_ATOM})*$`);

export const LifecycleMoveSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    label: text.optional().describe('The move as people say it: approve, send back'),
    who: z.array(z.string()).optional().describe('Who may make it (VAN-3063): people, agents, or both (neither named is both); proof (the hub, when the item\'s proof says so); and the roles that narrow who among them: author (anyone who writes the workspace), holder, asker, owner (the person or team that answers for the item), lead (a lead of the item\'s space, VAN-3179), job (the agent of a job installed in the item\'s space), rule (a rule alone: no person or agent makes it), or a role the kind names. Default author. who: [owner, people] is the owner alone, never their agent; who: [agents] is any agent acting for a writer of the space, never a person; who: [proof, people] lets proof move it and a person attest it'),
    needs: z.array(z.string().regex(NEED, 'note, revision, owner, scope, criteria, ticked, answered, aligned, cited, work, label:<name>, or link:<rel>, or several joined by |')).optional().describe('What the move needs: a note, a content revision to pin, an owner or a scope named on the item, a Done when list (criteria), every line of it ticked with its evidence or marked (person) (ticked, VAN-3135), every unknown it waits on answered or dropped (answered), an alignment that stands and fits, or an asker inside the team of its space (aligned, VAN-3148; the hub asks it of every ask accepted and every plan approved), an alignment against a quoted line (cited, VAN-3149), the work a request became, filed from it or named as its proof (work, VAN-3155), a label that must be set, or a link the item must have; needs joined by | ask for any one of them (note|link:decision)'),
    approval: z.boolean().optional().describe('An approval (VAN-2031): never made by a job or a background run; a person makes it on their own submission and their agents\', and an agent in their session for them, unless self_approve is false or the workspace turns self approval off'),
    self_approve: z.boolean().optional().describe('On an approval or an independent review: false keeps a person from approving or reviewing their own work here; unset, they may (VAN-2031)'),
    people: z.union([z.boolean(), z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.array(z.string().min(1)).min(1))]).optional().describe('For people only where a label says so: an agent never makes it while one of the item\'s labels holds a value named here, { by: [talk, prototype] }. true is who: [people], the form to write (VAN-3063)'),
    agents: z.literal(true).optional().describe('Leave it out: the hub marks a move whose who names agents and not people (VAN-3063)'),
    independent: z.boolean().optional().describe('A review by someone other than the worker: refused to anyone who held or claimed the item, and to agents acting for them'),
    job: z.enum(JOB_ACTS).optional().describe('Offered only where the item\'s space has a job installed and on that does this (VAN-3134): triage. Elsewhere the move is left out of every list of moves, and the hub refuses it'),
    step: z.enum(STEPS).optional().describe('A step whose doer the space sets (VAN-3135): plan or check. Who makes the move follows the level the space and the kind set for it, never this move\'s own rules alone: the check at proof is made by the hub alone, at agent by an agent that never held the item, at person by a person who did not work it; the plan at agent by its owner or an agent for them, at person by a person'),
    free: z.literal(true).optional().describe('Leave it out: the hub marks each move a free lifecycle gives (VAN-3154)'),
    ...MOVE_FIELDS,
  })
  .strict();

const StateShape = LifecycleStateSchema.shape;
const MoveShape = LifecycleMoveSchema.shape;

const beside = {
  after: z.string().optional().describe('The state this one comes right after'),
  before: z.string().optional().describe('The state this one comes right before; the first state is where a new item starts'),
};

/** One state a kind changes or adds: only what differs. null takes a value of the base's off. */
export const StateChangeSchema = z
  .object({
    id: StateShape.id.describe("The base's state it changes, by its id, or a new id for a state of its own"),
    text: StateShape.text.optional().describe('Its name; a new state needs one'),
    class: StateShape.class.optional().describe('Its class; a new state needs one'),
    page: StateShape.page.nullable(),
    job: StateShape.job.nullable(),
    sprout: StateShape.sprout.nullable(),
    guide: StateShape.guide.nullable(),
    evidence: StateShape.evidence.nullable(),
    optional: StateShape.optional.nullable(),
    limit: StateShape.limit.nullable(),
    rest: StateShape.rest.nullable(),
    aside: StateShape.aside.nullable(),
    description: StateShape.description.nullable(),
    ...beside,
  })
  .strict()
  .refine((s) => !(s.after !== undefined && s.before !== undefined), 'name after or before, not both');

/** One move a kind changes or adds, by the states it joins: only what differs. null takes a value of the base's off. */
export const MoveChangeSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    label: MoveShape.label.nullable(),
    who: MoveShape.who.describe("Who may make it, whole, in place of the base's: roles, people, agents, proof"),
    needs: MoveShape.needs.nullable(),
    approval: MoveShape.approval.nullable(),
    self_approve: MoveShape.self_approve.nullable(),
    people: MoveShape.people.nullable(),
    independent: MoveShape.independent.nullable(),
    job: MoveShape.job.nullable(),
    step: MoveShape.step.nullable(),
    form: MoveShape.form.nullable(),
    set: MoveShape.set.nullable(),
    owner: MoveShape.owner.nullable(),
  })
  .strict();

export const KindChangesSchema = z
  .object({
    states: z.array(StateChangeSchema).min(1).optional().describe("States it changes or adds. One with a base state's id changes only what it names; any other id is a state of its own, with text and class, placed after or before a state it draws, or last"),
    moves: z.array(MoveChangeSchema).min(1).optional().describe('Moves it changes or adds, each by from and to. One the base draws changes only what it names; any other is a move of its own'),
    leave_out: z
      .object({
        states: z.array(z.string()).min(1).optional().describe("The base's states it does not draw; the moves of each go with it"),
        moves: z.array(z.object({ from: z.string(), to: z.string() }).strict()).min(1).optional().describe("The base's moves it does not draw. A move named here and drawn under moves takes the base's place whole"),
      })
      .strict()
      .optional(),
    free: z.boolean().optional().describe('Whether any card goes anywhere, where that differs from the base'),
    binding: z.literal(true).optional().describe('Kinds built on this one keep its states, gates, and proof moves; a binding base already binds them'),
  })
  .strict()
  .describe("For a kind with a base: only what its lifecycle does differently from its base's (VAN-3179). Everything it does not name stays the base's, so a later fix to the base reaches it");

export type KindChanges = z.infer<typeof KindChangesSchema>;
export type StateChange = z.infer<typeof StateChangeSchema>;
export type MoveChange = z.infer<typeof MoveChangeSchema>;
