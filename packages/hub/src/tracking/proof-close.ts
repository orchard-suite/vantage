/**
 * Finished work closes on its proof, from any open state (VAN-3212),
 * where proof is the check (VAN-3135): a space that set a second agent or
 * a person to check built work keeps that check. An item of a work kind whose every Done when line is ticked with its
 * evidence, and that names its proof, is done whatever steps it skipped:
 * its holder, its owner, or an author in its space moves it to a done
 * state with a note, though its lifecycle draws no move there. The move
 * is graded attested, says it closed on its proof, and names the steps
 * on the way that nobody took; the hub raises its grade once its proof
 * is all done (VAN-3079).
 */
import type { BaseKind, LifecycleMove } from '@vantage/model';
import { classOf, rootOf, takesBack, type KindDef } from './kinds.ts';
import type { ItemState } from './state.ts';
import type { ShapedMove } from './steps.ts';

/** The kinds whose items are built work, closed by their Done when and their proof. */
const WORK: ReadonlySet<BaseKind> = new Set(['agentic-work', 'people-work', 'hybrid-work', 'work-item', 'roadmap-item', 'delivery-expedited', 'delivery-gated']);

/** Whether a kind's items are built work: what a request becomes or joins. */
export const isWork = (def: KindDef): boolean => WORK.has(rootOf(def) as BaseKind);

/** How the move reads. */
export const CLOSE_LABEL = 'done on its proof';

/** The move that closes finished work on its proof, with the steps it skipped. */
export type ProofClose = ShapedMove & { readonly onProof: { readonly skipped: readonly string[] } };

export const isProofClose = (m: LifecycleMove): m is ProofClose => 'onProof' in m;

/**
 * The move that closes an item on its proof into `to`, or nothing: `to`
 * is a done state of a work kind, and the item stands open. What it
 * needs, the gate checks: a note, a Done when with every line ticked, and
 * proof linked.
 */
export function closeOnProof(def: KindDef, item: Pick<ItemState, 'state' | 'class'>, to: string): ProofClose | undefined {
  const root = rootOf(def);
  if (!root || !WORK.has(root) || classOf(def, to) !== 'done') return undefined;
  if (item.class !== 'not-started' && item.class !== 'in-progress') return undefined;
  return { from: item.state, to, label: CLOSE_LABEL, who: ['holder', 'owner', 'author'], needs: ['note', 'criteria', 'ticked', 'proof'], onProof: { skipped: skippedOnTheWay(def, item.state, to) } };
}

/** The labels of the moves on the shortest way forward from one state to another that a person makes: an owner's, an approval, or a step. */
export function skippedOnTheWay(def: KindDef, from: string, to: string): string[] {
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
