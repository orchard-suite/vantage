/**
 * Requests that share one need (VAN-3155 point 21). The triage agent says
 * the need once, on its suggestion for the first of them, with the one
 * piece of work that serves them all; its suggestion for each other one
 * joins that set by naming the first. The set is a fact on each
 * suggestion, copied whole, so every request of a set reads the same need
 * and the same work, and a set stated again is a new set. It merges
 * nothing: each request keeps its own card facts, its own pick, and its
 * own answer, and leaves the set when it moves or is suggested apart.
 */
import { tooLong } from '@vantage/model/too-long';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { badRequest } from '../http.ts';
import type { ItemState } from './state.ts';
import { takesNew, type KindRow } from './kinds.ts';
import { NEW_WORK, type RequestSet } from './request-set-shape.ts';

/** The need, said once for all of them. */
export const NEED_MAX = 300;
/** The title of the new work a set becomes. */
const TITLE_MAX = 200;

/** The types of work a request may become (VAN-3155), by the base each is built on. */
export const WORK_ROOTS = ['agentic-work', 'people-work', 'hybrid-work', 'work-item', 'roadmap-item'];

/** What a suggestion says of its set: the set itself, on the first request, or the request it joins. */
export interface SetInput {
  readonly need?: string | undefined;
  readonly work?: string | undefined;
  readonly new?: { readonly title: string; readonly kind: string } | undefined;
  readonly with?: string | undefined;
}

type On = Pick<ItemState, 'id' | 'key' | 'orgId' | 'workspaceId'>;

/** The sets the standing suggestions of these items are part of, by the item's key. */
export async function setsOn(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, RequestSet>> {
  if (!keys.length) return new Map();
  const rows = await db.query<{ key: string; set: RequestSet }>(
    `select i.key, n.data -> 'set' as set from items i
       cross join lateral (select e.data from item_events e where e.item_id = i.id and e.type = 'suggested' order by e.position desc limit 1) n
      where i.org_id = $1 and i.key = any($2::text[]) and n.data ? 'set' and n.data ->> 'from' = i.state`,
    [orgId, [...keys]],
  );
  return new Map(rows.map((r) => [r.key, r.set]));
}

/** The other requests that wait in a set, by key, first filed first. */
export async function othersIn(db: Db, item: On & Pick<ItemState, 'state'>, set: string): Promise<string[]> {
  const rows = await db.query<{ key: string }>(
    `select i.key from items i
       cross join lateral (select e.data from item_events e where e.item_id = i.id and e.type = 'suggested' order by e.position desc limit 1) n
      where i.workspace_id = $1 and i.state = $2 and i.id <> $3 and n.data -> 'set' ->> 'id' = $4 and n.data ->> 'from' = i.state order by i.number`,
    [item.workspaceId, item.state, item.id, set],
  );
  return rows.map((r) => r.key);
}

/** The lists of a space that a request may become new work in: work lists that still take new items, by address. */
export async function workLists(db: Db, workspaceId: string): Promise<readonly { readonly address: string; readonly name: string }[]> {
  const rows = await db.query<Pick<KindRow, 'address' | 'name' | 'definition'>>('select address, name, definition from item_kinds where workspace_id = $1 and root = any($2::text[]) order by address', [workspaceId, WORK_ROOTS]);
  return rows.filter((r) => takesNew(r.definition)).map((r) => ({ address: r.address, name: r.name }));
}

/** The type of new work, by its address, among those the request's space keeps. */
async function workType(db: Db, workspaceId: string, kind: string): Promise<string> {
  const rows = await workLists(db, workspaceId);
  if (!rows.some((r) => r.address === kind)) throw badRequest(`set.new.kind is a list of work in this space that takes new items, by its address: ${rows.map((r) => r.address).join(', ') || 'it keeps none'}`);
  return kind;
}

/** The set a suggestion on `item` is part of. `keyIn` answers the work's key as the hub holds it, or refuses. */
export async function setFrom(db: Db, item: On, input: SetInput, workOf: (v: string) => Promise<string>): Promise<RequestSet> {
  if (input.with !== undefined) {
    if (input.need !== undefined || input.work !== undefined || input.new !== undefined) throw badRequest('a set is said once: with joins the set of the request it names, whose need and work it takes, so leave out need, work, and new');
    const lead = (await db.query<{ key: string }>('select i.key from item_keys x join items i on i.id = x.item_id where i.workspace_id = $1 and x.org_id = i.org_id and x.key = $2', [item.workspaceId, input.with.trim().toUpperCase()]))[0]?.key;
    if (!lead) throw badRequest(`set.with: no item ${input.with} in this space; a set holds requests of one space`);
    if (lead === item.key) throw badRequest(`set.with names another request; on the first of a set, say its need: "set": {"need": "...", "work": "<key>"}`);
    const set = (await setsOn(db, item.orgId, [lead])).get(lead);
    if (!set) throw badRequest(`${lead} is in no set yet: suggest its decision first, with "set": {"need": "...", "work": "<key>"}, then join it`);
    return set;
  }
  const need = input.need?.trim();
  if (!need) throw badRequest('a set says the need its requests share, set.need, or joins one with set.with');
  if (need.length > NEED_MAX) throw badRequest(tooLong('need', need.length, `set.need is one or two sentences, at most ${NEED_MAX} characters`));
  if (input.work !== undefined && input.new !== undefined) throw badRequest('a set has one piece of work: set.work, an item that exists, or set.new, the item it would become');
  const id = randomId();
  if (input.new) {
    const title = input.new.title.trim();
    if (!title) throw badRequest('set.new.title is the title of the work the set becomes');
    if (title.length > TITLE_MAX) throw badRequest(tooLong('title', title.length, `set.new.title is at most ${TITLE_MAX} characters`));
    return { id, need, work: `${NEW_WORK}${await workType(db, item.workspaceId, input.new.kind.trim())}`, title };
  }
  return { id, need, ...(input.work !== undefined ? { work: await workOf(input.work) } : {}) };
}
