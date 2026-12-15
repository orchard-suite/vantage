/**
 * The standing conversation a person names on their own machine for a
 * program (ORC-1025 point 1). The conversation names itself, in words its
 * person said to it; the hub keeps it for that person and that program,
 * and naming another replaces it. An order written in a browser for the
 * person's machine wakes it (order-check.ts) to open the worker, where the
 * hub cannot start that worker on a machine the person named as a host.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { checkScope } from './owner.ts';
import type { Seat } from './wake-shape.ts';
import { unwakeable } from './wake-outcome.ts';

/** A standing conversation: its run, and the seat its machine's listener resumes it by. */
export interface Standing {
  readonly run: string;
  readonly seat: Seat & { readonly machine: string };
}

/** The machine a standing conversation sits on, in words: the app and the machine. */
export const standingWords = (s: Standing): string => `${s.seat.app ? `${s.seat.app} on ` : ''}${s.seat.machine}`;

/** The conversation the calling run is names itself the person's standing one for a scope. Only a run on the person's own machine may. */
export async function nameStanding(db: Db, p: Principal, scope: string): Promise<string> {
  if (!p.run) throw badRequest('only a conversation on your machine names itself: it sends this from its own session, which the hub knows by its run');
  const id = await checkScope(db, p.orgId, scope.trim());
  const run = await maybe<{ seat: Seat | null; user_id: string | null }>(db, 'select seat, user_id from runs where org_id = $1 and id = $2', [p.orgId, p.run]);
  if (!run?.seat?.machine || run.user_id !== p.userId) throw badRequest("this run has no seat on your machine yet: the plugin's beat names it, so a conversation names itself once it has beaten");
  const before = await maybe<{ run_id: string }>(db, 'select run_id from standing_runs where org_id = $1 and user_id = $2 and scope_id = $3', [p.orgId, p.userId, id]);
  await db.query(
    `insert into standing_runs (org_id, user_id, scope_id, run_id) values ($1, $2, $3, $4)
       on conflict (org_id, user_id, scope_id) do update set run_id = excluded.run_id, named_at = now()`,
    [p.orgId, p.userId, id, p.run],
  );
  const s = standingWords({ run: p.run, seat: { ...run.seat, machine: run.seat.machine } });
  const why = await unwakeable(db, p.orgId, p.userId, run.seat);
  const wakes = why ? `an order you start in a browser cannot wake it yet: ${why}` : 'an order you start in a browser wakes it';
  return before && before.run_id !== p.run ? `this conversation (${s}) stands for ${id} now, in place of the one before; ${wakes}` : `this conversation (${s}) stands for ${id}; ${wakes}`;
}

/** The standing conversation a person named for a scope, while its run still sits on a machine; none when they named none. */
export async function standingFor(db: Db, orgId: string, userId: string, scope: string | null): Promise<Standing | undefined> {
  if (!scope) return undefined;
  const r = await maybe<{ run_id: string; seat: Seat | null }>(db, 'select s.run_id, r.seat from standing_runs s join runs r on r.org_id = s.org_id and r.id = s.run_id where s.org_id = $1 and s.user_id = $2 and s.scope_id = $3', [orgId, userId, scope]);
  return r?.seat?.machine ? { run: r.run_id, seat: { ...r.seat, machine: r.seat.machine } } : undefined;
}
