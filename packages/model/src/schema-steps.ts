/** The acts a job does and the steps of the work a space sets the doer of (VAN-3134, VAN-3135). */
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
