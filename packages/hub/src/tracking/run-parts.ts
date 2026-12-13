/**
 * Past sessions, joined from their pieces (VAN-3167). Before a session
 * named its own run on every call, the hub named a run for each
 * connection, and filed the calls that named none under their agent or
 * their person. Each of those runs is a piece of a session, whole or by
 * stretches of position. The machine that ran the sessions holds their
 * transcripts, so it says which piece was whose; the hub keeps that in
 * `run_parts`, and an event's run is its session's from then on
 * (`RUN_OF`). A person joins only their own runs, and a machine places
 * only the unnamed calls of an agent that signed in from it: another
 * program's agent, or another machine's, made calls its transcripts
 * never saw.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { CONNECTION_RUN, hubNamed, hubNamedSql, type Principal } from '../auth/principal.ts';
import { eventKeys, eventOf, keyed, runKeys, WHOLE } from '../models/event-keys.ts';

/** The most sessions one call joins, and the most pieces one session takes in a call. */
export const JOIN_SESSIONS = 200;
export const JOIN_PIECES = 500;
/** The most events one read of the pieces answers; the answer names the position to read on from. */
export const PIECE_EVENTS = 5000;

const Position = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const Run = z.string().regex(/^[\w.:-]{1,100}$/);
const Piece = z.object({ part: Run, first: Position.optional(), last: Position.optional() }).strict();
const Seat = z.object({ machine: z.string().max(200).optional(), app: z.string().max(40).optional(), dir: z.string().max(1000).optional() }).strict();
const Past = z
  .object({ run: Run, title: z.string().max(400).optional(), started: z.string().datetime(), ended: z.string().datetime(), seat: Seat.optional(), pieces: z.array(Piece).max(JOIN_PIECES).default([]) })
  .strict();
/** What a machine sends to join its past sessions: each session as its transcript tells it, and the pieces that were its. */
export const JoinBody = z.object({ sessions: z.array(Past).min(1).max(JOIN_SESSIONS) }).strict();
export type PastSession = z.output<typeof Past>;

/** What became of one session a join named. */
export interface Joined {
  readonly run: string;
  /** The hub had no run for the session, and has one now. */
  readonly made: boolean;
  /** Pieces joined by this call, and the events they brought. */
  readonly pieces: number;
  readonly events: number;
  /** Why the session, or a piece of it, was left as it was. */
  readonly refused: string[];
}

/** One event of a run no session reported, for its machine to place. */
export interface PieceEvent {
  readonly part: string;
  readonly position: number;
  readonly at: string;
  readonly key: string;
  /** The key the item held as the event was written, when it took another number since: a call of that time names it by this one. */
  readonly was?: string;
  readonly type: string;
  /** How the call reached the hub: one that came outside MCP was a shell call's, never a tool call's. */
  readonly surface: string;
}

export interface Pieces {
  /** The runs the events are of: one named for a connection was one session's, whole. */
  readonly parts: { id: string; whole: boolean }[];
  readonly events: PieceEvent[];
  /** Each other key that still finds an item here, by the key it holds now: a transcript names an item by the key it had then. */
  readonly held?: Record<string, string[]>;
  /** The position to read on from, when the window holds more. */
  readonly next?: number;
}

/** A run that can be a piece: the hub named it, so no session reported under it, and no routine or delegation started it. */
const PIECE = `${hubNamedSql('r')} and r.background is null`;
/**
 * A piece the caller's machine can place: a connection's run, or the
 * unnamed calls of an agent that signed in from the machine the caller's
 * own agent did. `me` is the parameter that holds the caller's agent.
 */
const placeable = (me: string): string =>
  `(r.id like '${CONNECTION_RUN}%' or exists (select 1 from agents a join agents mine on mine.org_id = a.org_id and mine.host = a.host where a.org_id = r.org_id and a.id = r.agent_id and mine.id = ${me}))`;

