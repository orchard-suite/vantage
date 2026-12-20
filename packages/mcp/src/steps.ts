/**
 * The words a step and a grant share between the agent door and the hub.
 * Why only the person can do a step: their own sign-in, passkey, or
 * account in another system; an act the hub keeps for people; a secret
 * only they hold, which they type on the card and no agent ever sends; or
 * anything else only their hands do. And the acts a person may grant their agents
 * once, which a step of `needs: act` names so its card offers the grant.
 */
export const STEP_NEEDS = ['sign-in', 'act', 'secret', 'hands'] as const;
export type StepNeeds = (typeof STEP_NEEDS)[number];

export const GRANT_ACTS = ['fold', 'status', 'undo-run', 'run', 'job', 'reorganize'] as const;
export type GrantAct = (typeof GRANT_ACTS)[number];

/** The most steps one job hands its person at once. */
export const STEPS_MAX = 8;
