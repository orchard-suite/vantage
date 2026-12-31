/**
 * Follows a scope whose id moved in the catalog (ORC-1029). A catalog may
 * rename a kind or merge one into another, and then every entry of it
 * answers to a new id and names the old ones (`formerly`). The hub keeps
 * a scope's id in many places; `PLACES` is the one list of them, and
 * `followMoved` moves each to the new id in the transaction that replaces
 * the tree, before the old scope's row goes.
 *
 * Nothing is ever deleted by a move. Where the new id already holds what
 * the old one would bring (two scopes that became one), its own stands and
 * the old one's stays where it was, and the log says so. Each move is done
 * once and kept in `scope_moves`, so a tree read again costs one read, and
 * `now.ts` reads an old id a caller still names as the scope it became.
 *
 * A new table or column that holds a scope's id is added to `PLACES`;
 * `moved.test.ts` holds the schema to it.
 */
import type { Db } from '../db/db.ts';
import { queueRules } from '../jobs/rule-queue.ts';
import { silentLogger, type Logger } from '../log.ts';
import { appendGovernance, changeKey, governanceEvents, fold, type GovernanceChange, type GovernanceState } from './governance.ts';
import type { TopicGrant } from './topics.ts';
import { PAIR } from '../standards/model.ts';
import { lockItems } from '../tracking/feed.ts';
import { membersOf, namedBy, type Members } from '../tracking/gate.ts';
import { kindById, type KindDef } from '../tracking/kinds.ts';
import { appendStanding, standingById } from '../tracking/standing.ts';
import type { Shares } from '../tracking/shares.ts';
import { append, HUB, stateById } from '../tracking/store.ts';

/**
 * One place the hub keeps a scope's id. `pair` says the place may also hold
 * a binding's key, an owner and a program joined (VAN-3017): either side
 * that names the scope moves.
 */
export type Place =
  /** A column that holds the id. `key` names the columns that, with the scope, must be unique: a row the new id already holds by them stays. */
  | { readonly table: string; readonly column: string; readonly key?: readonly string[]; readonly pair?: true }
  /** A history kept by scope, such as its editions: it moves whole, and only where the new id holds none. */
  | { readonly table: string; readonly column: string; readonly whole: true; readonly pair?: true }
  /** A column that holds the id after a word, such as `scope:<id>`. */
  | { readonly table: string; readonly column: string; readonly prefix: string; readonly key?: readonly string[] }
  /** A JSON list of objects, one of whose fields holds the id; `when` narrows which objects name a scope. */
  | { readonly table: string; readonly column: string; readonly field: string; readonly when?: Readonly<Record<string, string>>; readonly pair?: true }
  /** A row folded from a log of events: the hub writes the move as one more event, so the log and the row still agree. */
  | { readonly table: string; readonly column: string; readonly events: 'item' | 'shares' | 'delegation' };

export const PLACES: readonly Place[] = [
  { table: 'workspaces', column: 'scope' },
  { table: 'workspaces', column: 'program' },
  { table: 'item_rows', column: 'scope', events: 'item' },
  { table: 'item_rows', column: 'shares', events: 'shares' },
  { table: 'time_log', column: 'scope' },
  { table: 'friction_points', column: 'scope' },
  { table: 'work_facts', column: 'scope' },
  { table: 'standing_delegations', column: 'scope', events: 'delegation' },
  { table: 'standing_runs', column: 'scope_id', key: ['user_id'] },
  { table: 'analytics_grants', column: 'scope', key: ['subject_kind', 'subject_id'] },
  { table: 'scope_sharing', column: 'scope', key: [] },
  { table: 'steering', column: 'scope', key: [] },
  { table: 'program_bookmarks', column: 'scope', key: ['user_id', 'agent_id'] },
  { table: 'status_watchers', column: 'scope', key: ['user_id'] },
  { table: 'friction_points', column: 'scope' },
  { table: 'status_editions', column: 'scope', whole: true },
  { table: 'standard_editions', column: 'scope', whole: true, pair: true },
  { table: 'standard_exceptions', column: 'scope', pair: true },
  { table: 'standard_conflicts', column: 'scope', pair: true },
  { table: 'standard_conflicts', column: 'stewards', field: 'scope' },
  { table: 'decisions', column: 'inherits', field: 'scope', pair: true },
  { table: 'bundles', column: 'audience', field: 'id', when: { kind: 'scope' } },
  { table: 'ruling_policies', column: 'layer', prefix: 'scope:', key: [] },
  { table: 'job_rules', column: 'fit', prefix: 'scope:', key: ['template', 'removed_at'] },
  { table: 'job_rules', column: 'fit', prefix: 'program:', key: ['template', 'removed_at'] },
];

