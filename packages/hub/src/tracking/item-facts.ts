/**
 * Each item's kept facts (VAN-3123 point 1): the items above it, the scope
 * and program it falls under, the space it sits in, whether an open go
 * holds it (its own or one above it), where it stands for a person who wants to start work, and its
 * horizon (horizon.ts). They are worked out once,
 * when what they read changes, and every page reads them.
 *
 * `workOut` is the one function that writes them, from the rules a row
 * worked out from nothing reads (`READINESS_RULE`, `goesHolding`), so the
 * two never differ. The read model works them out
 * in the feed's order, one worker at a time: it is the authority. A save
 * works out the rows it reaches itself before it answers, so a person sees
 * their own change at once; and a change that is no event on the feed (a
 * kind's moves, a space's scope, a record ruled, a run ended) leaves a mark
 * through a trigger, which the facts pass reads.
 *
 * Each row keeps the feed position it was worked out at. The pass writes a
 * row at or below its own position; a save only below its own, so the pass
 * wins a tie and nothing old lands on something newer.
 */
import type { Db } from '../db/db.ts';
import { keptSql, type Model } from '../models/model.ts';
import { feedBound } from './feed.ts';
import { DATE_WAIT, READINESS_RULE, type Readiness } from './facts.ts';
import { goesHolding } from './go.ts';
import { PART_CLOCK, PARTS_SQL } from './item-parts.ts';
import { horizonFrom, horizonRule } from './horizon.ts';

export const FACTS_MODEL = 'item-facts';
/** The shape the rows are kept in; a change works every row out again. */
const FACTS_VERSION = 7;
/** The rows a save works out itself before it answers; past this, its own items, and the pass the rest. */
export const SAVE_ROWS = 50;
/** Items worked out in one statement. */
const CHUNK = 1_000;
/** Marks the facts pass reads at once. */
const MARKS = 2_000;
/** The rows the facts pass works out in one transaction; the rest wait in `item_fact_rows`, so a migration or a fold gets its turn between two. */
export const PASS_ROWS = 250;
/** Events folded at once: a stretch is one transaction, and each event may reach many rows. */
const FACTS_STRETCH = 250;
/** The most levels walked up from an item: past any real tree, so a loop of links ends. */
const DEPTH = 50;

/** Whether the facts are kept at this shape, as SQL a statement works out once. */
export const KEPT = keptSql({ name: FACTS_MODEL, version: FACTS_VERSION });

/** The place of the item (aliased `a`) by the rule: its own scope, else its space's, else its native space's; with `program`, the program its space serves. */
const ruleOf = (a: string, what: 'place' | 'program'): string =>
  what === 'place'
    ? `coalesce(${a}.scope, (select coalesce(uw.scope, us.scope) from workspaces uw left join workspaces us on us.id = uw.sister_id where uw.id = ${a}.workspace_id))`
    : `(select coalesce(uw.program, us.program) from workspaces uw left join workspaces us on us.id = uw.sister_id where uw.id = ${a}.workspace_id)`;

/**
 * Whether the item (aliased `a`) of organization `org` falls under one of
 * the scopes `scopes`, or its space serves one of the programs `programs`
 * (each SQL that gives a text array, the same for every row). The items
 * that do are read once by index from the kept facts and looked up as a
 * set; until the facts are first kept at this shape, each item's place is
 * worked out by the rule. The test sits in a `case`, so the planner keeps
 * the set a lookup and never joins it row by row on a guess.
 */
/**
 * The ids of the items `underSql` holds, read by index from the kept facts,
 * as a SQL array; true only once the facts are kept at this shape (`KEPT`).
 * A read that would walk a long run of rows to test each against the set
 * finds the rows of these items by their own index instead.
 */
export const underIds = (org: string, scopes: string, programs: string, most?: number): string =>
  `array(select uf.item_id from item_facts uf where uf.org_id = ${org} and (uf.scope = any(${scopes}) or uf.program = any(${programs}))${most ? ` limit ${most}` : ''})`;

