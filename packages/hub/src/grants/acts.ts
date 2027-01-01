/**
 * The acts a person may grant their agents once. Each is an act the hub
 * otherwise refuses to every agent call, though it needs only the
 * person's hands: what to do is settled, and the person would press the
 * button themselves. The person still holds the role the act needs; a
 * grant lends their agents the hands, never a role they lack.
 *
 * What needs a person's judgment stays theirs, and no grant reaches it:
 * the acts KEPT lists.
 */

import { GRANT_ACTS, type GrantAct } from '@vantage/mcp';

export { GRANT_ACTS, type GrantAct };

/** Each act in the words a refusal, a card, and the settings page use: what the agent may do. */
export const GRANT_WORDS: Readonly<Record<GrantAct, string>> = {
  fold: 'apply a fold of a restricted space into another as an area',
  status: 'publish a status edition',
  'undo-run': "undo a run's changes",
  run: 'retry, refine, or withdraw a run that ended asking for you',
  job: 'make, change, or remove a delegation job',
  reorganize: 'apply or undo a reorganization that changes addresses',
};

/** Where the grants are named, and one by number. */
export const GRANTS = 'grants';

/** What no grant reaches: a person's judgment (VAN-2010, VAN-3164), or an agent widening its own reach. */
export const KEPT: readonly string[] = ['approve work, accept a proposal, or grant an exception', 'answer a question', 'grant a delegation or an act, or mint a token', 'put an item into now'];

export const isGrantAct = (a: string): a is GrantAct => (GRANT_ACTS as readonly string[]).includes(a);
