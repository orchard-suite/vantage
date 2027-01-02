/**
 * The facts every request shares, held by each process (VAN-3123 point 4):
 * the kinds, the scope tree, the spaces, the teams, the people, and who may
 * open what. Each set has a number in the database that a trigger moves in
 * the writer's own transaction (`shared_versions`). A request reads its
 * organization's numbers once, in one small statement, and answers from
 * what the process holds when it was read at those numbers or later; else
 * it reads the set again and holds that. So a change holds on every process
 * at its next request, with no notice to miss.
 *
 * A request that wrote one of a set's tables reads that set itself until
 * it ends: what it wrote may not be committed, and may roll back. Work
 * that is no request (a job, a pass) reads every time, as before.
 *
 * What is held belongs to the hub's load ledger (load/load.ts), one for
 * each process, and is shared by every request it serves: a caller never
 * changes it. A read copy of the database keeps its own numbers and its
 * own holding, so a copy that lags never fills a fact under the main
 * database's numbers.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Db } from '../db/db.ts';
import { currentWork } from '../load/work.ts';

/** Each set, and the tables whose writes move its number. */
export const SETS = {
  kinds: ['item_kinds'],
  scopes: ['scopes', 'governance_events', 'scope_moves'],
  spaces: ['workspaces', 'workspace_mirrors'],
  teams: ['teams', 'team_members'],
  people: ['users', 'person_addresses'],
  access: ['grants'],
} as const satisfies Record<string, readonly string[]>;

export type SharedSet = keyof typeof SETS;

/** Every table of every set. */
export const SHARED_TABLES: readonly string[] = Object.values(SETS).flat();

/**
 * Every set with a number, and the tables whose writes move each: the held
 * facts, and the sets an answer's version reads (tag.ts), which a process
 * may hold a small fact under too. `items` moves as the worker folds the
 * feed (models/kind-counts.ts).
 */
export const NUMBERED = {
  ...SETS,
  reach: ['person_managers', 'analytics_grants', 'filers', 'desk_people'],
  crew: ['space_leads', 'space_builders', 'person_roles'],
  settings: ['orgs', 'org_prefs', 'agents', 'standing_delegations', 'job_installs', 'tool_switches', 'decision_registries'],
  rules: ['steering', 'budgets', 'routines', 'playbook_answers', 'playbook_plays'],
  documents: ['documents', 'folders', 'things', 'restrictions', 'sensitive_marks', 'bundle_members'],
  records: ['decisions', 'standard_editions'],
  journals: ['journal_days'],
  items: ['item_rows', 'item_events', 'item_links', 'kind_counts'],
  layers: ['sprout_layers'],
} as const satisfies Record<string, readonly string[]>;

export type NumberedSet = keyof typeof NUMBERED;

interface Held {
  /** The number of each set it was read at, in the order its holder names them. */
  readonly at: readonly number[];
  readonly value: Promise<unknown>;
}

/** Marks the statements that fill what a process holds, for the budget test to tell them from a read that should have used it. */
const filling = new AsyncLocalStorage<true>();

/** Whether the statement being sent fills what the process holds. */
export const loadingHeld = (): boolean => filling.getStore() === true;

/** What one process holds, by database, organization, and name. */
export type Holding = Map<string, Held>;

/** Which database a fact was read from, so a read copy keeps its own numbers. */
const dbOf = (db: Db): string => (db.copy ? 'copy' : 'main');

/** The organization's numbers in this database, once a request; a write to a set's table reads them again. */
function numbers(db: Db, orgId: string): Promise<ReadonlyMap<string, number>> {
  const loader = currentWork()!.loader!;
  return loader.once(`shared-numbers\n${dbOf(db)}\n${orgId}`, SHARED_TABLES, async () => new Map((await db.query<{ set: string; n: string }>('select set, n from shared_versions where org_id = $1', [orgId])).map((r) => [r.set, Number(r.n)])));
}

/** The numbers of the organization `org` names, as one column a sign-in's own read carries, so a request reads them with no trip of its own. */
export const numbersColumn = (org: string): string => `(select coalesce(json_object_agg(v.set, v.n), '{}') from shared_versions v where v.org_id = ${org}) as shared_numbers`;

/** Takes the numbers a sign-in's read carried as the request's own, when the request has read none yet. */
export async function carriedNumbers(db: Db, orgId: string, carried: Readonly<Record<string, number | string>>): Promise<void> {
  const loader = currentWork()?.loader;
  if (!loader) return;
  await loader.once(`shared-numbers\n${dbOf(db)}\n${orgId}`, SHARED_TABLES, async () => new Map(Object.entries(carried).map(([k, v]) => [k, Number(v)])));
}

/**
 * The request's numbers for these sets, for a holder of its own that keeps
 * what it worked out until one moves; none for work that is no request, or
 * that wrote one of their tables.
 */
export async function sharedAt(db: Db, orgId: string, sets: readonly SharedSet[]): Promise<readonly number[] | undefined> {
  const loader = currentWork()?.loader;
  if (!loader || sets.some((s) => loader.wrote(SETS[s]))) return undefined;
  const n = await numbers(db, orgId);
  return sets.map((s) => n.get(s) ?? 0);
}

/** The request's numbers for any sets by name, held facts or not, for an answer's version (tag.ts); none for work that is no request. */
export async function numbersAt(db: Db, orgId: string, names: readonly string[]): Promise<readonly number[] | undefined> {
  if (!currentWork()?.loader) return undefined;
  const n = await numbers(db, orgId);
  return names.map((s) => n.get(s) ?? 0);
}

/** Whether what was kept at `kept` is as new as `now`. */
export const fresh = (kept: readonly number[], now: readonly number[]): boolean => now.every((x, i) => kept[i]! >= x);

/**
 * A fact worked out from one or more sets, by its name: from what the
 * process holds when it is as new as the request's numbers, else from
 * `load`, which reads only those sets' tables. A set outside the held
 * facts holds a small fact the same way: who a person manages under
 * `reach`, the jobs each space runs under `settings`.
 */
export async function shared<T>(db: Db, orgId: string, sets: readonly NumberedSet[], name: string, load: () => Promise<T>): Promise<T> {
  const work = currentWork();
  const loader = work?.loader;
  const held = work?.holding;
  if (!loader || !held || sets.some((s) => loader.wrote(NUMBERED[s]))) return load();
  const n = await numbers(db, orgId);
  const at = sets.map((s) => n.get(s) ?? 0);
  const key = `${dbOf(db)}\n${orgId}\n${name}`;
  const h = held.get(key);
  if (h && fresh(h.at, at)) return h.value as Promise<T>;
  const value = filling.run(true, load);
  held.set(key, { at, value });
  // A read that failed is read again by the next request.
  value.catch(() => held.get(key)?.value === value && held.delete(key));
  return value;
}
