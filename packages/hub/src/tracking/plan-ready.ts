/**
 * Whether an item's plan is ready, and the work its step asks for
 * (VAN-5043). A plan is ready when the move that approves it would find
 * every need it names met: on the shipped agentic base, a Done when list,
 * a size, no open unknown it waits on, and a fix that goes against no line
 * of its program (VAN-3151). The hub works it out on each
 * read, from the same needs the gate checks, so the page, the item's text,
 * and the refusal never disagree. Nobody sets it.
 *
 * A step whose work is a person's names its Sprout button on its state
 * (`sprout`, with the guide topic that says how): the button opens Sprout
 * on the item with that step's job and the move that ends it.
 */
import type { LifecycleMove } from '@vantage/model';
import { saysAgent } from '../auth/agents-shown.ts';
import type { AppContext } from '../context.ts';
import type { Ground } from './ground.ts';
import { groundOf } from './ground.ts';
import { weighed } from './gate.ts';
import { people } from './item-turn.ts';
import type { KindDef } from './kinds.ts';
import { classOf, rootOf, stateOf } from './kinds.ts';
import type { ItemState } from './state.ts';

/** A plan as an item read says it: ready, or what it lacks, each in a few plain words. */
export interface PlanReady {
  readonly ready: boolean;
  readonly missing: readonly string[];
  /** The state the plan's approval moves it to. */
  readonly to: string;
  /** Who last wrote the plan: the person, or the agent and the person it acts for. */
  readonly by?: string;
  /** The person who wrote it or whose agent did, by address, to send it back to. */
  readonly writer?: string;
}

/** The move that approves the plan out of a state: the plan step, else an approval into a state not yet started. */
export function planMove(def: KindDef, from: string): LifecycleMove | undefined {
  const out = def.moves.filter((m) => m.from === from && classOf(def, m.to) !== 'parked');
  return out.find((m) => m.step === 'plan') ?? out.find((m) => m.approval === true && classOf(def, m.to) === 'not-started');
}

/** What one need lacks, as a person reads it; needs a mover gives with the move (a note, a revision) are never a plan's. */
function lacks(n: string, item: ItemState, ground: Ground): string | null {
  if (n === 'criteria') return ground.criteria > 0 ? null : 'a Done when list';
  if (n === 'answered') return ground.unknowns.length === 0 ? null : `an answer to ${ground.unknowns.join(', ')}`;
  // Weighed and it fits; unweighed, only a plan asked from inside the team is ready (VAN-3151).
  if (n === 'aligned') return ground.alignment ? (ground.alignment.verdict === 'fits' ? null : "its owner's ruling on the line its fix goes against") : ground.outside ? "its fix weighed against the program's lines" : null;
  if (n === 'owner') return item.owner ? null : 'an owner';
  if (n === 'scope') return item.scope ? null : 'an area';
  if (n.startsWith('label:')) return item.labels[n.slice(6)] !== undefined ? null : `a ${n.slice(6)}`;
  if (n.startsWith('link:')) return item.links.some((l) => l.rel === n.slice(5)) ? null : `a ${n.slice(5)} link`;
  return null;
}

/** Whether the plan of an item standing where its plan is approved is ready; undefined anywhere else. */
export function planReady(def: KindDef, item: ItemState, ground: Ground): PlanReady | undefined {
  const move = planMove(def, item.state);
  if (!move) return undefined;
  const missing = weighed(def, move, item).flatMap((need) => {
    const any = need.split('|');
    const gaps = any.map((n) => lacks(n, item, ground));
    // A need met by any one of its choices lacks nothing; one only the mover can give is no gap of the plan's.
    if (gaps.some((g) => g === null)) return [];
    return [gaps.join(' or ')];
  });
  return { ready: missing.length === 0, missing, to: move.to };
}

