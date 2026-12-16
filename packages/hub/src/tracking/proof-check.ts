/**
 * Proof passes the check (VAN-3135). Where a space checks built work by
 * proof, the hub makes the move out of the check itself, once every line
 * of the item's Done when is ticked with its evidence, every commit that
 * names it has landed, and their pipeline is green where the program has
 * one: a release carries the commit, or a pipeline passed verify for it.
 * A verified landing proves every commit it landed (`verified_landings`),
 * so a commit a merge brought in is green with the merge. A repository the hub has seen no release of ships on landing, so its
 * landed commit is enough. Nobody presses it. It does so on every kind
 * that draws the check, the root's review too (VAN-3152); an item with no
 * Done when passes on the word of whoever asked for the check.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { allMet, criteriaOf } from './criteria.ts';
import type { KindDef } from './kinds.ts';
import { hasDeliveryPath } from './delivery.ts';
import type { ItemState } from './state.ts';
import { levelOf, stepsIn } from './steps.ts';
import type { CommitProof, ReleaseProof, VerifiedProof } from './commit-target.ts';

/** The proof the check reads: the item's commits, and what carried them. */
export interface CheckProof {
  readonly commits: readonly CommitProof[];
  readonly releases: readonly ReleaseProof[];
  readonly verified: readonly VerifiedProof[];
}

/** The check move out of where the item stands, when its kind draws one there. */
export const checkMoveFrom = (def: KindDef, state: string): KindDef['moves'][number] | undefined => def.moves.find((m) => m.from === state && m.step === 'check');

/** The commits whose pipeline is not green yet: no release carries them and no pipeline passed verify for them or for the landing that brought them, in a repository that releases. */
export async function notGreen(db: Db, orgId: string, p: CheckProof): Promise<CommitProof[]> {
  const out: CommitProof[] = [];
  const releases = new Map<string, boolean>();
  for (const c of p.commits) {
    const same = (x: { repository: string; sha: string }): boolean => x.repository === c.repository && x.sha === c.sha;
    if (p.releases.some(same) || p.verified.some(same)) continue;
    if (await maybe(db, 'select 1 as x from verified_landings where org_id = $1 and repository = $2 and sha = $3', [orgId, c.repository, c.sha])) continue;
    if (!releases.has(c.repository)) releases.set(c.repository, !!(await maybe(db, "select 1 as x from item_links l join item_rows i on i.id = l.item_id where i.org_id = $1 and l.rel = 'proof' and l.target like $2 limit 1", [orgId, `release:${c.repository}@%`])));
    if (releases.get(c.repository)) out.push(c);
  }
  return out;
}

/**
 * The move proof makes out of the check for this item now, or nothing:
 * its state has a check move, its space checks by proof, every line of its
 * Done when is ticked, and every commit is green.
 */
export async function proofPass(db: Db, orgId: string, def: KindDef, s: ItemState, p: CheckProof): Promise<KindDef['moves'][number] | undefined> {
  const move = checkMoveFrom(def, s.state);
  if (!move) return undefined;
  if (levelOf('check', def.steps, (await stepsIn(db, [s.workspaceId])).get(s.workspaceId)) !== 'proof') return undefined;
  const body = s.bodyId ? ((await maybe<{ text: string }>(db, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '') : '';
  const lines = criteriaOf(body, s.ticks);
  // With no Done when there is nothing to check on a kind with no delivery path: the word of whoever moved it to the check stands, graded attested. One made or brought in there waits, and on a delivery path the plan needed a Done when, so one with none waits too.
  if (lines.length ? !allMet(lines) : s.enteredFrom === null || hasDeliveryPath(def)) return undefined;
  return (await notGreen(db, orgId, p)).length ? undefined : move;
}