/** A scope the catalog reads under a new id, with the ids it had. */
export interface Renamed {
  readonly id: string;
  readonly formerly: readonly string[];
}

export interface Followed {
  /** Each id that moved, to what it became. */
  readonly moves: readonly { readonly from: string; readonly to: string; readonly rows: number; readonly kept: readonly string[] }[];
}

const NONE: Followed = { moves: [] };

/** A name the schema gave, quoted where SQL takes it. */
const q = (name: string): string => `"${name.replace(/"/g, '""')}"`;

const placeName = (p: Place): string => `${p.table}.${p.column}`;

/** Whether a value is a binding's key with the scope on either side. */
const paired = (v: string): string => `position(${lit(PAIR)} in ${v}) > 0 and (split_part(${v}, ${lit(PAIR)}, 1) = $2 or substr(${v}, position(${lit(PAIR)} in ${v}) + 1) = $2)`;

/** A binding's key with the scope moved on each side that names it. */
function pairMoved(key: string, from: string, to: string): string {
  const at = key.indexOf(PAIR);
  const side = (id: string): string => (id === from ? to : id);
  return `${side(key.slice(0, at))}${PAIR}${side(key.slice(at + 1))}`;
}

/** Moves one place from `from` to `to`; answers the rows moved and the rows that stayed because the new id holds its own. */
async function movePlace(tx: Db, orgId: string, p: Place, from: string, to: string): Promise<{ moved: number; stayed: number }> {
  if ('events' in p) return { moved: p.events === 'delegation' ? await moveDelegations(tx, orgId, from, to) : await moveItems(tx, orgId, from, to, p.events), stayed: 0 };
  const total = await moveValue(tx, orgId, p, from, to);
  if (!('pair' in p) || !p.pair) return total;
  const t = q(p.table);
  const c = q(p.column);
  const keys =
    'field' in p
      ? await tx.query<{ v: string }>(`select distinct e ->> ${lit(p.field)} as v from ${t}, jsonb_array_elements(${c}) e where org_id = $1 and ${paired(`(e ->> ${lit(p.field)})`)} order by 1`, [orgId, from])
      : await tx.query<{ v: string }>(`select distinct ${c} as v from ${t} where org_id = $1 and ${paired(c)} order by 1`, [orgId, from]);
  for (const { v } of keys) {
    const one = await moveValue(tx, orgId, p, v, pairMoved(v, from, to));
    total.moved += one.moved;
    total.stayed += one.stayed;
  }
  return total;
}

/** Moves one value a place holds to another. */
async function moveValue(tx: Db, orgId: string, p: Exclude<Place, { events: unknown }>, from: string, to: string): Promise<{ moved: number; stayed: number }> {
  const t = q(p.table);
  const c = q(p.column);
  if ('field' in p) {
    const probe = JSON.stringify([{ ...(p.when ?? {}), [p.field]: from }]);
    const match = [`e ->> ${lit(p.field)} = $2`, ...Object.entries(p.when ?? {}).map(([k, v]) => `e ->> ${lit(k)} = ${lit(v)}`)].join(' and ');
    const rows = await tx.query<{ n: number }>(
      `with moved as (
         update ${t} set ${c} = (select coalesce(jsonb_agg(case when ${match} then jsonb_set(e, array[${lit(p.field)}], to_jsonb($3::text)) else e end order by n), '[]'::jsonb)
                                   from jsonb_array_elements(${c}) with ordinality x(e, n))
          where org_id = $1 and ${c} @> $4::jsonb returning 1)
       select count(*)::int as n from moved`,
      [orgId, from, to, probe],
    );
    return { moved: rows[0]?.n ?? 0, stayed: 0 };
  }
  const was = 'prefix' in p ? `${p.prefix}${from}` : from;
  const now = 'prefix' in p ? `${p.prefix}${to}` : to;
  // What would clash: a history the new id already has, or a row it already holds by the same key.
  const clash = 'whole' in p ? `exists (select 1 from ${t} n where n.org_id = $1 and n.${c} = $3)` : p.key ? `exists (select 1 from ${t} n where n.org_id = $1 and n.${c} = $3${p.key.map((k) => ` and n.${q(k)} is not distinct from o.${q(k)}`).join('')})` : 'false';
  const rows = await tx.query<{ moved: number; stayed: number }>(
    `with moved as (update ${t} o set ${c} = $3 where o.org_id = $1 and o.${c} = $2 and not ${clash} returning 1)
     select (select count(*)::int from moved) as moved, (select count(*)::int from ${t} o where o.org_id = $1 and o.${c} = $2 and ${clash}) as stayed`,
    [orgId, was, now],
  );
  return { moved: rows[0]?.moved ?? 0, stayed: rows[0]?.stayed ?? 0 };
}

