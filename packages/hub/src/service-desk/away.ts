/**
 * Who is away from a desk, until when, and who covers (VAN-3223): what its
 * manager, or the one who is away, said. Their tickets stay theirs, so
 * nothing has to move back. While they are away whoever covers has those
 * tickets among their own, and where the desk's Playbook sends them back to
 * the desk, they stand with nobody until someone takes them.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { handsOf } from './hand.ts';
import { desksOf, works } from './roster.ts';

export interface Away {
  readonly workspaceId: string;
  readonly userId: string;
  readonly starts: string;
  /** The first day they work again. */
  readonly back: string;
  readonly cover: string | null;
}

const FIELDS = `workspace_id as "workspaceId", user_id as "userId", to_char(starts, 'YYYY-MM-DD') as starts, to_char(back, 'YYYY-MM-DD') as back, cover_id as cover`;

/** Everyone who is away from these desks on a day. */
export const awayOn = (db: Db, workspaceIds: readonly string[], day: string = dayOf()): Promise<Away[]> =>
  db.query<Away>(`select ${FIELDS} from desk_away where workspace_id = any($1::text[]) and starts <= $2::date and back > $2::date`, [[...workspaceIds], day]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** The longest someone is away in one go. */
const MOST_DAYS = 366;

export interface AwayInput {
  readonly desk: string;
  /** Their address; the caller when left out. */
  readonly who?: string | undefined;
  /** The first day they work again; null when they are back. */
  readonly back: string | null;
  /** The first day they are away; today when left out. */
  readonly starts?: string | undefined;
  /** Who covers, by address. */
  readonly cover?: string | null | undefined;
}

/** Every time someone was away from these desks since a day, over or not. */
export const awaySince = (db: Db, workspaceIds: readonly string[], day: string): Promise<Away[]> =>
  db.query<Away>(`select ${FIELDS} from desk_away where workspace_id = any($1::text[]) and back > $2::date`, [[...workspaceIds], day]);

/** Ends a time away today, and takes one to come back. What is over stays. */
async function cut(tx: Db, userId: string, workspaceIds: readonly string[]): Promise<void> {
  const today = dayOf();
  await tx.query('delete from desk_away where user_id = $1 and workspace_id = any($2::text[]) and starts >= $3::date', [userId, [...workspaceIds], today]);
  await tx.query('update desk_away set back = $3::date where user_id = $1 and workspace_id = any($2::text[]) and back > $3::date', [userId, [...workspaceIds], today]);
}

/** Keeps that someone is away, or back. It holds on every desk they work that the caller may say it for, and whoever covers does so on the desks they work too. */
export async function setAway(ctx: AppContext, p: Principal, by: string, input: AwayInput): Promise<void> {
  const mine = (await desksOf(ctx.db, p)).filter(works);
  const here = mine.find((d) => d.slug === input.desk);
  if (!here) throw forbidden(`you do not work the desk of ${input.desk}`);
  const at = (who: string) => (h: { readonly email: string }): boolean => h.email.toLowerCase() === who.toLowerCase();
  const hands = new Map(await Promise.all(mine.map(async (d) => [d.id, await handsOf(ctx.db, d.id)] as const)));
  const who = input.who === undefined ? hands.get(here.id)!.find((h) => h.id === p.userId) : hands.get(here.id)!.find(at(input.who));
  if (!who) throw new HttpError(404, `${input.who ?? 'you'} does not work the desk of ${here.slug}`);
  const own = who.id === p.userId;
  if (!own && here.standing !== 'manager') throw forbidden(`only whoever runs the desk of ${here.slug} says that someone else is away`);
  const on = mine.filter((d) => (own || d.standing === 'manager') && hands.get(d.id)!.some((h) => h.id === who.id));
  if (input.back === null) {
    await ctx.db.transaction((tx) => cut(tx, who.id, on.map((d) => d.id)));
    return;
  }
  const starts = input.starts ?? dayOf();
  const days = [starts, input.back].map((d) => (DAY.test(d) ? Date.parse(`${d}T00:00:00Z`) : NaN));
  if (days.some((d) => !Number.isFinite(d))) throw badRequest('a day is YYYY-MM-DD');
  if (days[1]! <= days[0]! || input.back <= dayOf()) throw badRequest('the day they are back comes after the day they leave, and after today');
  if (days[1]! - days[0]! > MOST_DAYS * 86_400_000) throw badRequest('nobody is away for more than a year at once');
  const cover = input.cover ? hands.get(here.id)!.find(at(input.cover)) : undefined;
  if (input.cover && !cover) throw new HttpError(404, `${input.cover} does not work the desk of ${here.slug}, so they cannot cover it`);
  if (cover?.id === who.id) throw badRequest('someone else covers while they are away');
  await ctx.db.transaction(async (tx) => {
    await cut(tx, who.id, on.map((d) => d.id));
    for (const d of on)
      await tx.query(
        `insert into desk_away (workspace_id, user_id, org_id, starts, back, cover_id, by) values ($1, $2, $3, $4::date, $5::date, $6, $7)
         on conflict (workspace_id, user_id, starts) do update set back = excluded.back, cover_id = excluded.cover_id, by = excluded.by, at = now()`,
        [d.id, who.id, p.orgId, starts, input.back, cover && hands.get(d.id)!.some((h) => h.id === cover.id) ? cover.id : null, by],
      );
  });
}