export function underSql(org: string, scopes: string, programs?: string, a = 'i'): string {
  const facts = programs ? `(uf.scope = any(${scopes}) or uf.program = any(${programs}))` : `uf.scope = any(${scopes})`;
  const rule = programs ? `(${ruleOf(a, 'place')} = any(${scopes}) or ${ruleOf(a, 'program')} = any(${programs}))` : `${ruleOf(a, 'place')} = any(${scopes})`;
  return `(case when ${KEPT} then ${a}.id in (select uf.item_id from item_facts uf where uf.org_id = ${org} and ${facts}) else coalesce(${rule}, false) end)`;
}

/** The scope the item (aliased `a`) falls under, from its kept facts by its key, else by the rule; for a test against another row's scope. */
export const placeSql = (a = 'i'): string => `coalesce((select pf.scope from item_facts pf where pf.item_id = ${a}.id and ${KEPT}), ${ruleOf(a, 'place')})`;

/**
 * Where the item (aliased `i`, its kind `k`) stands, as one word, from its
 * kept facts by its key (VAN-5084). The list's start grouping, its counts,
 * its filter, and an item's own page read this one column. An item with no
 * kept row yet (made a moment ago off a request, or before the facts are
 * first kept) is worked out by the rule itself.
 */
export const READINESS_SQL = `coalesce((select rf.ready from item_facts rf where rf.item_id = i.id and ${KEPT}), ${READINESS_RULE})`;

/** The same word where the read has joined the item's facts row as `f`, so a read of many rows looks each up once. */
export const readinessJoined = (f: string): string => `case when ${f}.ready is not null and ${KEPT} then ${f}.ready else ${READINESS_RULE} end`;

/** The horizon of the item aliased `a` (horizon.ts): its kept fact, else the rule. */
export const horizonSql = (a = 'i'): string => horizonFrom(KEPT, a);

/**
 * Whether the facts are kept at this shape or a later one. A later shape
 * still keeps where each item stands, so a process a deploy has not yet
 * replaced reads them while the next version's processes keep them.
 */
const KEPT_SINCE = `exists (select 1 from feed_bookmarks b where b.name = '${FACTS_MODEL}' and b.version >= ${FACTS_VERSION})`;

/** The databases whose facts are kept at this shape or later: once they are, they stay so. */
const keptIn = new WeakSet<Db>();

/** Whether the facts are kept at this shape or later in this database; asked of the database only until they are. */
export async function factsKept(db: Db): Promise<boolean> {
  if (keptIn.has(db)) return true;
  if (!(await db.query(`select 1 as x where ${KEPT_SINCE}`)).length) return false;
  keptIn.add(db);
  return true;
}

/**
 * Whether the item (aliased `i`, its kind `k`) of organization `org` stands
 * in one of `stands` (SQL that gives a text array, the same for every row).
 * Where the facts are kept (`factsKept`), the items that do are read once by
 * index and looked up as a set, never one item at a time: the items of the
 * spaces `spaces` names, when the list holds only items of those spaces, and
 * else of the whole organization. The set sits in a `case`, so a plan kept
 * for many calls holds it one hashed lookup. Until the facts are first kept,
 * each item is worked out by the rule. The statement carries the rule only
 * then: its price, though it never runs, moves the planner's other choices.
 */
export function readinessIn(kept: boolean, org: string, stands: string, spaces?: string): string {
  if (!kept) return `${READINESS_RULE} = any(${stands})`;
  const set = spaces ? `rf.workspace_id = any(${spaces})` : `rf.org_id = ${org}`;
  return `(case when ${KEPT_SINCE} then i.id in (select rf.item_id from item_facts rf where ${set} and rf.ready = any(${stands})) end)`;
}

/** Where one item stands now, read the way a list reads it. */
export async function readinessOf(db: Db, itemId: string): Promise<Readiness | undefined> {
  return (await db.query<{ r: Readiness }>(`select ${READINESS_SQL} as r from items i join item_kinds k on k.id = i.kind_id where i.id = $1`, [itemId]))[0]?.r;
}

/** Who writes: the pass at or below its position, a save only below its own. */
type Writer = 'pass' | 'save';

