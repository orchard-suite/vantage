/**
 * A run's order (VAN-3074): what one agent session was handed, by whom,
 * in what words, and the items or the query it named. It is a field of the
 * run, never a kind of thing: it has no states, and each item it names
 * still ships alone. A run takes it with its first claim; a later one
 * replaces it. The items it names run as an order (handout-order.ts):
 * the `handout` keeps the words and who gave them, the order item the list.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { userByEmail } from '../library/invites.ts';
import type { Actor } from './store.ts';

/** The longest `handout`'s words; a longer brief stays where it was written. */
export const HANDOUT_WORDS_MAX = 2_000;
/** The longest name an order gives its run. */
export const HANDOUT_NAME_MAX = 80;
/** The most items one order names. */
export const HANDOUT_ITEMS_MAX = 50;

/** What a caller sends: `by` is me or a person's email, `from` the run that handed it out. */
export interface HandOutInput {
  readonly name?: string | undefined;
  readonly words: string;
  readonly items?: readonly string[] | undefined;
  readonly query?: string | undefined;
  readonly by?: string | undefined;
  readonly from?: string | undefined;
}

/** A `handout` as the run keeps it: `by` is the person who handed it out, by id. */
export interface HandOut {
  readonly name?: string;
  readonly words: string;
  readonly items?: readonly string[];
  readonly query?: string;
  readonly by: string;
  readonly from?: string;
  readonly at: string;
  /** The order its items run as (VAN-3172 point 2), once the hub wrote it. */
  readonly order?: string;
}

const KEY = /^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/;

/** Checks a `handout` and names who gave it; refuses one no run could carry. */
export async function handoutOf(ctx: AppContext, p: Principal, input: HandOutInput, now = new Date()): Promise<HandOut> {
  const words = input.words.trim();
  if (!words) throw badRequest('an order says in words what the run was handed');
  if (words.length > HANDOUT_WORDS_MAX) throw badRequest(tooLong('order', words.length, `an order's words are at most ${HANDOUT_WORDS_MAX} characters; name the items or the query, and keep the brief where it was written`));
  const name = input.name?.trim();
  if (name && name.length > HANDOUT_NAME_MAX) throw badRequest(tooLong('name', name.length, `an order's name is at most ${HANDOUT_NAME_MAX} characters`));
  const items = [...new Set((input.items ?? []).map((k) => k.trim().toUpperCase()))];
  if (items.length > HANDOUT_ITEMS_MAX) throw badRequest(`an order names at most ${HANDOUT_ITEMS_MAX} items; name a query instead`);
  const bad = items.find((k) => !KEY.test(k));
  if (bad) throw badRequest(`${bad} is not an item key; an order names items as VAN-12`);
  const query = input.query?.trim();
  if (query && query.length > HANDOUT_WORDS_MAX) throw badRequest(tooLong('query', query.length, `an order's query is at most ${HANDOUT_WORDS_MAX} characters`));
  const byWho = input.by?.trim();
  let by = p.userId;
  if (byWho && byWho !== 'me') {
    const u = await userByEmail(ctx.db, p.orgId, byWho);
    if (!u) throw new HttpError(404, `no person ${byWho} in this organization; an order is given by a person`);
    by = u.id;
  }
  const from = input.from?.trim();
  return { ...(name ? { name } : {}), words, ...(items.length ? { items } : {}), ...(query ? { query } : {}), by, ...(from ? { from: from.slice(0, 200) } : {}), at: now.toISOString() };
}

/**
 * Keeps the `handout` on the run, in the transaction of the claim that
 * carried it. The run's row starts here when the claim is its first act.
 * A run belongs to the person it first acted for; another's is refused.
 */
export async function keepHandout(tx: Db, orgId: string, actor: Actor, h: HandOut): Promise<void> {
  if (!actor.run) throw badRequest("an order belongs to an agent's run; a person's own claim has none");
  const row = await maybe<{ id: string }>(
    tx,
    `insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events, handout, background) values ($1, $2, $3, $4, $5, $5, 0, $6, $7)
       on conflict (org_id, id) do update set handout = excluded.handout, agent_id = coalesce(runs.agent_id, excluded.agent_id), background = coalesce(runs.background, excluded.background)
       where runs.user_id is not distinct from excluded.user_id
     returning id`,
    [orgId, actor.run, actor.userId, actor.agentId, h.at, JSON.stringify(h), actor.background ?? null],
  );
  if (!row) throw new HttpError(409, `run ${actor.run} belongs to another person; a run's order is its own`);
}
