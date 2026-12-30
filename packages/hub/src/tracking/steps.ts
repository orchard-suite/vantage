/**
 * Who does each step of the work (VAN-3135, VAN-3134). A space sets a
 * level for a step, and a kind may set one too; the stricter holds, so a
 * kind built on one that adds a gate keeps it. Plan: the agent approves
 * it (in its person's session, or under a standing delegation), or a
 * person does. Check: proof passes built work, or a second agent that
 * never held it, or a person who did not work it. Triage reads the same
 * way: the triage job installed in the space, or a person. A move marked
 * `step:` is shaped here into the gates its level asks for, so the gate,
 * the Desk, and every notice read one move.
 */
import { STEP_LEVELS, STEPS, StepLevelsSchema, type JobAct, type LifecycleMove, type Step, type StepLevel, type StepLevels } from '@vantage/model';
import { workspaceById } from '../workspace-by-id.ts';
import type { Db } from '../db/db.ts';

/** Some steps' levels, as a space's settings or a kind's block names them. */
export type SomeLevels = { readonly [S in Step]?: StepLevel<S> | undefined };

/** The stricter of two levels of a step: the one later in its list. */
export function stricter<S extends Step>(step: S, a: StepLevel<S> | undefined, b: StepLevel<S> | undefined): StepLevel<S> | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  const order: readonly string[] = STEP_LEVELS[step];
  return order.indexOf(a) >= order.indexOf(b) ? a : b;
}

/** Layers of levels laid together, each step at the stricter; undefined when none names a step. */
export function laySteps(...layers: readonly (SomeLevels | undefined)[]): SomeLevels | undefined {
  const out: { -readonly [S in Step]?: StepLevel<S> } = {};
  for (const step of STEPS) {
    for (const l of layers) {
      const v = stricter(step, out[step] as never, l?.[step] as never);
      if (v !== undefined) (out as Record<Step, string>)[step] = v;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** A space's levels from its settings (`steps`); anything it does not say right is left to the default. */
export function spaceSteps(settings: unknown): SomeLevels | undefined {
  const raw = (settings as { steps?: unknown } | null)?.steps;
  const r = StepLevelsSchema.safeParse(raw);
  return r.success && Object.keys(r.data).length ? r.data : undefined;
}

/** The level a step stands at for an item: the stricter of its kind's and its space's, else the step's first level. */
export function levelOf<S extends Step>(step: S, kind: SomeLevels | undefined, space: SomeLevels | undefined): StepLevel<S> {
  return stricter(step, kind?.[step] as StepLevel<S> | undefined, space?.[step] as StepLevel<S> | undefined) ?? (STEP_LEVELS[step][0] as StepLevel<S>);
}

/** Every step's level for an item of this kind in this space. */
export function levelsOf(kind: SomeLevels | undefined, space: SomeLevels | undefined): StepLevels {
  return { plan: levelOf('plan', kind, space), check: levelOf('check', kind, space) };
}

/** A move as a kind holds it. */
export type KindMove = LifecycleMove & {
  /** On a kind whose proof only shows (VAN-3170): where a space checks at proof, people make this check. */
  readonly shown?: true;
};

/**
 * A move as its step's level shapes it. Outside a step, the move as drawn.
 * The check at proof is the hub's alone; at agent, a review only an agent
 * that never held the item makes; at person, a review for people. The
 * plan at agent is an approval a standing delegation's run may make too;
 * at person, an approval for people.
 */
export type ShapedMove = KindMove & {
  /** An approval a background run under a standing delegation may make (the plan at agent). */
  readonly byStanding?: true;
  /** A review only an agent makes, and never one that held the item (the check at agent). */
  readonly agentsOnly?: true;
};

export function shapeMove(m: KindMove, levels: StepLevels): ShapedMove {
  if (m.step === 'check') {
    const level = levels.check;
    if (level === 'proof' && m.shown) {
      const { step: _check, independent: _review, ...open } = m;
      return open;
    }
    if (level === 'proof') return { ...m, who: ['proof'] };
    if (level === 'agent') return { ...m, independent: true, agentsOnly: true };
    return { ...m, independent: true, people: true };
  }
  if (m.step === 'plan') return levels.plan === 'agent' ? { ...m, approval: true, byStanding: true } : { ...m, approval: true, people: true };
  return m;
}

/**
 * Whether a move is open at a check level on a free lifecycle (VAN-3154):
 * review there is opt-in. At proof no move goes into a state a check move
 * leaves, so that state is never shown; at agent or person, only the
 * check reaches the state it leads to. Every move of a lifecycle that is
 * not free is open.
 */
export function openAtCheck(def: { readonly free?: true; readonly moves: readonly LifecycleMove[] }, m: LifecycleMove, check: StepLevel<'check'>): boolean {
  if (!def.free) return true;
  const checks = def.moves.filter((x) => x.step === 'check');
  if (check === 'proof') return !checks.some((c) => c.from === m.to);
  return m.step === 'check' || !m.free || !checks.some((c) => c.to === m.to);
}

/** The states a free lifecycle shows at a check level: at proof, none a check move leaves (VAN-3154). */
export function shownStates<T extends { readonly id: string }>(def: { readonly free?: true; readonly moves: readonly LifecycleMove[]; readonly states: readonly T[] }, check: StepLevel<'check'>): T[] {
  if (!def.free || check !== 'proof') return [...def.states];
  const hidden = new Set(def.moves.filter((x) => x.step === 'check').map((c) => c.from));
  return def.states.filter((st) => !hidden.has(st.id));
}

/** What each level says, as a line of a space's profile reads it. */
const LEVEL_WORDS: { readonly [S in Step]: Readonly<Record<StepLevel<S>, string>> } = {
  plan: { agent: 'the agent, in its person\'s session or under a standing delegation', person: 'a person' },
  check: { proof: 'proof: every line ticked with evidence, the commits landed, the pipeline green', agent: 'a second agent that never held the item', person: 'a person who did not work it' },
};

/** Who checks built work at a level, as a line of a kind's outline reads it. */
export const checkedBy = (level: StepLevel<'check'>): string => `checked by: ${LEVEL_WORDS.check[level]}`;

/** Who does each step in a space, one line each, triage first: what a space's profile and its settings say. */
export function stepsText(levels: StepLevels, jobs: readonly JobAct[]): string[] {
  return [
    `triage: ${jobs.includes('triage') ? 'the triage agent installed here' : 'a person'}`,
    `plan approved by: ${LEVEL_WORDS.plan[levels.plan]}`,
    `checked by: ${LEVEL_WORDS.check[levels.check]}`,
  ];
}

/** The levels each of these spaces sets, by workspace id; a space that sets none is left out. */
export async function stepsIn(db: Db, workspaceIds: readonly string[]): Promise<Map<string, SomeLevels>> {
  // Each space comes from what its process holds, or is read once a request.
  const out = new Map<string, SomeLevels>();
  for (const w of await Promise.all([...new Set(workspaceIds)].map((id) => workspaceById(db, id)))) {
    const s = w && 'steps' in w.settings ? spaceSteps({ steps: w.settings['steps'] }) : undefined;
    if (w && s) out.set(w.id, s);
  }
  return out;
}