/** The session a run was joined to whole, or none: a piece's own address opens its session. */
export async function sessionOf(db: Db, orgId: string, id: string): Promise<string | undefined> {
  return (await maybe<{ run: string }>(db, 'select run from run_parts where org_id = $1 and part = $2 and first = $3 and last = $4', [orgId, id, WHOLE.first, WHOLE.last]))?.run;
}

/**
 * The caller's own runs that the hub named, that its machine can place,
 * and that acted in [`from`, `to`), with their events there, oldest
 * first: what a machine places against its transcripts.
 */
export async function piecesOf(ctx: AppContext, p: Principal, from: Date, to: Date, after = 0): Promise<Pieces> {
  const parts = await ctx.dbRead.query<{ id: string }>(
    `select r.id from runs r where r.org_id = $1 and r.user_id = $2 and ${PIECE} and ${placeable('$5')} and r.last_at >= $3 and r.started_at < $4 order by r.started_at limit 2000`,
    [p.orgId, p.userId, from, to, p.agent?.id ?? null],
  );
  if (!parts.length) return { parts: [], events: [] };
  const ids = parts.map((r) => r.id);
  const rows = await ctx.dbRead.query<{ part: string; position: string; at: Date; item: string; key: string; type: string; surface: string }>(
    // Every event of each run, so a stretch a machine names never covers one it did not see.
    `select e.run as part, e.position, e.at, i.id as item, i.key, e.type, e.surface from ${keyed('$1', runKeys('$2'), true)} k ${eventOf('k', 'e')} join item_rows i on i.id = e.item_id
      where e.run = any($2::text[]) and k.at >= $3 and k.at < $4 and e.position > $5
      order by e.position limit ${PIECE_EVENTS + 1}`,
    [p.orgId, ids, from, to, after],
  );
  const page = rows.slice(0, PIECE_EVENTS);
  const last = page[page.length - 1];
  const now = new Map(page.map((e) => [e.item, e.key]));
  const once = await ctx.dbRead.query<{ item: string; key: string }>('select item_id as item, key from item_keys where org_id = $1 and item_id = any($2::text[]) order by key', [p.orgId, [...now.keys()]]);
  const held: Record<string, string[]> = {};
  for (const k of once) if (k.key !== now.get(k.item)) (held[now.get(k.item)!] ??= []).push(k.key);
  // A key an item gave up may name another item now, so the item's own history says which key it held at each event.
  const moved = await ctx.dbRead.query<{ item: string; position: string; was: string }>("select item_id as item, position, data->>'from' as was from item_events where item_id = any($1::text[]) and type = 'renumbered' order by position", [[...now.keys()]]);
  const moves = new Map<string, { position: number; was: string }[]>();
  for (const m of moved) (moves.get(m.item) ?? moves.set(m.item, []).get(m.item)!).push({ position: Number(m.position), was: m.was });
  const then = (e: { item: string; position: string }): string | undefined => moves.get(e.item)?.find((m) => m.position > Number(e.position))?.was;
  return {
    parts: parts.map((r) => ({ id: r.id, whole: r.id.startsWith(CONNECTION_RUN) })),
    events: page.map((e) => {
      const was = then(e);
      return { part: e.part, position: Number(e.position), at: e.at.toISOString(), key: e.key, ...(was ? { was } : {}), type: e.type, surface: e.surface };
    }),
    ...(Object.keys(held).length ? { held } : {}),
    ...(rows.length > PIECE_EVENTS && last ? { next: Number(last.position) } : {}),
  };
}

interface RunFacts {
  readonly user_id: string | null;
  readonly agent_id: string | null;
  readonly piece: boolean;
  readonly placeable: boolean;
  readonly handout: unknown;
}

const factsOf = (tx: Db, p: Principal, id: string): Promise<RunFacts | undefined> =>
  maybe<RunFacts>(tx, `select r.user_id, r.agent_id, (${PIECE}) as piece, ${placeable('$3')} as placeable, r.handout from runs r where r.org_id = $1 and r.id = $2 for update`, [p.orgId, id, p.agent?.id ?? null]);

