/**
 * The acts a person may grant their agents once. Each is an act the hub
 * otherwise refuses to every agent call, though it needs only the
 * person's hands: what to do is settled, and the person would press the
 * button themselves. The person still holds the role the act needs; a
 * grant lends their agents the hands, never a role they lack.
 *
 * What needs a person's judgment stays theirs, and no grant reaches it:
 * the acts KEPT lists, each with why.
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
};

/** Where the grants are named, and one by number. */
export const GRANTS = 'grants';

/** What no grant reaches, and why: a person's judgment, or an agent widening its own reach. */
export const KEPT: readonly { readonly act: string; readonly why: string }[] = [
  { act: 'approve work, accept a proposal, or grant an exception', why: 'each is a judgment, and VAN-2010 keeps it with people' },
  { act: 'apply a reorganization that changes addresses', why: 'VAN-3045 keeps applying it with a person' },
  { act: 'answer a question', why: 'an answer is the person\'s own word' },
  { act: 'grant a delegation or an act, or mint a token', why: 'an agent never widens its own reach' },
  { act: 'put an item into now', why: 'it goes in on its owner\'s yes (VAN-3164)' },
];

export const isGrantAct = (a: string): a is GrantAct => (GRANT_ACTS as readonly string[]).includes(a);
