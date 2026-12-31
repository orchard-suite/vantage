/**
 * What moved under an approved item, as one mark of the versions it was
 * read at (VAN-3111). The card that shows the changes hands it out, and the
 * verdict given there hands it back, so a yes to what a person read is
 * never a yes to a change they did not see. A standard is marked by the
 * rules themselves: an edition that says nothing new moves no mark.
 */
import { createHash } from 'node:crypto';
import type { Db } from '../db/db.ts';
import { editionOf } from '../standards/repo.ts';
import type { StandardLine } from '../standards/model.ts';
import type { PinnedStandard } from './footing.ts';
import type { Moved } from './footing-read.ts';

/** One rule that is not what it was: as it was, as it is, or both. */
export interface RuleChange {
  readonly was?: StandardLine;
  readonly now?: StandardLine;
  /** It is still a rule somewhere, and an open conflict holds it back here. */
  readonly held?: true;
}

export interface RuleChanges {
  readonly changes: readonly RuleChange[];
  /** How many rules a first edition brought, when the item was approved before any was published. */
  readonly first?: number;
}

/** What a rule asks of its reader: its words, how strictly, and of whom. */
const asks = (l: StandardLine): string => [l.position.line, l.position.binding, ...[...l.position.binds].sort()].join('\n');

/** What the rules of a scope say now that they did not say at the pinned edition: reworded ones first, then new ones, then those that no longer bind. */
export async function rulesSince(db: Db, orgId: string, pinned: PinnedStandard, version: number): Promise<RuleChanges> {
  const [then, latest] = await Promise.all([pinned.v ? editionOf(db, orgId, pinned.scope, pinned.v) : undefined, editionOf(db, orgId, pinned.scope, version)]);
  const inForce = (lines: readonly StandardLine[] | undefined): Map<string, StandardLine> => new Map((lines ?? []).filter((l) => l.held === undefined).map((l) => [l.record, l]));
  const now = inForce(latest?.body.lines);
  if (!then) return { changes: [], first: now.size };
  const was = inForce(then.body.lines);
  const changed: RuleChange[] = [];
  const added: RuleChange[] = [];
  for (const [id, l] of now) {
    const old = was.get(id);
    if (!old) added.push({ now: l });
    else if (asks(old) !== asks(l)) changed.push({ was: old, now: l });
  }
  const held = new Set((latest?.body.lines ?? []).filter((l) => l.held !== undefined).map((l) => l.record));
  const gone = [...was].filter(([id]) => !now.has(id)).map(([id, l]): RuleChange => ({ was: l, ...(held.has(id) ? { held: true as const } : {}) }));
  return { changes: [...changed, ...added, ...gone] };
}

/** The version a moved thing has now: a record's substance, an item's body, a box's hash, a standard's edition, a release. */
export function versionOf(m: Pick<Moved, 'now'>): string {
  const n = m.now;
  return String(n.records?.[0]?.v ?? n.items?.[0]?.v ?? n.boxes?.[0]?.v ?? n.standard?.v ?? n.shipped?.[0] ?? '');
}

/** The mark of all that moved, as its reader sees it now. */
export async function markOf(db: Db, orgId: string, pinned: PinnedStandard | null, moved: readonly Moved[]): Promise<string> {
  const parts = await Promise.all(
    moved.map(async (m) => {
      if (!m.now.standard || !pinned) return `${m.name} ${versionOf(m)}`;
      const r = await rulesSince(db, orgId, pinned, m.now.standard.v);
      return `standard ${pinned.scope} ${r.first ?? ''} ${r.changes.map((c) => `${(c.now ?? c.was)!.record} ${c.now ? asks(c.now) : 'gone'}`).join('\n')}`;
    }),
  );
  return createHash('sha256').update(parts.sort().join('\n')).digest('hex').slice(0, 16);
}