/** The shares with the scope's own under its new id; two scopes that became one hold both of theirs. */
function sharesMoved(s: Shares, from: string, to: string): Shares {
  const { [from]: mine = 0, ...rest } = s;
  return { ...rest, [to]: (rest[to] ?? 0) + mine };
}

/** Each item that names the scope, as what it serves or among its teams' shares, takes the new id as an event of the hub's; one thrown away keeps what it held. */
async function moveItems(tx: Db, orgId: string, from: string, to: string, what: 'item' | 'shares'): Promise<number> {
  const ids = (await tx.query<{ id: string }>(`select id from items where org_id = $1 and ${what === 'item' ? 'scope = $2' : 'shares ? $2'} order by id`, [orgId, from])).map((r) => r.id);
  if (!ids.length) return 0;
  await lockItems(tx, ids);
  const kinds = new Map<string, { def: KindDef; members: Members } | undefined>();
  let moved = 0;
  for (const id of ids) {
    const before = await stateById(tx, id, true);
    if (!before || (what === 'item' ? before.scope !== from : !(from in before.shares))) continue;
    if (!kinds.has(before.kindId)) {
      const kind = await kindById(tx, before.kindId);
      kinds.set(before.kindId, kind ? { def: kind.definition, members: await membersOf(tx, orgId, kind.definition) } : undefined);
    }
    const kind = kinds.get(before.kindId);
    if (!kind) continue;
    await append(tx, { orgId, itemId: id, before, data: what === 'item' ? { type: 'scoped', scope: to } : { type: 'allocated', shares: sharesMoved(before.shares, from, to) }, actor: HUB, key: undefined, answer: `${before.key}: the catalog reads its scope ${from} as ${to} now`, named: (x) => namedBy(kind.def, x, kind.members) });
    moved += 1;
  }
  return moved;
}

/** Each delegation over the scope is over the new id, as a `moved` event of the hub's: what an agent was given holds for the same scope. */
async function moveDelegations(tx: Db, orgId: string, from: string, to: string): Promise<number> {
  const ids = (await tx.query<{ id: string }>('select id from standing_delegations where org_id = $1 and scope = $2 order by number', [orgId, from])).map((r) => r.id);
  for (const id of ids) await appendStanding(tx, orgId, id, await standingById(tx, id, true), { type: 'moved', scope: to }, { userId: null, agentId: null });
  return ids.length;
}

/** A fixed word of the list above as a SQL literal. */
const lit = (word: string): string => `'${word.replace(/'/g, "''")}'`;

/** The governance a tree would hold were each moved scope under its new id: what a scope already holds under the new id stands. */
export function governanceMoved(s: GovernanceState, moves: ReadonlyMap<string, string>): GovernanceState {
  const at = (id: string): string => moves.get(id) ?? id;
  // What stands under an id nothing moved goes first, so it wins over what arrives.
  const order = <T,>(m: ReadonlyMap<string, T>): [string, T][] => [...[...m].filter(([id]) => !moves.has(id)), ...[...m].filter(([id]) => moves.has(id))];
  const topics = new Map<string, Record<string, TopicGrant>>();
  for (const [scope, held] of order(s.topics)) {
    const mine = { ...(topics.get(at(scope)) ?? {}) };
    for (const [topic, grant] of Object.entries(held)) mine[topic] ??= grant.owner !== undefined && moves.has(grant.owner) ? { ...grant, owner: at(grant.owner) } : grant;
    topics.set(at(scope), mine);
  }
  const rulesFrom = new Map<string, string>();
  for (const [scope, from] of order(s.rulesFrom)) if (!rulesFrom.has(at(scope)) && at(from) !== at(scope)) rulesFrom.set(at(scope), at(from));
  const homes = new Map<string, string>();
  for (const [scope, workspace] of order(s.homes)) if (!homes.has(at(scope))) homes.set(at(scope), workspace);
  return { topics, rulesFrom, homes };
}

