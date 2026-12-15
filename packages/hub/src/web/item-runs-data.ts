/**
 * What an item's page shows of the agents that work it (VAN-3065, VAN-5017,
 * ORC-0060): the run working it now as the Floor reads it, its rounds as
 * runtimes reported them, the question it waits on, the templates its owner
 * may hand it to, and what the delegation lets its agent do alone.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import { floorRuns, type FloorRun } from '../floor/read.ts';
import { roundsOf, type Round } from '../tracking/item-runs.ts';
import type { AskCard, QuestionCard } from '../tracking/questions.ts';
import { approvalCards } from '../desk/approval-card.ts';
import { questionOf } from '../desk/stage.ts';
import { offerFor, type Offer } from '../catalog/templates.ts';
import { ACT_WORDS, POLICY_ACTS, covering } from '../tracking/standing.ts';
import { agentLabels } from '../auth/agents.ts';
import { people } from '../tracking/read.ts';
import type { LiveRun } from '../tracking/state.ts';

/** An item's runs as its page reads them: its rounds, the live run, and the question it waits on. */
export interface RunsPanel {
  /** The item's API, `/api/v1/items/<key>`. */
  readonly api: string;
  readonly rounds: readonly Round[];
  readonly total: number;
  readonly live: LiveRun | null;
  /** Whether the reader writes the item: notes and acts are theirs to make. */
  readonly author: boolean;
  /** The question the item waits on, when the newest move asked one. */
  readonly question?: QuestionCard | undefined;
  /** The approvals that wait on the reader, each a card (VAN-0014 point 11); they lead the page, before any question. */
  readonly approvals?: readonly AskCard[] | undefined;
  /** The states those cards move the item to: the page offers these moves on the cards alone. */
  readonly decides?: readonly string[] | undefined;
}

/** What an item's delegation lets its agent do: alone, never, and the rest it asks first. */
export interface DelegationBox {
  readonly by: string;
  readonly agent: string;
  /** The standing delegation that sets its acts, for its editor; absent when none covers the item. */
  readonly href?: string;
  readonly may: readonly string[];
  readonly mayNot: readonly string[];
}

export interface ItemAgents {
  readonly runs: RunsPanel;
  /** The run working it now, or stopped on it, as the Floor reads it. */
  readonly floor?: FloorRun;
  readonly offer?: Offer;
  readonly delegation?: DelegationBox;
}

/** The delegation in words: who handed it to which agent, and the acts the agent's standing delegation over it opens and shuts. */
async function delegationOf(ctx: AppContext, f: Found): Promise<DelegationBox | undefined> {
  const d = f.item.delegate;
  if (!d?.agentId) return undefined;
  const [names, agents, standing] = await Promise.all([people(ctx, [d.by]), agentLabels(ctx.db, [d.agentId]), covering(ctx.db, d.agentId, f.item)]);
  const s = standing[0];
  const base = { by: names.get(d.by) ?? 'a person', agent: agents.get(d.agentId) ?? 'an agent' };
  if (!s) return { ...base, may: [], mayNot: [] };
  return { ...base, href: `/agents/${encodeURIComponent(d.agentId)}/delegations/${s.number}`, may: s.policy.map((a) => ACT_WORDS[a]), mayNot: POLICY_ACTS.filter((a) => s.never.includes(a)).map((a) => ACT_WORDS[a]) };
}

/** Everything the item page shows of its agents, read for the reader. */
export async function itemAgents(ctx: AppContext, p: Principal, f: Found, author: boolean): Promise<ItemAgents> {
  const question = f.item.questions.length ? (await questionOf(ctx, p, f)).card : undefined;
  const approvals = await approvalCards(ctx, p, f);
  const [rounds, floor, offer, delegation] = await Promise.all([
    roundsOf(ctx, f),
    floorRuns(ctx, p, { item: f.item.id, limit: 5 }),
    offerFor(ctx, p, f.item),
    delegationOf(ctx, f),
  ]);
  const working = floor.find((r) => r.state === 'working' && r.item?.key === f.item.key) ?? floor.find((r) => r.state === 'stopped' && r.item?.key === f.item.key);
  return {
    runs: { api: `/api/v1/items/${encodeURIComponent(f.item.key)}`, rounds: rounds.rounds, total: rounds.total, live: f.item.live, author, ...(question ? { question } : {}), ...(approvals.cards.length ? { approvals: approvals.cards, decides: approvals.decides } : {}) },
    ...(working ? { floor: working } : {}),
    ...(offer ? { offer } : {}),
    ...(delegation ? { delegation } : {}),
  };
}
