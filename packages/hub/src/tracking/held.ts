/**
 * A decision that waits on a person holds the work on its own ground, and
 * nothing else (VAN-0025). Its ground is what its ruling would change: the
 * record a proposed record supersedes, a record with a revision
 * waiting, the record a clash's pick would amend. The work on that ground
 * is every open item that rests on one of those records, read from what it
 * links and cites (`HELD`), never from a link someone had to add. A hold is
 * a wait like any other, so the queue, the blocked fact, the path, and the
 * item page read it with the rest. Work that stands however the ruling goes
 * says so once, and leaves the hold. When the decision is ruled, the work
 * it held hears it: a ruling that changes the ground sends that work back
 * to be shaped with the reason on its page, and any other ruling frees it.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { requireDecision } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import { itemLink, titledLink } from '../text/links.ts';
import { HELD, WAIT_LINKS, WAIT_NAME } from './sql-rules.ts';
import { membersOf, namedBy } from './gate.ts';
import { applyMarks, writableOf, type Shaken } from './shaken.ts';
import type { Found } from './access.ts';
import { commit, type WriteAnswer } from './write.ts';
import { wakePass } from './wake.ts';

/** A waiting decision as a hold names it: `record:<id>` or `conflict:<n>`, and the words people use for it. */
export interface Holder {
  readonly target: string;
  readonly name: string;
}

/** The most held items one answer names; it counts the rest. */
export const HELD_NAMED = 8;

const CLASH = /^conflicts\/(\d+)$/i;

/** The decision a name means, when it is one that can hold work: a clash by its address, or a record by its citation. */
export async function holderOf(ctx: AppContext, p: Principal, name: string): Promise<Holder | undefined> {
  const clash = CLASH.exec(name.trim());
  if (clash) return { target: `conflict:${Number(clash[1])}`, name: `conflicts/${Number(clash[1])}` };
  const found = await requireDecision(ctx, p, name, 'viewer').catch((err: unknown) => {
    if (err instanceof HttpError && err.status === 404) return undefined;
    throw err;
  });
  return found ? { target: `record:${found.row.id}`, name: refOf(found.row) } : undefined;
}

/** The open items a waiting decision holds now. */
export async function heldBy(ctx: Pick<AppContext, 'config'>, db: Db, orgId: string, target: string): Promise<Shaken[]> {
  const rows = await db.query<{ id: string; key: string; title: string; slug: string; ws: string }>(
    `select i.id, i.key, i.title, w.slug, w.id as ws from ${HELD} h join items i on i.id = h.item_id join workspaces w on w.id = i.workspace_id
      where h.target = $2 and i.org_id = $1 order by i.number, i.key`,
    [orgId, target],
  );
  return rows.map((r) => ({ id: r.id, key: r.key, title: r.title, ws: r.ws, url: itemLink(ctx, r.slug, r.key) }));
}

/** The waiting decisions that hold each of these items, by the item's id, each by the words people use (`VAN-0025`, `conflicts/61`). */
export async function heldNames(db: Db, ids: readonly string[]): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map();
  const rows = await db.query<{ item_id: string; names: string[] }>(`select l.item_id, array_agg(${WAIT_NAME} order by l.target) as names from ${HELD} l where l.item_id = any($1::text[]) group by l.item_id`, [[...ids]]);
  return new Map(rows.map((r) => [r.item_id, r.names]));
}

/** The keys of the open items each of these waiting decisions holds, by its target, the oldest first. */
export async function holding(db: Db, orgId: string, targets: readonly string[]): Promise<Map<string, string[]>> {
  if (!targets.length) return new Map();
  const rows = await db.query<{ target: string; keys: string[] }>(
    // By its ground, or because the item says it waits for the ruling (VAN-3156).
    `select h.target, array_agg(i.key order by i.number) as keys from (select distinct l.item_id, l.target from ${WAIT_LINKS} l where l.target = any($2::text[])) h join items i on i.id = h.item_id
      where i.org_id = $1 and i.class not in ('done', 'parked') group by h.target`,
    [orgId, [...targets]],
  );
  return new Map(rows.map((r) => [r.target, r.keys]));
}

/** Whether a waiting decision holds this item now. */
export async function holds(db: Db, itemId: string, target: string): Promise<boolean> {
  return (await db.query(`select 1 from ${HELD} h where h.item_id = $1 and h.target = $2`, [itemId, target])).length > 0;
}

/** The work a decision holds, in one line for a write's answer, with the act that frees one that stands either way. */
export function heldLine(name: string, held: readonly Shaken[]): string {
  if (!held.length) return '; it holds no work: nothing open rests on what it would change';
  const named = held.slice(0, HELD_NAMED).map((s) => titledLink(s.key, s.title, s.url));
  const more = held.length > HELD_NAMED ? `, and ${held.length - HELD_NAMED} more` : '';
  return `; it holds ${held.length === 1 ? '1 item' : `${held.length} items`} that rest${held.length === 1 ? 's' : ''} on what it would change, until it is ruled: ${named.join(', ')}${more}. Read each: one that stands however it is ruled leaves the hold with vantage_tool work_item {"item": "<key>", "holds": {"change": "${name}"}} (guide#a-decision-holds-its-ground)`;
}

/** What a new record holds, for its writer to read: a proposal holds the work on its ground until it is ruled; a record in force holds nothing. */
export async function proposalHolds(ctx: AppContext, orgId: string, d: { readonly status: string; readonly id: string; readonly ref: string }): Promise<string> {
  return d.status === 'proposed' ? heldLine(d.ref, await heldBy(ctx, ctx.db, orgId, `record:${d.id}`)) : '';
}

/** What the writer's marks did to the work a write shook, for its answer. */
export const markedText = (touches: Readonly<Record<string, string>> | undefined): string =>
  touches ? `; ${Object.entries(touches).map(([k, m]) => (m === 'holds' ? `${k} still holds` : `${k} goes back to be shaped`)).join(', ')}` : '';

/** Says the item stands however the decision is ruled, so the decision no longer holds it. */
export async function stand(ctx: AppContext, p: Principal, f: Found, holder: Holder, note: string | undefined, key: string | undefined): Promise<WriteAnswer> {
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    if (!(await holds(tx, s.id, holder.target))) throw new HttpError(409, `${s.key} is not held by ${holder.name}: it rests on nothing ${holder.name} would change, or it already stands`);
    return {
      events: [{ id: s.id, data: { type: 'stood', on: holder.target, name: holder.name, ...(note ? { note } : {}) } }],
      line: `${s.key} stands however ${holder.name} is ruled; it no longer waits on it`,
      key: s.key,
      named: (x) => namedBy(f.kind.definition, x, members),
    };
  });
}

/**
 * Tells the work a decision held how it was ruled, once the ruling has
 * landed. `changed` says the ruling changed the ground: each item goes back
 * to be shaped, with why on its page, or, where the ruler may not move it,
 * gets the reason for its owner. Otherwise the hold simply ends. Either
 * way, the sessions that waited wake.
 */
export async function settleHeld(ctx: AppContext, p: Principal, held: readonly Shaken[], changed: boolean, why: string): Promise<void> {
  if (!held.length) return;
  if (changed) {
    const shaken = await writableOf(ctx, p, held);
    const marks = Object.fromEntries(shaken.map((s) => [s.key, 'reshape' as const]));
    await applyMarks(ctx, p, shaken, marks, [], `${why}; what it rested on changed, so it is shaped again on the new decision`);
  }
  await wakePass(ctx, p.orgId);
}
