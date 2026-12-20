/**
 * Each card's life on a person's Inbox (VAN-3196): the build that first
 * held it, the build that no longer did, and who ended it. A day's count
 * says how many cards waited; a life says how long one waited and what
 * became of it, which is what tells a card a person needed from one that
 * only passed by. The Inbox builder keeps the lives; the pages read them
 * by kind and never count.
 */
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import type { DeskRow } from '../desk/queue.ts';
import { kindOf, type Need } from './cards.ts';

/** Who ended a card: its person, an agent of theirs, someone else, the hub, or nobody the events name. */
export const FATES = ['you', 'agent', 'someone', 'hub', 'unknown'] as const;
export type Fate = (typeof FATES)[number];

/** The events that can end a card: a move, an answer, a link, a new holder. A note or a run's progress ends none. */
const ENDS = ['moved', 'answered', 'withdrawn', 'linked', 'unlinked', 'assigned', 'delegated', 'discarded', 'claimed', 'released', 'changed', 'scoped', 'placed', 'planned', 'rekinded', 'relocated', 'merged', 'split', 'ticked', 'graded'];

interface Ending {
  readonly card: string;
  readonly actor_kind: string;
  readonly actor_id: string | null;
  readonly type: string;
  readonly class: string | null;
  readonly pinned: boolean;
}

/** Who an ending's actor is to the card's person, and the act in a word: an approval keeps a pin, and a move to a parked state dismisses. */
export function fateOf(e: Pick<Ending, 'actor_kind' | 'actor_id' | 'type' | 'class' | 'pinned'>, userId: string): { readonly fate: Fate; readonly how: string } {
  const mine = e.actor_id === userId;
  const fate: Fate = e.actor_kind === 'person' || e.actor_kind === 'token' ? (mine ? 'you' : 'someone') : e.actor_kind === 'agent' ? (mine ? 'agent' : 'someone') : 'hub';
  return { fate, how: e.type !== 'moved' ? e.type : e.pinned ? 'approved' : e.class === 'parked' ? 'dismissed' : 'moved' };
}

const when = (at: string, fallback: Date): Date => {
  const t = Date.parse(at);
  return Number.isNaN(t) || t > fallback.getTime() ? fallback : new Date(t);
};

/**
 * Keeps a built Inbox's cards as lives: a card it holds is seen, a card it
 * holds for the first time opens, and an open card it no longer holds
 * ends, with the first event on its item since it was last seen as who
 * ended it. A card with no item, or no such event, ends as unknown.
 */
export async function keepLives(db: Db, p: Principal, cards: readonly { readonly row: DeskRow; readonly need: Need }[], at: Date): Promise<void> {
  const held = new Map(cards.map((c) => [c.row.id, c]));
  await db.transaction(async (tx) => {
    const open = await tx.query<{ card: string; opened_at: Date; key: string; seen_at: Date }>('select card, opened_at, key, seen_at from card_lives where user_id = $1 and gone_at is null for update', [p.userId]);
    const known = new Set(open.map((o) => o.card));
    if (known.size) await tx.query('update card_lives set seen_at = $2 where user_id = $1 and gone_at is null and card = any($3::text[])', [p.userId, at, [...held.keys()]]);
    const fresh = [...held.values()].filter((c) => !known.has(c.row.id));
    if (fresh.length) {
      await tx.query(
        `insert into card_lives (org_id, user_id, card, opened_at, since, need, what, form, lane, key, space, seen_at)
         select $1, $2, c.card, $3, c.since, c.need, c.what, c.form, c.lane, c.key, c.space, $3
           from unnest($4::text[], $5::timestamptz[], $6::text[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[]) as c(card, since, need, what, form, lane, key, space)
         on conflict do nothing`,
        [p.orgId, p.userId, at, fresh.map((c) => c.row.id), fresh.map((c) => when(c.row.at, at)), fresh.map((c) => c.need), fresh.map((c) => kindOf(c.row.what)), fresh.map((c) => c.row.form), fresh.map((c) => c.row.lane), fresh.map((c) => c.row.key), fresh.map((c) => c.row.space ?? null)],
      );
    }
    const gone = open.filter((o) => !held.has(o.card));
    if (!gone.length) return;
    const endings = await tx.query<Ending>(
      `select g.card, e.actor_kind, e.actor_id, e.type, e.data->>'class' as class, e.data ? 'pin' as pinned
         from unnest($2::text[], $3::text[], $4::timestamptz[]) as g(card, key, seen)
         join item_rows i on i.org_id = $1 and i.key = g.key
         cross join lateral (select actor_kind, actor_id, type, data from item_events e where e.org_id = $1 and e.item_id = i.id and e.at > g.seen and e.type = any($5::text[]) order by e.position limit 1) e`,
      [p.orgId, gone.map((g) => g.card), gone.map((g) => g.key), gone.map((g) => g.seen_at), ENDS],
    );
    const by = new Map(endings.map((e) => [e.card, fateOf(e, p.userId)]));
    await tx.query(
      `update card_lives l set gone_at = $2, fate = g.fate, how = g.how
         from unnest($3::text[], $4::text[], $5::text[]) as g(card, fate, how)
        where l.user_id = $1 and l.gone_at is null and l.card = g.card`,
      [p.userId, at, gone.map((g) => g.card), gone.map((g) => by.get(g.card)?.fate ?? 'unknown'), gone.map((g) => by.get(g.card)?.how ?? null)],
    );
  });
}

