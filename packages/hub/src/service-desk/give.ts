/**
 * A manager gives out what a desk owes (VAN-5108): a ticket or a missed
 * call goes to someone who works the desk, or back to the desk, where
 * anyone may take it. A ticket keeps who has it in its own history. A call
 * is the catalog's, so only whom it was given to is kept here, for as long
 * as it can be owed.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { OWED_MS } from '../day/sources/calls.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findItemById, requireAuthor } from '../tracking/access.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { ownership } from '../tracking/ownership.ts';
import { isRequest } from '../tracking/risk.ts';
import { commit } from '../tracking/write.ts';
import { handsOf } from './hand.ts';
import { desksOf } from './roster.ts';

export const CALL = 'call:';

/** Whom each of these desks' calls was given to, by the catalog's key. */
export const callsGiven = async (db: Db, workspaceIds: readonly string[]): Promise<ReadonlyMap<string, string>> => new Map((await db.query<{ call: string; user_id: string }>('select call, user_id from desk_calls_given where workspace_id = any($1::text[])', [[...workspaceIds]])).map((r) => [r.call, r.user_id]));

export interface Gift {
  /** A row of the queue, by its id: a ticket, or `call:<key>`. */
  readonly id: string;
  /** Who has it from now on, by address; null gives it back to the desk. */
  readonly to: string | null;
}

/** Gives each of these out, and answers how many changed hands. */
export async function giveOut(ctx: AppContext, p: Principal, by: string, slug: string, gifts: readonly Gift[]): Promise<{ readonly given: number }> {
  const desk = (await desksOf(ctx.db, p)).find((d) => d.slug === slug);
  if (desk?.standing !== 'manager') throw forbidden(`only whoever runs the desk of ${slug} gives its tickets out; anyone on it may hand on a ticket with a line of why`);
  const hands = await handsOf(ctx.db, desk.id);
  const to = gifts.map((g) => {
    const who = g.to === null ? null : hands.find((h) => h.email.toLowerCase() === g.to!.toLowerCase());
    if (who === undefined) throw new HttpError(404, `${g.to} does not work the desk of ${slug}`);
    return { id: g.id, who };
  });
  let given = 0;
  for (const { id, who } of to) {
    if (id.startsWith(CALL)) {
      const call = id.slice(CALL.length);
      await ctx.db.transaction(async (tx) => {
        await tx.query("delete from desk_calls_given where workspace_id = $1 and (call = $2 or at < now() - $3 * interval '1 millisecond')", [desk.id, call, OWED_MS]);
        if (who) await tx.query('insert into desk_calls_given (workspace_id, call, org_id, user_id, by) values ($1, $2, $3, $4, $5)', [desk.id, call, p.orgId, who.id, by]);
      });
      given++;
      continue;
    }
    const f = await findItemById(ctx, p, id);
    requireAuthor(f);
    if (!isRequest(f.kind.definition) || f.item.workspaceId !== desk.id) throw badRequest(`${f.item.key} is no ticket of the desk of ${slug}`);
    const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
    await commit({ ctx, p, key: undefined }, id, async (_tx, before) => {
      const s = before!;
      const { events } = ownership(s, who && { kind: 'user', id: who.id }, undefined, undefined);
      if (events.length) given++;
      return { events, line: events.length ? `${s.key} is with ${who ? who.name : 'the desk'} now` : `unchanged: ${s.key}`, key: s.key, named: (x) => namedBy(f.kind.definition, x, members) };
    });
  }
  return { given };
}