/** Joins one piece to its session inside the join's transaction; answers the events it brought, or why it was left. */
async function joinPiece(tx: Db, p: Principal, s: PastSession, piece: z.output<typeof Piece>): Promise<{ events: number; agent: string | null; handout: unknown } | string> {
  const first = piece.first ?? WHOLE.first;
  const last = piece.last ?? WHOLE.last;
  const whole = piece.first === undefined && piece.last === undefined;
  if (piece.part === s.run) return `${piece.part} is the session itself`;
  if (typeof last === 'number' && last < first) return `${piece.part} names a stretch that ends before it starts`;
  // What was joined before stands: the same join again changes nothing, and an event one session holds is never another's.
  const over = await tx.query<{ run: string; by_user: string | null; first: string; last: string }>('select run, by_user, first, last from run_parts where org_id = $1 and part = $2 and first <= $4 and last >= $3 order by first', [p.orgId, piece.part, first, last]);
  if (over.some((o) => o.by_user !== p.userId)) return `${piece.part} is no run of yours`;
  const [from, to] = [BigInt(first), BigInt(last)];
  // A stretch that ends inside another session's, or a whole run part of which is another's, claims what is that session's.
  const theirs = over.find((o) => o.run !== s.run && (whole || BigInt(o.first) <= from || BigInt(o.last) >= to));
  if (theirs) return `${piece.part} is already joined to ${theirs.run} there`;
  // A machine names a stretch by the events it was offered, and one joined before is offered no more: the stretch is joined around it.
  const gaps: (readonly [bigint, bigint])[] = [];
  let open = from;
  for (const o of over) {
    if (BigInt(o.first) > open) gaps.push([open, BigInt(o.first) - 1n]);
    if (BigInt(o.last) >= open) open = BigInt(o.last) + 1n;
  }
  if (open <= to) gaps.push([open, to]);
  if (!gaps.length) return { events: 0, agent: null, handout: null };
  const part = await factsOf(tx, p, piece.part);
  if (!part || part.user_id !== p.userId) return `${piece.part} is no run of yours`;
  if (!part.piece) return `${piece.part} is a session or a job of its own, never a piece of another`;
  if (!part.placeable) return `${piece.part} holds the calls of an agent that never signed in from this machine, so this machine's sessions made none of them`;
  let n = 0;
  for (const [f, l] of gaps.map(([f, l]) => [String(f), String(l)] as const)) {
    await tx.query('insert into run_parts (org_id, part, run, first, last, by_user) values ($1, $2, $3, $4, $5, $6)', [p.orgId, piece.part, s.run, f, l, p.userId]);
    // The kept keys move with the piece; the events no worker filed yet are found under the session by the same rule.
    await tx.query(`update event_keys set key = 'run:' || $3 where org_id = $1 and key = 'run:' || $2 and position between $4 and $5`, [p.orgId, piece.part, s.run, f, l]);
    const brought = await maybe<{ n: number }>(
      tx,
      `select count(*)::int as n from ${keyed('$1', "'run:' || $3::text")} k ${eventOf('k', 'e')} where e.run = $2 and e.position between $4 and $5`,
      [p.orgId, piece.part, s.run, f, l],
    );
    n += brought?.n ?? 0;
    // A gap that held none of the run's events says nothing, so it keeps no row.
    if (!brought?.n && !whole) await tx.query('delete from run_parts where org_id = $1 and part = $2 and first = $3', [p.orgId, piece.part, f]);
  }
  // A piece with no event left is gone: its session's row answers for it.
  await tx.query('update runs set events = greatest(events - $3, 0) where org_id = $1 and id = $2', [p.orgId, piece.part, n]);
  await tx.query(`delete from runs where org_id = $1 and id = $2 and ($3::boolean or events = 0)`, [p.orgId, piece.part, whole]);
  return { events: n, agent: part.agent_id, handout: whole ? part.handout : null };
}

