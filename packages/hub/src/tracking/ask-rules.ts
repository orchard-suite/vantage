/**
 * What may wait on a person: one table of standing rules, read by every
 * turn (turn.ts) and by the pass that settles what they refuse
 * (ask-settle.ts). A person is asked only a ruling, a choice between two
 * top answers, or a step only they can do (VAN-3186 point 3); the hub never
 * guesses a question from an item's state, and started work goes on until
 * it is finished (VAN-3188). A card a rule refuses is never a person's
 * turn, on any hub, from the release that carries the rule. The pass
 * writes what a refusal needs written and tells each person once, as
 * news on their Inbox with the way back.
 *
 * A change to what may wait on a person is a change to this table (VAN-3198): a new
 * rule, or a rule's test with a new `since`. Nothing else is written for
 * it; the pass clears the cards it refuses on the hub's next start.
 */
import { parse } from 'yaml';
import { rootOf, type KindDef } from './kinds.ts';
import { HUB_SETTLES } from '../insights/detector.ts';
import type { ItemState } from './state.ts';

/** Why the hub named the item's owner when nothing else moves it: the guesses a rule may refuse (VAN-3188 point 2). */
export type Guess = 'go' | 'plan' | 'rest' | 'review';

/** A turn as a rule reads it, before the fold names its mover. */
export interface RuledTurn {
  readonly whose: 'holder' | 'person' | 'waits' | 'agents' | 'proof' | 'owner' | 'orphan' | 'desk';
  readonly text: string;
  readonly person?: { readonly as: 'owner' | 'answerer' | 'approver'; readonly who: ItemState['owner'] };
  readonly guess?: Guess;
  readonly plan?: true;
}

/** What a rule reads of an item besides its turn. */
export interface AskInput {
  readonly item: ItemState;
  readonly def: Pick<KindDef, 'base' | 'root'>;
  /** Its owner by name, as the card says it. */
  readonly owner: string;
  /** Its body, read only for a proposal an agent filed (bodyNeeded). */
  readonly body?: string;
}

/** What the hub does on the item when it settles a card a rule refuses; none when the new turn alone settles it. */
export type Settle = 'delegate' | 'apply';

export interface AskRule {
  readonly id: string;
  /** The record whose owner's words the rule holds to. */
  readonly record: string;
  /** When the rule took its present form: only a card that stood before it is told as news, once. */
  readonly since: string;
  /** What the person reads: why the card left their Inbox. */
  readonly why: string;
  /** How the person goes back, in a sentence. */
  readonly back: string;
  /** Whether the rule refuses this turn. */
  refuses(t: RuledTurn, i: AskInput): boolean;
  /** Whose turn it is instead. */
  instead(t: RuledTurn, i: AskInput): RuledTurn;
  readonly settle?: Settle;
}

const started = (item: ItemState): boolean => item.class === 'in-progress' || (item.class === 'not-started' && item.began !== null);

/** The changes a proposal does only to file and size work: an agent's to make alone (VAN-3186 point 2). A move into a plan is never one: a person fills a plan (VAN-3211). */
const FILING = new Set(['label', 'order', 'link']);
/** One change of a proposal as the rules read it. */
export interface ProposalDoes {
  /** It is part of a plan read again, which its person answers whole on the plan's page (VAN-3211). */
  readonly refresh?: true;
  readonly do: string;
  readonly to?: unknown;
  /** A `link` change takes a wait away: what it held may start, so it is its person's to accept (VAN-3200). */
  readonly frees?: true;
}
const files = (c: ProposalDoes): boolean => !c.refresh && FILING.has(c.do) && !c.frees;

/** What each change of a proposal's block does; none when the block does not read. */
export function proposalDoes(body: string): ProposalDoes[] | undefined {
  const m = /```proposal[^\n]*\n([\s\S]*?)\n```/.exec(body);
  if (!m) return undefined;
  try {
    const block = parse(m[1]!) as { changes?: unknown; refresh?: unknown } | null;
    const changes = block?.changes;
    return Array.isArray(changes) && changes.length ? changes.map((c) => ({ ...change(c as Record<string, unknown>), ...(block?.refresh ? { refresh: true as const } : {}) })) : undefined;
  } catch {
    return undefined;
  }
}

const change = (c: Readonly<Record<string, unknown>>): ProposalDoes => ({ do: String(c['do']), to: c['to'], ...(c['do'] === 'link' && c['rel'] === 'waits-on' && c['remove'] === true ? { frees: true as const } : {}) });

/** Whether a turn needs the item's body for the rules: a proposal an agent filed. */
export const bodyNeeded = (item: ItemState, def: Pick<KindDef, 'base' | 'root'>): boolean => rootOf(def) === 'proposal' && item.askerAgent !== null && item.class === 'not-started';

/** When the rules below took their present form. */
const DEC_16 = '2026-12-17T01:00:00.000Z';
const DEC_18 = '2026-12-19T05:00:00.000Z';
const DEC_27 = '2026-12-27T06:00:00.000Z';
/** When a finished plan began to ask for its review. */
const REVIEWS = '2026-12-28T15:00:00.000Z';

/** Whether a finished plan asks its owner for a review: it ran, somebody answers for it, and it finished since reviews began (VAN-3211). */
export const asksReview = (plan: Pick<ItemState, 'class' | 'began' | 'owner' | 'stateSince'>): boolean => plan.class === 'done' && plan.began !== null && plan.owner !== null && plan.stateSince >= REVIEWS;

