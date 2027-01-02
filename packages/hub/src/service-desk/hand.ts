/**
 * Handing a ticket on (VAN-3094 point 9), always with a line of why: to
 * someone else who works its desk, or to another desk, where it becomes a
 * ticket of its own as any request sent on does (tracking/request-send-on.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { findItem, requireAuthor } from '../tracking/access.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { ownership } from '../tracking/ownership.ts';
import { placesToAsk } from '../tracking/request-door.ts';
import { isRequest } from '../tracking/risk.ts';
import { commit, put, repeat } from '../tracking/write.ts';
import { keepsDesk, rosters, type MyDesk, type Standing } from './roster.ts';

/** Someone who works a desk, by name. */
export interface DeskHand {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  /** When they came to the desk. */
  readonly since: Date;
}

/** Everyone who works a desk now, or only who runs it, themselves or through a team, by name. */
const onDesk = (db: Db, workspaceId: string, standings: readonly Standing[]): Promise<DeskHand[]> =>
  db.query<DeskHand>(
    `select u.id, u.email, coalesce(nullif(u.display_name, ''), u.email) as name, min(d.since) as since from users u
       join (select subject_id as user_id, created_at as since from desk_people where workspace_id = $1 and standing = any($2::text[]) and subject_kind = 'user'
             union all select m.user_id, greatest(d.created_at, m.created_at) from desk_people d join team_members m on m.team_id = d.subject_id where d.workspace_id = $1 and d.standing = any($2::text[]) and d.subject_kind = 'team') d on d.user_id = u.id
      where u.email is not null and u.disabled_at is null
      group by u.id, u.email, u.display_name order by name`,
    [workspaceId, [...standings]],
  );

export const handsOf = (db: Db, workspaceId: string): Promise<DeskHand[]> => onDesk(db, workspaceId, ['agent', 'manager']);

export const managersOf = async (db: Db, workspaceId: string): Promise<string[]> => (await onDesk(db, workspaceId, ['manager'])).map((h) => h.id);

/** The other desks a ticket of this one may go to, by name: the reader's own, and each that takes requests from them. */
export async function otherDesks(ctx: AppContext, p: Principal, mine: readonly MyDesk[], from: string): Promise<{ readonly slug: string; readonly name: string }[]> {
  const [all, open] = await Promise.all([rosters(ctx.dbRead, p.orgId), placesToAsk(ctx, p)]);
  const may = new Set([...open.map((x) => x.slug), ...mine.map((d) => d.slug)]);
  const desks = new Map(all.filter((r) => r.workspace_id !== from && may.has(r.slug)).map((r) => [r.slug, r.name]));
  return [...desks].map(([slug, name]) => ({ slug, name }));
}

/** Hands a ticket on; answers the key it has now and what happened. */
export async function handOn(ctx: AppContext, p: Principal, input: { readonly ticket: string; readonly to: string; readonly why: string }, key: string | undefined): Promise<{ readonly key: string; readonly line: string }> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, input.ticket);
  requireAuthor(f);
  if (!isRequest(f.kind.definition) || !(await keepsDesk(ctx.db, p.orgId, f.item.workspaceId))) throw badRequest(`${f.item.key} is no ticket of a service desk`);
  const { item } = f;
  if (!input.to.includes('@')) {
    if (!(await rosters(ctx.db, p.orgId)).some((r) => r.slug === input.to && r.workspace_id !== item.workspaceId)) throw new HttpError(404, `no other desk ${input.to}`);
    return put(ctx, p, { item: item.key, kind: input.to, why: input.why }, key);
  }
  const who = (await handsOf(ctx.db, item.workspaceId)).find((h) => h.email.toLowerCase() === input.to.toLowerCase());
  if (!who) throw new HttpError(404, `${input.to} does not work the desk of ${item.key}; its manager says who does`);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, item.id, async (_tx, before) => {
    const s = before!;
    const { events } = ownership(s, { kind: 'user', id: who.id }, undefined, undefined);
    return {
      // The reason stands in the log before the hand-over, so whoever is told of one reads the other.
      events: events.length ? [{ id: s.id, data: { type: 'noted', text: input.why } }, ...events] : [],
      line: events.length ? `${s.key} is with ${who.name} now` : `unchanged: ${who.name} has ${s.key} already`,
      key: s.key,
      named: (x) => namedBy(f.kind.definition, x, members),
    };
  });
}
