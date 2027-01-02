/**
 * What an item's page shows of the agents that work it (VAN-3065, VAN-5017,
 * ORC-0060): the run working it now as the Floor reads it, its rounds as
 * runtimes reported them, the question it waits on, and what the
 * delegation lets its agent do alone.
 */
import { wholeHistory } from './item-timeline.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import type { LaneRun } from '@vantage/layout';
import type { Stretch } from '@vantage/layout/folded-lane';
import { stretchesOf } from '../sprout/stretches.ts';
import { floorRuns, type FloorRun } from '../floor/read.ts';
import { laneRunOf, withBusy } from '../floor/lane.ts';
import { roundsOf, type Round } from '../tracking/item-runs.ts';
import type { AskCard, QuestionCard } from '../tracking/questions.ts';
import { approvalCards } from '../desk/approval-card.ts';
import { questionsOf } from '../desk/stage.ts';
import { isRequest } from '../tracking/risk.ts';
import { waitsOnAsker } from './item-desk.ts';
import { ACT_WORDS, POLICY_ACTS, covering } from '../tracking/standing.ts';
import { agentLabels } from '../auth/agents.ts';
import { agentSays } from '../auth/agent-shown.ts';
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
  /** The question the item waits on: the newest that asks the reader. */
  readonly question?: QuestionCard | undefined;
  /** The other open asks on it, a card each: every one holds the work, so the page shows them all. */
  readonly more?: readonly QuestionCard[] | undefined;
  /** The approvals that wait on the reader, each a card (VAN-0014 point 11); they lead the page, before any question. */
  readonly approvals?: readonly AskCard[] | undefined;
  /** The states those cards move the item to: the page offers these moves on the cards alone. */
  readonly decides?: readonly string[] | undefined;
  /** The runs that worked it, newest five, on the one lane of runs (VAN-5059 point 8), from the first of them to now. */
  readonly lane?: { readonly runs: readonly LaneRun[]; readonly from: string; readonly to: string } | undefined;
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
  readonly delegation?: DelegationBox;
  /** How the builder the hub runs for it worked, and what it waited on (sprout/stretches.ts). */
  readonly stretches?: readonly Stretch[];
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
  // What a request asks its asker is theirs to answer: the desk's card says that it waits (item-desk.ts).
  const theirs = isRequest(f.kind.definition) ? waitsOnAsker(f.item, p) : [];
  const questions = f.item.questions.filter((q) => !theirs.includes(q));
  const [question, ...more] = questions.length ? await questionsOf(ctx, p, { ...f, item: { ...f.item, questions } }) : [];
  const approvals = await approvalCards(ctx, p, f);
  const [rounds, floor, delegation, stretches] = await Promise.all([
    wholeHistory(ctx, f).then((history) => roundsOf(ctx, f, history ? { history } : {})),
    floorRuns(ctx, p, { item: f.item.id, limit: 5 }),
    delegationOf(ctx, f),
    stretchesOf(ctx, p, f),
  ]);
  const working = floor.find((r) => r.state === 'working' && r.item?.key === f.item.key) ?? floor.find((r) => r.state === 'stopped' && r.item?.key === f.item.key);
  const lane = await laneOf(ctx, p, floor);
  return {
    runs: { api: `/api/v1/items/${encodeURIComponent(f.item.key)}`, rounds: rounds.rounds, total: rounds.total, live: f.item.live, author, ...(question ? { question } : {}), ...(more.length ? { more } : {}), ...(approvals.cards.length ? { approvals: approvals.cards, decides: approvals.decides } : {}), ...(lane ? { lane } : {}) },
    ...(working ? { floor: working } : {}),
    ...(delegation ? { delegation } : {}),
    ...(stretches.length ? { stretches } : {}),
  };
}

/** The runs on the one lane, from the first to start to now, each by its agent and whose it is. */
async function laneOf(ctx: AppContext, p: Principal, floor: readonly FloorRun[], now: number = Date.now()): Promise<RunsPanel['lane']> {
  if (!floor.length) return undefined;
  const start = Math.min(...floor.map((r) => Date.parse(r.started)));
  const runs = floor.flatMap((r) => {
    const lane = laneRunOf(r, { start, end: now }, now);
    return lane ? [{ ...lane, title: agentSays(r.agent.shown, r.person.id === p.userId) }] : [];
  });
  return runs.length ? { runs: await withBusy(ctx.dbRead, floor.map((r) => r.person.id), runs, { start, end: now }), from: new Date(start).toISOString(), to: new Date(now).toISOString() } : undefined;
}