export const ASK_RULES: readonly AskRule[] = [
  {
    id: 'order-asks-nothing',
    record: 'VAN-3188',
    since: DEC_16,
    why: 'Work you started never asks you to hold or stop it. It goes on until it is done, and a step only you can do is a card of its own.',
    back: 'Pause it any time on its page.',
    refuses: (t) => t.guess === 'go',
    instead: () => ({ whose: 'waits', text: 'the steps it waits on, each a card of its own' }),
  },
  {
    id: 'started-goes-on',
    record: 'VAN-3188',
    since: DEC_16,
    why: 'Started work goes on until it is finished, so the hub no longer asks you to carry it on. A goal goes on by the work toward it.',
    back: 'To take it back, hold it back from agents on its page.',
    refuses: (t, i) => t.guess === 'rest' && started(i.item) && !i.item.heldBack && rootOf(i.def) !== 'follow-up',
    instead: (_t, i) =>
      rootOf(i.def) === 'goal'
        ? { whose: 'waits', text: 'the work toward it and its measures: a goal goes on until it is met' }
        : { whose: 'agents', text: `the agents acting for ${i.owner}, to carry it on: started work goes on until it is finished (VAN-3188)` },
    settle: 'delegate',
  },
  {
    id: 'plan-is-an-agents',
    record: 'VAN-3186',
    since: DEC_16,
    why: 'A design is approved by the agent that starts the work, never by you, unless the space has a person approve designs.',
    back: 'Start it, or hand it to agents, from its page.',
    refuses: (t) => t.guess === 'plan',
    instead: (_t, i) =>
      started(i.item)
        ? { whose: 'agents', text: `the agents acting for ${i.owner}, to approve its design: the agent that works it approves it (VAN-3186)`, plan: true }
        : { whose: 'owner', text: `${i.owner}, to start it or hand it to agents: the agent that starts it approves its design (VAN-3186)`, person: { as: 'owner', who: i.item.owner } },
  },
  {
    id: 'agent-files-alone',
    record: 'VAN-3186',
    since: DEC_16,
    why: 'An agent files, sizes, places, and links work alone, so the hub applied its proposal for you.',
    back: 'Each change is on its item; change one back there.',
    refuses: (_t, i) => bodyNeeded(i.item, i.def) && i.body !== undefined && (proposalDoes(i.body)?.every(files) ?? false),
    instead: () => ({ whose: 'proof', text: 'the hub, which applies a proposal an agent filed to file, size, or place work (VAN-3186)' }),
    settle: 'apply',
  },
  {
    id: 'follow-up-owed-to-you',
    record: 'VAN-3188',
    since: DEC_16,
    why: 'Someone else owes this follow-up, so it waits on them, not on you. It comes back to you on its due date.',
    back: 'Mark it done on its page when it comes.',
    refuses: (t, i) => t.guess === 'rest' && rootOf(i.def) === 'follow-up' && i.item.labels['way'] === 'waiting',
    instead: (_t, i) => ({ whose: 'waits', text: `${typeof i.item.labels['who'] === 'string' && i.item.labels['who'] ? i.item.labels['who'] : 'the person it names'}, who owes it; it comes back on its due date` }),
  },
  {
    id: 'undated-draft-asks-nothing',
    record: 'VAN-3211',
    since: DEC_27,
    why: 'A draft plan with no start day waits until you want it, so it no longer asks you to start it. One with a start day asks when that day comes.',
    back: 'Start it any time from Plans in Orchestrate, or give it a start day there.',
    refuses: (t, i) => t.guess === 'rest' && rootOf(i.def) === 'plan' && i.item.class === 'not-started' && !i.item.labels['start'],
    instead: (_t, i) => ({ whose: 'waits', text: `nothing yet: it is a draft with no start day, and ${i.owner} starts it when they want it` }),
  },
  {
    id: 'review-asks-what-ran',
    record: 'VAN-3211',
    since: REVIEWS,
    why: 'Only a plan that ran asks you to review it, and one asks once: when it finishes.',
    back: 'Open the plan from Plans in Orchestrate: what shipped in it is there.',
    refuses: (t, i) => t.guess === 'review' && !asksReview(i.item),
    instead: () => ({ whose: 'proof', text: 'nobody: it closed with nothing to review' }),
  },
  {
    id: 'old-words-are-the-hubs',
    record: 'VAN-3205',
    since: DEC_18,
    why: 'An old word or an old link in a record is no longer yours to fix. Vantage rewrites the record itself, or keeps the words where they are right.',
    back: 'Open the record: its history shows each change, with the edit that puts the old words back.',
    refuses: (_t, i) => rootOf(i.def) === 'insight' && HUB_SETTLES.has(String(i.item.labels['detector'] ?? '')),
    instead: () => ({ whose: 'proof', text: 'the hub, which fixes an old word or an old link in a record itself, or keeps it (VAN-3205)' }),
  },
];

/** The rule a turn breaks, and whose turn it is by the rules; the turn as it stands when none refuses it. */
export function ruled(t: RuledTurn, i: AskInput, rules: readonly AskRule[] = ASK_RULES): { readonly turn: RuledTurn; readonly rule?: AskRule } {
  const rule = rules.find((r) => r.refuses(t, i));
  return rule ? { turn: rule.instead(t, i), rule } : { turn: t };
}

/** A rule by its id. */
export const ruleById = (id: string): AskRule | undefined => ASK_RULES.find((r) => r.id === id);