/** Each item's facts, from the rules a page reads, for the items in `free`: the columns of `item_facts`, then the parts it is a candidate of (item-parts.ts). */
const FRESH = `select i.id as item_id, i.org_id, coalesce(i.scope, w.scope, s.scope) as scope, coalesce(w.program, s.program) as program,
    exists ${goesHolding('i.id')} as held, ${READINESS_RULE} as ready, ${horizonRule('i')} as horizon,
    least(case when i.claim_until > now() then i.claim_until end, case when ${DATE_WAIT} then hub_day_starts(i.labels ->> 'start') end, ${PART_CLOCK}) as due_at,
    i.workspace_id,
    ${PARTS_SQL} as parts
  from items i join item_kinds k on k.id = i.kind_id left join workspaces w on w.id = i.workspace_id left join workspaces s on s.id = w.sister_id
  where i.id in (select item_id from free)`;

/** Every item above each item in `$1`, by its links up; `above` keeps the fewest levels between. */
const UP = `up (item_id, above_id, depth) as (
    select l.item_id, l.target, 1 from item_links l where l.rel = 'part-of' and l.item_id = any($1::text[])
    union select up.item_id, l.target, up.depth + 1 from up join item_links l on l.item_id = up.above_id and l.rel = 'part-of' where up.depth < ${DEPTH})`;

/** What a wait link (aliased `l`) names, as a thing and its ref. */
const WAIT_THING = `case when l.target like 'ticket:%' then 'source' when l.target like 'run:%' then 'run' when l.target like 'record:%' then 'record' when l.target like 'conflict:%' then 'conflict' else 'item' end`;
const WAIT_REF = `case when l.target like 'ticket:%' then split_part(l.target, ':', 2) when l.target like 'run:%' then split_part(l.target, '#', 2) when l.target like 'record:%' then substr(l.target, 8) when l.target like 'conflict:%' then substr(l.target, 10) else l.target end`;

/**
 * Everything each item written reads, as (thing, ref): itself and each
 * item above it, the plan it is in, its space and its sister, its asker, the item it came
 * from and that item's space and asker, what it
 * waits on, and the records it rests on. Its kind is read through its own
 * row, so a kind's change finds its items by their kind.
 */
const READS = `select distinct i.id as item_id, r.thing, r.ref from items i cross join lateral (
    select 'item' as thing, i.id as ref
    union select 'item', a.above_id from above a where a.item_id = i.id
    union select 'item', i.plan_id where i.plan_id is not null
    union select 'space', i.workspace_id
    union select 'space', w.sister_id from workspaces w where w.id = i.workspace_id and w.sister_id is not null
    union select 'user', i.asker_id where i.asker_id is not null
    union select x.thing, x.ref from item_links cf join item_rows src on src.id = cf.target
      cross join lateral (values ('item', src.id), ('space', src.workspace_id), ('user', src.asker_id)) x(thing, ref)
      where cf.item_id = i.id and cf.rel = 'came-from' and x.ref is not null
    union select ${WAIT_THING}, ${WAIT_REF} from item_links l where l.item_id = i.id and l.rel = 'waits-on'
    union select 'record', d.target from item_links d where d.rel = 'decision' and (d.item_id = i.id or d.item_id = i.parent_id)
    union select 'record', c.target_id from links c where c.source_kind = 'item' and c.source_id = i.id and c.rel = 'cites' and c.target_id is not null
  ) r where i.id in (select item_id from w) and r.ref is not null`;

/**
 * One statement for a set of items: the rows the guard lets this writer
 * write (a save skips one another write holds, and the pass works it out),
 * each item's facts, the parts it is a candidate of, the items above it,
 * and what it reads, each changed only where it moved; an item gone or
 * discarded loses its rows. It marks the spaces the program read keeps
 * (program/cells.ts) that each item was in, is in, and sits under, and the
 * kind of each top it was and is under, whose lineup it keeps, read before
 * the statement moved them.
 */
