/**
 * A challenge to a record (VAN-0015): an agent that sees a better way than
 * a record says so on the record. It is a conflict that names one record
 * (VAN-3072): the passage of its Decision, the better way as the pick, and
 * the evidence. It is read, picked, and ruled like any conflict between
 * records. Its rulers change the record, or rule that it stands and say
 * why, and the same challenge is then not raised again.
 */
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import { dayOf } from '../day.ts';
import { refOf, type PlacedRow } from '../decisions/repo.ts';
import type { ConflictPassage, ConflictPick, ConflictRow } from '../standards/repo.ts';
import { swapsOf } from './swaps.ts';
import { once } from '../load/loader.ts';

/** A conflict that names one record is a challenge to it. */
export const isChallenge = (c: Pick<ConflictRow, 'kind' | 'lines'>): boolean => c.kind === 'records' && c.lines.length === 1;

/** Words as two passages are compared: marks and spacing aside. */
export const squash = (s: string): string => s.replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Refuses a challenge that quotes anything but the record's Decision, or that names no better way. */
export function checkChallenge(row: PlacedRow, passages: readonly ConflictPassage[], pick: ConflictPick): void {
  const ref = refOf(row);
  for (const p of passages) {
    if (squash(row.decision).includes(squash(p.quote))) continue;
    throw badRequest(`a challenge quotes the Decision of ${ref}, the part that binds: "${p.quote.slice(0, 80)}" is not in it (guide#challenging-a-record)`);
  }
  if (pick.way === 'none') throw badRequest(`a challenge to ${ref} names the better way: pick.way amend, with old (the passage) and new (what it should say), or blend, with by: the proposed record that replaces it (guide#challenging-a-record)`);
  const out = pick.way === 'amend' ? swapsOf(pick).find((x) => !row.decision.includes(x.old)) : undefined;
  if (out) throw badRequest(`each passage the better way replaces is in the Decision of ${ref}, word for word: "${out.old.slice(0, 80)}" is not`);
}

/** Whether two sets of passages challenge the same words: one quote holds the other. */
const overlap = (a: readonly ConflictPassage[], b: readonly ConflictPassage[]): boolean => a.some((x) => b.some((y) => squash(x.quote).includes(squash(y.quote)) || squash(y.quote).includes(squash(x.quote))));

/**
 * Refuses a challenge to words of a record that an open challenge already holds, or that its rulers ruled stand.
 * The refusal of a ruled one carries the ruling, so the agent that raised it again reads why it stands.
 */
export async function refuseRepeat(tx: Db, orgId: string, row: PlacedRow, passages: readonly ConflictPassage[]): Promise<void> {
  const prior = await tx.query<ConflictRow>("select * from standard_conflicts where org_id = $1 and kind = 'records' and pair = $2 and state in ('open', 'dismissed') order by number desc", [orgId, row.id]);
  const same = prior.find((c) => overlap(c.passages ?? [], passages));
  if (!same) return;
  const ref = refOf(row);
  if (same.state === 'open') throw badRequest(`conflicts/${same.number} already challenges those words of ${ref}; read it, and patch its pick if your way is better`);
  throw badRequest(`conflicts/${same.number} challenged those words of ${ref}, and ${same.ruled_by ?? 'its ruler'} ruled that the record stands${same.ruled_at ? ` on ${dayOf(same.ruled_at)}` : ''}: ${same.note ?? ''}. The same challenge is not raised again; work to the record`);
}

/** One open challenge as a record shows it. */
export interface OpenChallenge {
  readonly number: number;
  /** The passage of the Decision it challenges. */
  readonly quote: string;
  /** The better way: the words that would replace the passage, or the record that would replace this one, by id. */
  readonly better: { readonly words: string } | { readonly by: string };
  /** How many passages of the record the better way changes, when more than this one. */
  readonly changes?: number;
  /** Why this way is better, as its filer said. */
  readonly reason: string;
  readonly declined: boolean;
  readonly filed: string;
}

/** The open challenges to each record, oldest first, by record id. */
export async function openChallenges(db: Db, orgId: string, ids: readonly string[]): Promise<Map<string, OpenChallenge[]>> {
  const out = new Map<string, OpenChallenge[]>();
  if (!ids.length) return out;
  const rows = await once(`open-challenges\n${orgId}\n${[...ids].sort().join(',')}`, ['standard_conflicts'], () => db.query<ConflictRow>("select * from standard_conflicts where org_id = $1 and kind = 'records' and state = 'open' and pair = any($2::text[]) order by number", [orgId, [...ids]]));
  for (const c of rows) {
    const pick = c.pick;
    if (!isChallenge(c) || !pick) continue;
    const one: OpenChallenge = {
      number: c.number,
      quote: c.passages?.[0]?.quote ?? pick.old ?? '',
      better: pick.by ? { by: pick.by } : { words: pick.new ?? '' },
      ...(pick.more?.length ? { changes: pick.more.length + 1 } : {}),
      reason: pick.reason,
      declined: c.ruling === 'declined',
      filed: dayOf(c.filed_at),
    };
    out.set(c.lines[0]!, [...(out.get(c.lines[0]!) ?? []), one]);
  }
  return out;
}