/** The changes that turn one governance state into another. */
export function governanceDiff(before: GovernanceState, after: GovernanceState): GovernanceChange[] {
  const out = new Map<string, GovernanceChange>();
  const put = (c: GovernanceChange): void => void out.set(changeKey(c), c);
  for (const scope of new Set([...before.topics.keys(), ...after.topics.keys()])) {
    const was = before.topics.get(scope) ?? {};
    const now = after.topics.get(scope) ?? {};
    for (const topic of new Set([...Object.keys(was), ...Object.keys(now)])) if (JSON.stringify(was[topic]) !== JSON.stringify(now[topic])) put({ what: 'topic', scope, topic, grant: now[topic] ?? null });
  }
  for (const scope of new Set([...before.rulesFrom.keys(), ...after.rulesFrom.keys()])) if (before.rulesFrom.get(scope) !== after.rulesFrom.get(scope)) put({ what: 'rules_from', scope, from: after.rulesFrom.get(scope) ?? null });
  for (const scope of new Set([...before.homes.keys(), ...after.homes.keys()])) if (before.homes.get(scope) !== after.homes.get(scope)) put({ what: 'home', scope, workspace: after.homes.get(scope) ?? null });
  return [...out.values()];
}

/**
 * Moves what the hub keeps under each former id of `renamed` to the id the
 * scope has now. Call inside the transaction that replaces the tree, once
 * the new rows are in and before the old ones go. `present` is every id
 * the new tree holds: a former id that is still a scope of its own is no
 * move, and is left alone.
 */
export async function followMoved(tx: Db, orgId: string, renamed: readonly Renamed[], present: ReadonlySet<string>, log: Logger = silentLogger): Promise<Followed> {
  const asked = renamed.flatMap((r) => r.formerly.filter((f) => f !== r.id && !present.has(f)).map((from) => ({ from, to: r.id })));
  if (!asked.length) return NONE;
  const done = new Set((await tx.query<{ was: string; became: string }>('select was, became from scope_moves where org_id = $1 and was = any($2::text[])', [orgId, [...new Set(asked.map((a) => a.from))]])).map((r) => `${r.was}\n${r.became}`));
  // One id is read as one scope: a catalog that gives two scopes the same former id names neither.
  const claims = new Map<string, Set<string>>();
  for (const a of asked) claims.set(a.from, (claims.get(a.from) ?? new Set()).add(a.to));
  const due = asked.filter((a) => !done.has(`${a.from}\n${a.to}`) && claims.get(a.from)!.size === 1);
  for (const [from, to] of claims) if (to.size > 1) log.warn('scopes.moved.unclear', { orgId, from, to: [...to] });
  if (!due.length) return NONE;
  const moves: { from: string; to: string; rows: number; kept: string[] }[] = [];
  const spaces = new Set<string>();
  for (const { from, to } of due) {
    for (const w of await tx.query<{ id: string }>('select id from workspaces where org_id = $1 and (scope = $2 or program = $2)', [orgId, from])) spaces.add(w.id);
    let rows = 0;
    const kept: string[] = [];
    for (const p of PLACES) {
      const { moved, stayed } = await movePlace(tx, orgId, p, from, to);
      rows += moved;
      if (stayed) kept.push(placeName(p));
    }
    await tx.query('insert into scope_moves (org_id, was, became) values ($1, $2, $3) on conflict (org_id, was) do update set became = excluded.became, at = now()', [orgId, from, to]);
    moves.push({ from, to, rows, kept });
    log.info('scopes.moved', { orgId, from, to, rows, ...(kept.length ? { kept } : {}) });
  }
  // Governance is a log of events (VAN-3091): a move is one more batch of them, by the hub, that an admin reads and may undo.
  const before = fold(await governanceEvents(tx, orgId));
  const changes = governanceDiff(before, governanceMoved(before, new Map(due.map((d) => [d.from, d.to]))));
  if (changes.length) await appendGovernance(tx, orgId, 'the hub', 'system', changes);
  // A space whose owner moved is judged by its kind's rules again, as when a person sets its scope.
  for (const id of spaces) await queueRules(tx, orgId, id);
  return { moves };
}