const workOutSql = (by: Writer, free: string): string => {
  const guard = by === 'pass' ? '<=' : '<';
  return `with recursive ${UP},
    free as materialized (${free}),
    gone as (delete from item_facts f where f.item_id in (select item_id from free) and f.position ${guard} $2::bigint and not exists (select 1 from items i where i.id = f.item_id) returning f.item_id),
    fresh as (${FRESH}),
    w as (insert into item_facts (item_id, org_id, scope, program, held, ready, horizon, due_at, workspace_id, position) select f.item_id, f.org_id, f.scope, f.program, f.held, f.ready, f.horizon, f.due_at, f.workspace_id, $2::bigint from fresh f order by f.item_id
      on conflict (item_id) do update set org_id = excluded.org_id, scope = excluded.scope, program = excluded.program, held = excluded.held, ready = excluded.ready, horizon = excluded.horizon, due_at = excluded.due_at, workspace_id = excluded.workspace_id, position = excluded.position
      where item_facts.position ${guard} excluded.position returning item_id),
    parts as (select f.item_id, x.part, f.org_id, f.scope, f.program, f.workspace_id from fresh f cross join unnest(f.parts) x(part) where f.item_id in (select item_id from w)),
    parts_out as (delete from item_parts p where p.item_id in (select item_id from gone) or (p.item_id in (select item_id from w) and not exists (select 1 from parts x where x.item_id = p.item_id and x.part = p.part))),
    parts_in as (insert into item_parts (item_id, part, org_id, scope, program, workspace_id) select item_id, part, org_id, scope, program, workspace_id from parts
      on conflict (item_id, part) do update set org_id = excluded.org_id, scope = excluded.scope, program = excluded.program, workspace_id = excluded.workspace_id
      where (item_parts.org_id, item_parts.scope, item_parts.program, item_parts.workspace_id) is distinct from (excluded.org_id, excluded.scope, excluded.program, excluded.workspace_id)),
    above as (select item_id, above_id, min(depth)::int as depth from up where above_id <> item_id and item_id in (select item_id from w) group by 1, 2),
    above_out as (delete from item_above a where a.item_id in (select item_id from gone) or (a.item_id in (select item_id from w) and not exists (select 1 from above b where b.item_id = a.item_id and b.above_id = a.above_id))),
    above_in as (insert into item_above (item_id, above_id, depth) select item_id, above_id, depth from above on conflict (item_id, above_id) do update set depth = excluded.depth where item_above.depth <> excluded.depth),
    cells as (insert into program_cell_marks (workspace_id, org_id) select distinct x.ws, x.org from (
        select p.workspace_id as ws, p.org_id as org from item_parts p where p.item_id in (select item_id from w union select item_id from gone)
        union select f.workspace_id, f.org_id from fresh f where f.item_id in (select item_id from w)
        union select u.workspace_id, u.org_id from above a join items u on u.id = a.above_id
      ) x where x.ws is not null),
    lineups as (insert into program_cell_marks (kind_id, org_id) select distinct u.kind_id, u.org_id from item_rows u join item_kinds uk on uk.id = u.kind_id
      where u.parent_id is null and uk.root = 'roadmap-item' and (u.id in (select item_id from w union select item_id from gone)
        or u.id in (select o.above_id from item_above o where o.item_id in (select item_id from w union select item_id from gone)) or u.id in (select above_id from above))),
    reads as (${READS}),
    reads_out as (delete from item_fact_reads r where r.item_id in (select item_id from gone) or (r.item_id in (select item_id from w) and not exists (select 1 from reads x where x.item_id = r.item_id and x.thing = r.thing and x.ref = r.ref))),
    reads_in as (insert into item_fact_reads (item_id, thing, ref) select item_id, thing, ref from reads on conflict do nothing)
  select item_id from w`;
};
const PASS_SQL = workOutSql('pass', 'select unnest($1::text[]) as item_id');
/**
 * A save writes in two statements, each its own transaction. The first
 * takes the rows there are, and waits for none. The second adds the rows
 * there are not, and may wait for another write that adds the same one, so
 * it holds no row that write could be waiting for.
 */
