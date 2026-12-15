/**
 * A kind's delivery path (VAN-3059). A state that names evidence is a
 * stage: an item stands at the furthest stage whose evidence carries every
 * commit that names it, reached by the kind's proof moves from where it
 * stands. A state with no proof move out to a stage is a gate, where a
 * person approves or sends the item back; the walk stops there, unless
 * an approval a holder of the gate's role gave in a pipeline run that
 * carries every commit meets it (VAN-3171 point 5), or the work is live
 * with every line met (VAN-3184). A sent
 * back or reopened item moves again once evidence carries every commit and
 * one of them landed after it came back. Only the readers in `evidence.ts`
 * know a kind of evidence.
 */
import type { LifecycleState, StepLevel } from '@vantage/model';
import { openAtCheck } from './steps.ts';
import { attests } from './gate.ts';
import { classOf, stateOf, takesBack, type KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import type { CommitProof } from './commit-target.ts';
import { stageReached, type CarrierProof, type EvidenceContext } from './evidence.ts';

/** Whether the kind draws a delivery path: a state of it names evidence. */
export function hasDeliveryPath(def: Pick<KindDef, 'states'>): boolean {
  return def.states.some((s) => !!s.evidence?.length);
}

/** The state that waits on proof once the work is reported done: where the kind's report done move leads. */
export function waitingState(def: KindDef): string | undefined {
  return def.moves.find((m) => attests(def, m))?.to;
}

/**
 * The move that says an item's work is done, from a state (VAN-3128): the
 * kind's report done move, a finish into a done state, or the move that
 * asks for an independent check. Never a proof move, never the check, and
 * never one only a person given a role other than the worker's may make.
 */
export function finishMove(def: KindDef, from: string, check: StepLevel<'check'> = 'proof'): KindDef['moves'][number] | undefined {
  return def.moves.find((m) => {
    // On a free lifecycle, only a move open at the space's check level (VAN-3154).
    if (!openAtCheck(def, m, check)) return false;
    // Never the check itself: proof passes it where its space says, and a checker elsewhere (VAN-3135).
    if (m.from !== from || (m.who ?? []).includes('proof') || m.independent || m.step === 'check') return false;
    if (attests(def, m)) return true;
    if (!(m.who ?? ['author']).some((w) => w === 'holder' || w === 'author')) return false;
    return classOf(def, m.to) === 'done' || def.moves.some((x) => x.from === m.to && (x.independent || x.step === 'check'));
  });
}

/** One step of the walk: the stage reached, and when its evidence carried the last commit; through a gate, who approved it in the pipeline; past steps nobody took, their labels (VAN-3184). */
export interface Step {
  readonly to: string;
  readonly at: string;
  readonly approvedBy?: readonly string[];
  readonly skipped?: readonly string[];
}

const isStage = (s: LifecycleState | undefined): s is LifecycleState & { evidence: NonNullable<LifecycleState['evidence']> } => !!s?.evidence?.length;

/** The stages the evidence carries the item through from a state, in order; empty at a gate or where nothing carries it further. */
export function walk(def: KindDef, from: string, commits: readonly CommitProof[], proof: CarrierProof, ctx: EvidenceContext): Step[] {
  const steps: Step[] = [];
  const seen = new Set([from]);
  let at = from;
  for (;;) {
    const next = def.moves
      .filter((m) => m.from === at && (m.who ?? []).includes('proof') && !seen.has(m.to))
      .map((m) => stateOf(def, m.to))
      .filter(isStage)
      .flatMap((s) => {
        const when = stageReached(s.evidence, commits, proof, ctx);
        return when ? [{ to: s.id, at: when }] : [];
      })[0] ?? gatePassed(def, at, commits, proof, ctx, seen);
    if (!next) return steps;
    steps.push(next);
    seen.add(next.to);
    at = next.to;
  }
}

/**
 * The gate a pipeline approval passes from a state (VAN-3171 point 5): an
 * approval move forward whose role a person holds who approved a run that
 * carried each commit. Placed when the last commit's first such approval
 * was given.
 */
function gatePassed(def: KindDef, from: string, commits: readonly CommitProof[], proof: CarrierProof, ctx: EvidenceContext, seen: ReadonlySet<string>): Step | undefined {
  const gate = ctx.gate;
  if (!gate || !commits.length) return undefined;
  for (const m of def.moves.filter((x) => x.from === from && x.approval && !takesBack(def, x) && !seen.has(x.to))) {
    let newest = '';
    const by = new Set<string>();
    for (const c of commits) {
      const met = proof.deployments
        .filter((d) => d.repository === c.repository && d.sha === c.sha)
        .flatMap((d) => gate.approvedBy(d).filter((a) => gate.mayApprove(m, a.user)))
        .sort((a, b) => a.at.localeCompare(b.at))[0];
      if (!met) {
        newest = '';
        break;
      }
      by.add(met.by);
      if (met.at > newest) newest = met.at;
    }
    if (newest) return { to: m.to, at: newest, approvedBy: [...by].sort() };
  }
  return undefined;
}

/**
 * Whether a state lies past the work on the path: the waiting state, a
 * stage, a done state, or one an approval leads to, but never a state a
 * report done move leaves (where the work itself is done).
 */
export function pastTheWork(def: KindDef, state: string): boolean {
  if (def.moves.some((m) => m.from === state && attests(def, m))) return false;
  return state === waitingState(def) || isStage(stateOf(def, state)) || classOf(def, state) === 'done' || def.moves.some((m) => m.to === state && m.approval);
}

/** Whether a stage's evidence still carries every commit, so an item standing there stays. */
export function stillCarried(def: KindDef, state: string, commits: readonly CommitProof[], proof: CarrierProof, ctx: EvidenceContext): boolean {
  const s = stateOf(def, state);
  return !isStage(s) || stageReached(s.evidence, commits, proof, ctx) !== undefined;
}

/**
 * The moves the delivery path makes for an item now, each with its time.
 * From the waiting state, a stage, or a state an approval led to, the walk
 * goes on. An item sent back or reopened into the work moves on its own
 * only once a commit landed after it came back and evidence carries every
 * commit past the waiting state. Anywhere else the path makes no move.
 */
export function deliverySteps(def: KindDef, item: Pick<ItemState, 'state' | 'stateSince' | 'enteredFrom'>, commits: readonly CommitProof[], proof: CarrierProof, ctx: EvidenceContext): Step[] {
  if (!commits.length) return [];
  const waiting = waitingState(def);
  if (pastTheWork(def, item.state)) return walk(def, item.state, commits, proof, ctx);
  const back = item.enteredFrom !== null && pastTheWork(def, item.enteredFrom);
  if (!waiting || !back || !commits.some((c) => new Date(c.at).getTime() > new Date(item.stateSince).getTime())) return [];
  if (!def.moves.some((m) => m.from === item.state && m.to === waiting)) return [];
  const on = walk(def, waiting, commits, proof, ctx);
  if (!on.length) return [];
  return [{ to: waiting, at: on[0]!.at }, ...on];
}

/**
 * Work live in production is done, whatever steps it skipped (VAN-3184):
 * from an open state, the done stage whose evidence carries every commit,
 * with the person's steps on the way there that nobody took. The caller
 * checks that every line of the item's Done when is met.
 */
export function liveStep(def: KindDef, from: string, commits: readonly CommitProof[], proof: CarrierProof, ctx: EvidenceContext): Step | undefined {
  if (classOf(def, from) === 'done' || classOf(def, from) === 'parked') return undefined;
  for (const s of def.states.filter((x) => x.class === 'done' && isStage(x))) {
    const at = stageReached(s.evidence!, commits, proof, ctx);
    if (at) return { to: s.id, at, skipped: skippedOnTheWay(def, from, s.id) };
  }
  return undefined;
}

/** The labels of the moves on the shortest way forward from one state to another that a person makes: an owner's, an approval, or a step. */
function skippedOnTheWay(def: KindDef, from: string, to: string): string[] {
  const forward = def.moves.filter((m) => !takesBack(def, m) && classOf(def, m.to) !== 'parked');
  const seen = new Set([from]);
  let frontier: { at: string; via: KindDef['moves'][number][] }[] = [{ at: from, via: [] }];
  while (frontier.length) {
    const next: typeof frontier = [];
    for (const f of frontier) {
      for (const m of forward.filter((x) => x.from === f.at && !seen.has(x.to))) {
        const via = [...f.via, m];
        if (m.to === to) return via.filter((x) => !(x.who ?? []).includes('proof') && (x.approval || x.step || x.independent || (x.who ?? []).includes('owner'))).map((x) => x.label ?? `to ${x.to}`);
        seen.add(m.to);
        next.push({ at: m.to, via });
      }
    }
    frontier = next;
  }
  return [];
}