/** One kind of card over a stretch of days: how many wait now, how those that ended did, and how long they waited. */
export interface KindLife {
  readonly need: Need;
  readonly what: string;
  /** Cards of the kind that wait now, and on how many people. */
  readonly open: number;
  readonly people: number;
  /** Cards that ended in the stretch, by who ended them. */
  readonly ended: number;
  readonly by: Readonly<Record<Fate, number>>;
  /** Of those their own person ended, how many were an approval as it stood. */
  readonly approved: number;
  /** The middle wait of the cards that ended in the stretch or still wait, in hours; null with none. */
  readonly wait: number | null;
  /** The longest a card that still waits has waited, in hours. */
  readonly oldest: number | null;
  /** The spaces its open cards sit in, the most first. */
  readonly spaces: readonly string[];
  /** The card's form on the Inbox, which says what makes it. */
  readonly form: string;
}

/** Whose cards a read covers: everyone's in the organization, or these people's. */
export type Whose = { readonly orgId: string; readonly users?: readonly string[] };

/** Every kind of card's life from `from` on, the most open cards first. */
export async function kindLives(db: Db, w: Whose, from: Date, now = new Date()): Promise<KindLife[]> {
  const rows = await db.query<{ need: Need; what: string; open: number; people: number; ended: number; you: number; agent: number; someone: number; hub: number; unknown: number; approved: number; wait: number | null; oldest: number | null; spaces: string[] | null; form: string }>(
    `select need, what, min(form) as form,
            count(*) filter (where gone_at is null)::int as open,
            count(distinct user_id) filter (where gone_at is null)::int as people,
            count(*) filter (where gone_at is not null)::int as ended,
            count(*) filter (where fate = 'you')::int as you, count(*) filter (where fate = 'agent')::int as agent, count(*) filter (where fate = 'someone')::int as someone,
            count(*) filter (where fate = 'hub')::int as hub, count(*) filter (where gone_at is not null and coalesce(fate, 'unknown') = 'unknown')::int as unknown,
            count(*) filter (where fate = 'you' and how = 'approved')::int as approved,
            (percentile_cont(0.5) within group (order by extract(epoch from (coalesce(gone_at, $4) - since))) / 3600)::float8 as wait,
            (max(extract(epoch from ($4 - since))) filter (where gone_at is null) / 3600)::float8 as oldest,
            (select array_agg(s.space order by s.n desc) from (select o.space, count(*) as n from card_lives o where o.org_id = $1 and o.need = l.need and o.what = l.what and o.gone_at is null and o.space is not null and ($2::text[] is null or o.user_id = any($2)) group by o.space) s) as spaces
       from card_lives l
      where org_id = $1 and ($2::text[] is null or user_id = any($2)) and (gone_at is null or gone_at >= $3)
      group by need, what order by 4 desc, 6 desc, what`,
    [w.orgId, w.users ?? null, from, now],
  );
  return rows.map((r) => ({ need: r.need, what: r.what, open: r.open, people: r.people, ended: r.ended, by: { you: r.you, agent: r.agent, someone: r.someone, hub: r.hub, unknown: r.unknown }, approved: r.approved, wait: r.wait, oldest: r.oldest, spaces: r.spaces ?? [], form: r.form }));
}

/** The fewest endings that say how a kind of card ends. */
export const ENOUGH = 5;

/** The share of a kind's cards their own person or an agent of theirs ended, of those whose ending the events name; null until enough ended. */
export function actedShare(k: Pick<KindLife, 'ended' | 'by'>): number | null {
  const named = k.ended - k.by.unknown;
  return named >= ENOUGH ? (k.by.you + k.by.agent) / named : null;
}

/** A wait in words: hours under two days, then days. */
export function waitWords(hours: number | null): string {
  if (hours === null) return 'none';
  if (hours < 1) return 'under an hour';
  if (hours < 48) return `${Math.round(hours)} hour${Math.round(hours) === 1 ? '' : 's'}`;
  return `${Math.round(hours / 24)} days`;
}