/** Who wrote an item's body last, as its history names them. */
async function writerOf(ctx: AppContext, item: Pick<ItemState, 'id' | 'orgId'>): Promise<{ readonly by: string; readonly writer: string } | undefined> {
  const [row] = await ctx.dbRead.query<{ actor_id: string | null; agent_id: string | null; run: string | null }>(
    `select actor_id, agent_id, run from item_events where item_id = $1 and (type = 'created' or (type = 'changed' and data ? 'bodyId')) and data ->> 'bodyId' is not null order by position desc limit 1`,
    [item.id],
  );
  if (!row?.actor_id) return undefined;
  const person = (await people(ctx, [row.actor_id])).get(row.actor_id) ?? 'a person';
  if (!row.agent_id) return { by: person, writer: person };
  // Its person is named either way: whose plan it is reads the same to every reader.
  return { by: await saysAgent(ctx.dbRead, item.orgId, { agent: row.agent_id, run: row.run, user: row.actor_id }, undefined), writer: person };
}

/** The plan of an item where its plan is approved, read with who wrote it; undefined anywhere else. */
export async function planOfItem(ctx: AppContext, def: KindDef, item: ItemState): Promise<PlanReady | undefined> {
  if (!planMove(def, item.state)) return undefined;
  const [ground, by] = await Promise.all([groundOf(ctx, item), writerOf(ctx, item)]);
  const plan = planReady(def, item, ground)!;
  return by ? { ...plan, ...by } : plan;
}

/** A plan's line for an item's text: ready, or what it lacks. */
export const planLine = (p: PlanReady): string => (p.ready ? 'ready' : `not ready: it needs ${listed(p.missing)}`);

/** Words joined as a person says them: a, b, and c. */
export function listed(words: readonly string[]): string {
  if (words.length < 2) return words.join('');
  return `${words.slice(0, -1).join(', ')}${words.length > 2 ? ',' : ''} and ${words.at(-1)}`;
}

/** The work a step asks of a person, done with Sprout: its button, what the step asks, its guide, and the move that ends it. */
export interface StepJob {
  readonly state: string;
  readonly step: string;
  readonly button: string;
  readonly asks?: string;
  readonly guide?: string;
  /** How this program does the step, as the kind says it for Sprout (VAN-5043 point 7). */
  readonly instructions?: string;
  /** The move on out of the step: the plan's approval, or the first move on. */
  readonly ends?: { readonly to: string; readonly label: string; readonly text: string };
  /** The step decides whether the work is taken on at all: its moves are the person's own press, and Sprout only talks (VAN-5084). */
  readonly talks?: true;
}

/** Whether a state is where its kind's work is taken on or dropped: its first state, not yet started. A plan's draft takes no work on: it is filled (VAN-3211). */
export const takesOn = (def: KindDef, state: string): boolean => rootOf(def) !== 'plan' && def.states[0]?.id === state && def.states[0].class === 'not-started';

/** The Sprout work of the step an item stands in, where that step's work is a person's. */
export function stepJob(def: KindDef, state: string): StepJob | undefined {
  const s = stateOf(def, state);
  if (!s?.sprout) return undefined;
  const onward = def.moves.filter((m) => m.from === state && classOf(def, m.to) !== 'parked' && !(m.who ?? []).includes('proof'));
  // A person ends the step: a move that sends the item to a job is not theirs to end it with.
  const on = planMove(def, state) ?? onward.find((m) => !m.job) ?? onward[0];
  const to = on ? stateOf(def, on.to) : undefined;
  return {
    state,
    step: s.text,
    button: s.sprout,
    ...(s.description ? { asks: s.description } : {}),
    ...(s.guide ? { guide: s.guide } : {}),
    ...(def.stepRules?.[state] ? { instructions: def.stepRules[state] } : {}),
    ...(on ? { ends: { to: on.to, label: on.label ?? on.to, text: to?.text ?? on.to } } : {}),
    ...(takesOn(def, state) ? { talks: true as const } : {}),
  };
}