const SAVE_KEPT_SQL = workOutSql('save', 'select item_id from item_facts where item_id = any($1::text[]) for update skip locked');
const SAVE_NEW_SQL = workOutSql('save', 'select x.item_id from unnest($1::text[]) x(item_id) where not exists (select 1 from item_facts f where f.item_id = x.item_id)');

/** Works out the facts of these items and writes them at `position`, where the guard lets this writer; answers the ids it wrote. */
export async function workOut(db: Db, ids: readonly string[], position: number, by: Writer): Promise<string[]> {
  const written: string[] = [];
  const all = [...new Set(ids)].sort();
  for (let at = 0; at < all.length; at += CHUNK) {
    const ids = all.slice(at, at + CHUNK);
    const write = async (sql: string, some: readonly string[]): Promise<string[]> => (await db.query<{ item_id: string }>(sql, [some, position])).map((r) => r.item_id);
    if (by === 'pass') {
      written.push(...(await write(PASS_SQL, ids)));
      continue;
    }
    const kept = new Set(await write(SAVE_KEPT_SQL, ids));
    const rest = ids.filter((id) => !kept.has(id));
    written.push(...kept, ...(rest.length ? await write(SAVE_NEW_SQL, rest) : []));
  }
  return written;
}

/**
 * The items whose facts read what moved: items written (each itself, and
 * each row that reads it, as every item under it does), and the things a
 * mark names; then every item above each of them, by its links now and as
 * the facts last kept them, since an epic's horizon is read from the work
 * under it.
 */
export async function reaching(db: Db, items: readonly string[], marks: readonly { readonly thing: string; readonly ref: string }[] = []): Promise<string[]> {
  const by = (thing: string): string[] => [...new Set(marks.filter((m) => m.thing === thing).map((m) => m.ref))];
  const touched = [...new Set([...items, ...by('item')])];
  const rows = await db.query<{ id: string }>(
    `select unnest($1::text[]) as id
     union select r.item_id from item_fact_reads r where r.thing = 'item' and r.ref = any($1::text[])
     union select i.id from item_rows i where i.kind_id = any($2::text[])
     union select i.id from item_rows i where i.workspace_id = any($3::text[])
     union select i.id from item_rows i where i.asker_id = any($4::text[])
     union select r.item_id from item_fact_reads r join unnest($5::text[], $6::text[]) m(thing, ref) on r.thing = m.thing and r.ref = m.ref`,
    [touched, by('kind'), by('space'), by('user'), marks.filter((m) => m.thing !== 'item').map((m) => m.thing), marks.filter((m) => m.thing !== 'item').map((m) => m.ref)],
  );
  const ids = rows.map((r) => r.id);
  if (!ids.length) return ids;
  const above = await db.query<{ id: string }>(
    `with recursive up (id, depth) as (
       select l.target, 1 from item_links l where l.rel = 'part-of' and l.item_id = any($1::text[])
       union select l.target, up.depth + 1 from up join item_links l on l.item_id = up.id and l.rel = 'part-of' where up.depth < ${DEPTH})
     select id from up union select a.above_id from item_above a where a.item_id = any($1::text[])`,
    [ids],
  );
  return [...new Set([...ids, ...above.map((r) => r.id)])];
}

/** The read model: each stretch of the feed works out the rows that read what it touched. */
export const itemFacts: Model = {
  name: FACTS_MODEL,
  version: FACTS_VERSION,
  stretch: FACTS_STRETCH,
  async fold(tx, from, to) {
    const touched = await tx.query<{ item_id: string }>('select distinct item_id from item_events where position > $1 and position <= $2', [from, to]);
    if (!touched.length) return;
    await workOut(tx, await reaching(tx, touched.map((t) => t.item_id)), to, 'pass');
  },
  async rebuild(tx, at) {
    await tx.query('delete from item_fact_reads');
    await tx.query('delete from item_parts');
    await tx.query('delete from item_above');
    await tx.query('delete from item_facts');
    const ids = (await tx.query<{ id: string }>('select id from items order by id')).map((r) => r.id);
    await workOut(tx, ids, at, 'pass');
    await tx.exec('analyze item_facts; analyze item_parts; analyze item_above; analyze item_fact_reads');
  },
};

