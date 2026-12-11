/**
 * A suggested ruling on a record (VAN-3158): what someone who may author
 * its workspace, most often an agent that may not rule, picks for its
 * ruler, accept or decline, with a note that carries the analysis. It
 * changes nothing on the record, so any ruling policy allows it. It stands
 * while the record waits as it did when it was made: a new revision, a
 * ruling, or a newer suggestion ends it. The ruler's card shows it filled
 * in (`desk/stage.ts`).
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { personLabels } from '../auth/people.ts';
import { agentLabels } from '../auth/agents.ts';
import { audit } from '../audit.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, HttpError } from '../http.ts';
import { headRevision } from './approvals.ts';
import { waits } from './authority.ts';
import { refOf, type PlacedRow } from './repo.ts';
import { requireDecision } from './read.ts';
import { whoOf } from './write.ts';
import type { RulingSuggestion } from './types.ts';

/** The note a suggestion carries: its analysis and its pick, as an item's suggested note is (VAN-3134). */
export const NOTE_MAX = 4000;

export type Ruling = RulingSuggestion['ruling'];

type Waiting = Pick<PlacedRow, 'id' | 'status' | 'promotion' | 'revision'>;

/** What the record waits on now: a suggestion made on another basis no longer stands. */
async function basisOf(db: Db, row: Waiting): Promise<string> {
  return sha256(JSON.stringify([row.status, await headRevision(db, row.id), row.revision ?? null, row.promotion ?? null]));
}

/** The ruling a move names: accept, or declined (decline). */
export function rulingOf(move: string): Ruling {
  const m = move.trim().toLowerCase();
  if (m === 'accept' || m === 'accepted') return 'accept';
  if (m === 'decline' || m === 'declined') return 'decline';
  throw badRequest(`a suggested ruling is accept or declined, not ${move}`);
}

/** Puts a suggested ruling on a waiting record. Changes nothing on the record. */
export async function suggestRuling(ctx: AppContext, p: Principal, ref: string, input: { readonly ruling: Ruling; readonly note: string }): Promise<string> {
  const { row } = await requireDecision(ctx, p, ref, 'author');
  const at = refOf(row);
  if (!waits(row)) throw new HttpError(409, `${at} is ${row.status} and waits on no ruling; a suggestion is for a record whose proposal, revision, or move waits`);
  const note = input.note.trim();
  if (!note) throw badRequest(`a suggested ruling says why: note, the analysis and the pick, at most ${NOTE_MAX} characters`);
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a suggested ruling's note is at most ${NOTE_MAX} characters`));
  await ctx.db.query(
    `insert into decision_suggestions (decision_id, org_id, basis, ruling, note, user_id, agent, at) values ($1, $2, $3, $4, $5, $6, $7, now())
     on conflict (decision_id) do update set basis = excluded.basis, ruling = excluded.ruling, note = excluded.note, user_id = excluded.user_id, agent = excluded.agent, at = excluded.at`,
    [row.id, p.orgId, await basisOf(ctx.db, row), input.ruling, note, p.userId, p.agent?.id ?? null],
  );
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'decision.suggest', surface: p.surface, target: `decision:${row.id}`, details: { ref: at, ruling: input.ruling } });
  ctx.log.info('decision.suggested', { id: row.id, ref: at, ruling: input.ruling, agent: p.agent?.id ?? null });
  return `suggested ${input.ruling === 'accept' ? 'accepting' : 'declining'} ${at}; it changes nothing, and its rulers see it filled in until the record is ruled or revised`;
}

/** The suggested ruling that stands on each record, by record id: one made on what the record waits on now. */
export async function suggestionsOf(db: Db, rows: readonly Waiting[]): Promise<Map<string, RulingSuggestion>> {
  const out = new Map<string, RulingSuggestion>();
  const waiting = rows.filter(waits);
  if (!waiting.length) return out;
  const found = await db.query<{ decision_id: string; basis: string; ruling: Ruling; note: string; user_id: string | null; agent: string | null; at: Date }>('select decision_id, basis, ruling, note, user_id, agent, at from decision_suggestions where decision_id = any($1::text[])', [waiting.map((r) => r.id)]);
  if (!found.length) return out;
  const agents = await agentLabels(db, found.flatMap((s) => (s.agent ? [s.agent] : [])));
  const people = await personLabels(db, found.flatMap((s) => (s.user_id && !s.agent ? [s.user_id] : [])));
  for (const s of found) {
    const row = waiting.find((r) => r.id === s.decision_id)!;
    if (s.basis !== (await basisOf(db, row))) continue;
    const by = s.agent ? (agents.get(s.agent) ?? 'an agent') : s.user_id ? (people.get(s.user_id) ?? 'someone') : 'someone';
    out.set(s.decision_id, { ruling: s.ruling, note: s.note, by, at: new Date(s.at).toISOString() });
  }
  return out;
}

/** The suggested ruling that stands on one record, when one does. */
export async function suggestionOf(db: Db, row: Waiting): Promise<RulingSuggestion | undefined> {
  return (await suggestionsOf(db, [row])).get(row.id);
}
