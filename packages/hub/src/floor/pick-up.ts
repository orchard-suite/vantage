/**
 * Pick it back up (VANW-2152): a run let go of work before it finished,
 * and its person sends that same conversation back to it. The hub wakes
 * the session as it wakes one whose wait ended (ORC-1021): one `woke`
 * event on the first item it left names the run and its seat, and the
 * listener on that machine resumes the conversation in the app it ran in,
 * with every item it left named in the words it hears. The conversation
 * keeps all it knew, so nothing is explained again.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { itemTransaction } from '../tracking/feed.ts';
import { append, stateById } from '../tracking/store.ts';
import { actorOf } from '../tracking/write.ts';
import { kindById } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { noteWake, targetOf, unwakeable } from '../tracking/wake-outcome.ts';
import { WAKE_HOLD_MINUTES, type Seat } from '../tracking/wake-shape.ts';
import { WAKE_HELD } from '../tracking/wake-hold.ts';
import { hubNamed } from '../auth/principal.ts';
import type { FloorRun } from './read.ts';

/** Whether the run's person can send it back to work from its page, and why not when they cannot. */
export type PickUp = { readonly can: true; readonly machine: string; readonly sent: boolean } | { readonly can: false; readonly why: string };

export interface SeatRow {
  readonly user_id: string | null;
  readonly agent_id: string | null;
  readonly seat: Seat | null;
}

export const seatOf = (db: Db, orgId: string, id: string): Promise<SeatRow | undefined> => maybe<SeatRow>(db, 'select user_id, agent_id, seat from runs where org_id = $1 and id = $2', [orgId, id]);

/** Why no wake reaches this run's conversation, or none when a listener on its machine can resume it. */
export async function unreachable(db: Db, orgId: string, id: string, r: SeatRow): Promise<string | undefined> {
  return unseated(id, r) ?? unwakeable(db, orgId, r.user_id!, r.seat ?? undefined);
}

/** Why there is no conversation to resume, wherever it ran. */
function unseated(id: string, r: SeatRow): string | undefined {
  if (hubNamed(id)) return 'these calls named no conversation';
  if (!r.user_id || !r.agent_id) return 'no person started it';
  return targetOf(r.seat ?? undefined) ? undefined : 'its session left no conversation the hub can reopen';
}

/** Why this run's conversation cannot be resumed, in the words its page says it. */
async function unresumable(db: Db, orgId: string, id: string, r: SeatRow): Promise<string | undefined> {
  const none = unseated(id, r);
  if (none) return none;
  const why = await unwakeable(db, orgId, r.user_id!, r.seat ?? undefined);
  return why ? `${why}, so nothing there can reopen its conversation` : undefined;
}

/** What the run's page offers its reader: only the run's own person sends their own session back, and only while it left work. */
export async function pickUpOf(db: Db, p: Principal, f: FloorRun): Promise<PickUp | null> {
  if (f.state !== 'stopped' || !f.left.length) return null;
  const r = await seatOf(db, p.orgId, f.id);
  if (!r || r.user_id !== p.userId) return null;
  const why = await unresumable(db, p.orgId, f.id, r);
  if (why) return { can: false, why };
  return { can: true, machine: r.seat!.machine!, sent: await sent(db, p.orgId, f.id, f.left[0]!.key) };
}

/** It was sent back already and its machine has not reopened it yet: the wake on the item it left still holds it for the run. */
async function sent(db: Db, orgId: string, run: string, key: string): Promise<boolean> {
  return !!(await maybe(db, `select 1 as x from items i where i.org_id = $1 and i.key = $2 and i.resume_run = $3 and ${WAKE_HELD}`, [orgId, key, run]));
}

/** What the resumed conversation hears: each item it left, and to go on. */
export function pickUpWords(left: readonly { readonly key: string; readonly title: string }[]): string {
  const named = left.map((l) => `${l.key} (${l.title})`).join(', ');
  return `Vantage: your person asked you to pick this work back up. You stopped before you finished ${named}. Claim each again, read where it stands, and go on where you stopped.`;
}

/** Sends a stopped run's own conversation back to the work it left. Answers the items it names and the machine that resumes it. */
export async function pickUp(ctx: AppContext, p: Principal, f: FloorRun): Promise<{ readonly items: readonly string[]; readonly machine: string }> {
  if (p.module || p.agent) throw forbidden('a person sends their run back to work; an agent or an app never does');
  const r = await seatOf(ctx.db, p.orgId, f.id);
  if (!r) throw new HttpError(404, `no agent run ${f.id}`);
  if (r.user_id !== p.userId) throw forbidden(`only the person run ${f.id} acted for sends it back to work`);
  if (f.state !== 'stopped' || !f.left.length) throw badRequest(`run ${f.id} left no unfinished work that nobody took since`);
  const why = await unresumable(ctx.db, p.orgId, f.id, r);
  if (why) throw badRequest(`run ${f.id} cannot be picked back up: ${why}. Press Start on each item it left`);
  const seat = r.seat!;
  const lead = f.left[0]!;
  const until = new Date(Date.now() + WAKE_HOLD_MINUTES * 60_000).toISOString();
  await itemTransaction(ctx.db, async (tx) => {
    const row = await maybe<{ id: string }>(tx, 'select id from items where org_id = $1 and key = $2', [p.orgId, lead.key]);
    const s = row ? await stateById(tx, row.id, true) : undefined;
    if (!s) throw new HttpError(404, `no item ${lead.key}`);
    const kind = await kindById(tx, s.kindId);
    if (!kind) throw new HttpError(404, `no kind for ${lead.key}`);
    const members = await membersOf(tx, p.orgId, kind.definition);
    const session = seat.session ?? f.id;
    await append(tx, {
      orgId: p.orgId,
      itemId: s.id,
      before: s,
      data: { type: 'woke', run: f.id, agentId: r.agent_id!, userId: r.user_id!, session, seat, until, words: pickUpWords(f.left) },
      actor: actorOf(p),
      key: undefined,
      answer: `${lead.key}: its person sent the run that left it back to work`,
      named: (x) => namedBy(kind.definition, x, members),
    });
    await noteWake(tx, { orgId: p.orgId, itemId: s.id, key: s.key, run: f.id, userId: r.user_id!, seat, until });
  });
  ctx.log.info('run.pick-up', { run: f.id, items: f.left.length, machine: seat.machine, app: seat.app });
  return { items: f.left.map((l) => l.key), machine: seat.machine! };
}