/** What the facts pass did: rows it worked out, and whether more waits for it at once. */
export interface FactsPass {
  readonly rows: number;
  readonly more: boolean;
  /** When the next row's clock runs out, for the pass to wake then. */
  readonly due?: Date;
}

/**
 * The facts pass: the marks of changes that are no event on the feed, and
 * the rows whose clock ran out (a claim ended, the day it starts came).
 * It holds the model's bookmark while it works, so it never runs beside a
 * fold, and writes at the feed's bound: what it read holds every event up
 * to it. Before the model is first built, there is nothing to keep.
 *
 * One pass works out `PASS_ROWS` rows and ends. A mark that reaches more
 * than that leaves the rest in `item_fact_rows`, in the transaction that
 * takes the mark away, and the next passes take them from there: a row
 * marked again while it waits is worked out once.
 */
export async function factsPass(db: Db, size = PASS_ROWS): Promise<FactsPass> {
  return db.transaction(async (tx) => {
    const mark = await tx.query<{ position: string }>('select position from feed_bookmarks where name = $1 and version = $2 for update', [FACTS_MODEL, itemFacts.version]);
    if (!mark.length) return { rows: 0, more: false };
    const bound = await feedBound(tx);
    const marks = await tx.query<{ id: string; thing: string; ref: string }>('select id::text, thing, ref from item_fact_marks order by id limit $1', [MARKS]);
    const due = await tx.query<{ item_id: string }>('select item_id from item_facts where due_at <= now() order by due_at limit $1', [size]);
    const ids = new Set(due.map((d) => d.item_id));
    if (marks.length) for (const id of await reaching(tx, [], marks)) ids.add(id);
    const reached = [...ids];
    const now = reached.slice(0, size);
    const later = reached.slice(size);
    if (later.length) await tx.query('insert into item_fact_rows (item_id) select unnest($1::text[]) on conflict do nothing', [later]);
    const room = size - now.length;
    if (room) now.push(...(await tx.query<{ item_id: string }>('select item_id from item_fact_rows order by item_id limit $1', [room])).map((r) => r.item_id));
    const rows = now.length ? (await workOut(tx, now, bound, 'pass')).length : 0;
    if (now.length) await tx.query('delete from item_fact_rows where item_id = any($1::text[])', [now]);
    if (marks.length) await tx.query('delete from item_fact_marks where id = any($1::bigint[])', [marks.map((m) => m.id)]);
    const [next] = await tx.query<{ at: Date | null; waits: boolean }>('select (select min(due_at) from item_facts where due_at > now()) as at, exists (select 1 from item_fact_rows) as waits');
    return { rows, more: !!next?.waits || marks.length === MARKS || due.length === size, ...(next?.at ? { due: next.at } : {}) };
  });
}

/**
 * After a save has committed, and before it answers: the rows it reaches,
 * worked out at its own position when they are `SAVE_ROWS` or fewer, else
 * its own items alone. The pass works out the rest, and every row again.
 */
export async function savedFacts(db: Db, items: ReadonlyMap<string, number>): Promise<void> {
  if (!items.size) return;
  const position = Math.max(...items.values());
  const own = [...items.keys()];
  // Both in one trip: before the model is first built there is nothing to keep.
  const [kept, reached] = await Promise.all([db.query('select 1 as x from feed_bookmarks where name = $1 and version = $2', [FACTS_MODEL, itemFacts.version]), reaching(db, own)]);
  if (!kept.length) return;
  await workOut(db, reached.length <= SAVE_ROWS ? reached : own, position, 'save');
}

/** How far the facts are behind: marks not read yet and rows a mark reached that wait, and rows whose clock ran out more than a minute ago. */
export async function factsWaiting(db: Db): Promise<{ readonly marks: number; readonly overdue: number }> {
  const [row] = await db.query<{ marks: number; overdue: number }>("select ((select count(*) from item_fact_marks) + (select count(*) from item_fact_rows))::int as marks, (select count(*) from item_facts where due_at < now() - interval '1 minute')::int as overdue");
  return { marks: row?.marks ?? 0, overdue: row?.overdue ?? 0 };
}
