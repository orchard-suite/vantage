/**
 * What people said of Sprout's answers (VAN-5021 point 19): a thumb, one
 * reason when it was down, and a note they chose to send. A person changes
 * their mind on an answer as often as they like, and the day's counts
 * follow. An admin reads how many, why, and the notes, each with a team and
 * a day in place of a name; the answer itself is never shown.
 */
import { z } from 'zod';
import type { AppContext } from '../../context.ts';
import { randomId } from '../../crypto.ts';
import { dayOf } from '../../day.ts';
import { maybe, type Db } from '../../db/db.ts';
import { notFound } from '../../http.ts';
import { addCounts } from './fold.ts';
import { trialsOf } from './trials.ts';

export const RATED_WHY = ['wrong', 'unfinished', 'long', 'tool', 'other'] as const;
export type RatedWhy = (typeof RATED_WHY)[number];
export const RATED_WORDS: Readonly<Record<RatedWhy, string>> = { wrong: 'Wrong fact', unfinished: 'Did not finish', long: 'Too long', tool: 'Used the wrong tool', other: 'Something else' };

export const RatingSchema = z
  .object({
    turn: z.string().min(1).max(200),
    /** None takes the thumb away. */
    up: z.boolean().nullable(),
    why: z.enum(RATED_WHY).optional(),
    note: z.string().trim().min(1).max(600).optional(),
  })
  .strict();
export type Rating = z.output<typeof RatingSchema>;

interface Row {
  readonly up: boolean;
  readonly why: RatedWhy | null;
  readonly model: string | null;
  readonly at: Date;
}
const keysOf = (r: Pick<Row, 'up' | 'why' | 'model'>): [string, string][] => [['rated', r.up ? 'up' : `down|${r.why ?? 'other'}`], ...(r.model ? [['rated-model', `${r.model}|${r.up ? 'up' : 'down'}`] as [string, string]] : [])];

/** Keeps a person's word on one of their own answers, in place of what they said of it before. */
export async function rate(ctx: AppContext, o: { readonly orgId: string; readonly userId: string; readonly conversationId: string }, r: Rating): Promise<void> {
  const turn = await maybe<{ model: string }>(ctx.db, 'select model from sprout_turn_rows where conversation_id = $1 and turn = $2 and user_id = $3', [o.conversationId, r.turn, o.userId]);
  if (!turn) throw notFound('that answer');
  const trials = (await trialsOf(ctx.db, o.orgId, o.userId)).map((t) => t.id);
  await ctx.db.transaction(async (tx) => {
    const was = await maybe<Row>(tx, 'delete from sprout_ratings where conversation_id = $1 and turn = $2 returning up, why, model, at', [o.conversationId, r.turn]);
    const undo = was ? keysOf(was).map(([what, key]) => ({ org: o.orgId, day: dayOf(new Date(was.at)), what, key, n: -1, total: 0 })) : [];
    if (r.up === null) return addCounts(tx, undo);
    const now = { up: r.up, why: r.up ? null : (r.why ?? 'other'), model: turn.model || null };
    await tx.query('insert into sprout_ratings (id, org_id, conversation_id, turn, user_id, up, why, note, model, trials) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::text[])', [`rat_${randomId()}`, o.orgId, o.conversationId, r.turn, o.userId, now.up, now.why, r.note ?? null, now.model, trials]);
    await addCounts(tx, undo);
    await addCounts(tx, keysOf(now).map(([what, key]) => ({ org: o.orgId, day: dayOf(), what, key, n: 1, total: 0 })));
  });
}

/** What the person said of the answers of one of their conversations, by turn. */
export async function ratingsOf(db: Db, conversationId: string, userId: string): Promise<Readonly<Record<string, { readonly up: boolean; readonly why?: RatedWhy; readonly note?: string }>>> {
  const rows = await db.query<{ turn: string; up: boolean; why: RatedWhy | null; note: string | null }>('select turn, up, why, note from sprout_ratings where conversation_id = $1 and user_id = $2', [conversationId, userId]);
  return Object.fromEntries(rows.map((r) => [r.turn, { up: r.up, ...(r.why ? { why: r.why } : {}), ...(r.note ? { note: r.note } : {}) }]));
}

/** A note as an admin reads it: the words, the day, and a team big enough not to name anyone. */
export interface SentNote {
  readonly id: string;
  readonly note: string;
  readonly day: string;
  readonly team?: string;
}

/** The notes nobody has dealt with, newest first. `few` is the fewest people a team named beside one may hold. */
export async function sentNotes(db: Db, orgId: string, few: number): Promise<SentNote[]> {
  const rows = await db.query<{ id: string; note: string; at: Date; team: string | null }>(
    `select r.id, r.note, r.at, (select t.name from team_members m join teams t on t.id = m.team_id where m.user_id = r.user_id and (select count(*) from team_members x where x.team_id = t.id) >= $2 order by t.name limit 1) as team
       from sprout_ratings r where r.org_id = $1 and r.note is not null and r.done_at is null order by r.at desc limit 30`,
    [orgId, few],
  );
  return rows.map((r) => ({ id: r.id, note: r.note, day: dayOf(new Date(r.at)), ...(r.team ? { team: r.team } : {}) }));
}

/** Puts a note away: an admin dealt with it. */
export async function noteDone(db: Db, orgId: string, id: string): Promise<void> {
  if (!(await db.query('update sprout_ratings set done_at = now() where org_id = $1 and id = $2 and note is not null returning id', [orgId, id])).length) throw notFound('that note');
}