/** Joins one past session: its row is made when the hub has none, and each piece that was its is filed under it. */
async function joinSession(ctx: AppContext, p: Principal, s: PastSession): Promise<Joined> {
  return ctx.db.transaction(async (tx) => {
    // One join or one fold of the keys at a time, so a key filed meanwhile is never left under the piece.
    await tx.query('select 1 from feed_bookmarks where name = $1 for update', [eventKeys.name]);
    const refused: string[] = [];
    const none: Joined = { run: s.run, made: false, pieces: 0, events: 0, refused };
    if (hubNamed(s.run)) return { ...none, refused: [`${s.run} is a run the hub named, so it is no session`] };
    const had = await factsOf(tx, p, s.run);
    if (had && had.user_id !== p.userId) return { ...none, refused: [`${s.run} is no run of yours`] };
    if (await sessionOf(tx, p.orgId, s.run)) return { ...none, refused: [`${s.run} is a piece of another session`] };
    if (await maybe(tx, 'select 1 as x from run_parts where org_id = $1 and part = $2 limit 1', [p.orgId, s.run])) return { ...none, refused: [`${s.run} is joined to sessions by stretches, so it is no session`] };
    let pieces = 0;
    let events = 0;
    let agent = had?.agent_id ?? null;
    let handout: unknown = null;
    for (const piece of s.pieces) {
      const got = await joinPiece(tx, p, s, piece);
      if (typeof got === 'string') {
        refused.push(got);
        continue;
      }
      agent ??= got.agent;
      handout ??= got.handout;
      if (!got.events) continue;
      pieces += 1;
      events += got.events;
    }
    agent ??= p.agent?.id ?? null;
    if (!agent) return { ...none, refused: [`${s.run} names no agent: join with the token of the agent on that machine`] };
    const span = await maybe<{ first: Date | null; last: Date | null; position: string | null }>(tx, `select min(k.at) as first, max(k.at) as last, max(k.position) as position from ${keyed('$1', "'run:' || $2::text")} k`, [p.orgId, s.run]);
    // A session the hub never heard of ended when its transcript did; one it knows keeps what it reported itself.
    await tx.query(
      `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, position, title, seat, seen_at, ended, ended_at, handout)
       values ($1, $2, $3, $4, least($5::timestamptz, $7), coalesce($8, $5::timestamptz), $9, $10, $11, $12::jsonb, $6, 'exited', $6, $13::jsonb)
       on conflict (org_id, id) do update set started_at = least(runs.started_at, excluded.started_at), last_at = greatest(runs.last_at, excluded.last_at), events = runs.events + $9,
         position = greatest(runs.position, excluded.position), title = coalesce(runs.title, excluded.title), seat = coalesce(runs.seat, excluded.seat), agent_id = coalesce(runs.agent_id, excluded.agent_id),
         handout = coalesce(runs.handout, excluded.handout)`,
      [p.orgId, s.run, p.userId, agent, s.started, s.ended, span?.first ?? null, span?.last ?? null, events, span?.position ?? null, s.title?.split('\n')[0]?.trim().slice(0, 200) || null, s.seat ? JSON.stringify(s.seat) : null, handout ? JSON.stringify(handout) : null],
    );
    if (!had || pieces) ctx.log.info('run.joined', { run: s.run, made: !had, pieces, events });
    return { run: s.run, made: !had, pieces, events, refused };
  });
}

/** Joins past sessions for the person the caller acts for, one transaction each, so one refused leaves the rest joined. */
export async function joinSessions(ctx: AppContext, p: Principal, sessions: readonly PastSession[]): Promise<{ sessions: Joined[] }> {
  if (p.viewAs) throw new HttpError(403, 'a person joins their own sessions; not while viewing as someone');
  const out: Joined[] = [];
  for (const s of sessions) out.push(await joinSession(ctx, p, s));
  return { sessions: out };
}
