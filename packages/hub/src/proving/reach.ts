/**
 * Which rows are one organization's, read from the database's own
 * foreign keys rather than from a list kept here, so a table a migration
 * adds is in it. A table with an `org_id` is its organization's by that
 * column; one with none is by the row it points at.
 */
import type { Db } from '../db/db.ts';

/** One table, and the SQL for its rows of the organization in `$1`. */
export interface OrgTable {
  readonly name: string;
  readonly mine: string;
  readonly columns: readonly { readonly name: string; readonly type: string }[];
}

interface Link {
  readonly child: string;
  readonly parent: string;
  /** What the parent's delete does here: `n` empties the column, so the child may go after it. */
  readonly act: string;
  readonly column: string;
  readonly to: string;
}

const q = (name: string): string => `"${name}"`;

/** Every table that holds an organization's rows, a table that points at another before it. */
export async function orgTables(db: Db): Promise<OrgTable[]> {
  const columns = await db.query<{ t: string; c: string; type: string }>(
    `select c.relname as t, a.attname as c, format_type(a.atttypid, null) as type
       from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where c.relnamespace = current_schema()::regnamespace and c.relkind in ('r', 'p') and not c.relispartition order by c.relname, a.attnum`,
  );
  const links = await db.query<Link>(
    `select ch.relname as child, pa.relname as parent, k.confdeltype as act, ca.attname as "column", ta.attname as "to"
       from pg_constraint k join pg_class ch on ch.oid = k.conrelid join pg_class pa on pa.oid = k.confrelid
       join pg_attribute ca on ca.attrelid = ch.oid and ca.attnum = k.conkey[1] join pg_attribute ta on ta.attrelid = pa.oid and ta.attnum = k.confkey[1]
      where k.contype = 'f' and ch.relnamespace = current_schema()::regnamespace and not ch.relispartition and array_length(k.conkey, 1) = 1 and ch.oid <> pa.oid`,
  );
  const byTable = new Map<string, { name: string; type: string }[]>();
  for (const c of columns) byTable.set(c.t, [...(byTable.get(c.t) ?? []), { name: c.c, type: c.type }]);
  const mine = new Map<string, string>();
  for (const [t, cols] of byTable) if (t !== 'orgs' && cols.some((c) => c.name === 'org_id')) mine.set(t, 'org_id = $1');
  // The event log is read by item (VAN-3122), so its rows are their items' rows.
  mine.set('item_events', 'item_id in (select id from item_rows where org_id = $1)');
  for (let grew = true; grew; ) {
    grew = false;
    for (const l of links) {
      const of = mine.get(l.parent);
      if (!of || mine.has(l.child) || l.child === 'orgs') continue;
      mine.set(l.child, `${q(l.column)} in (select ${q(l.to)} from ${q(l.parent)} where ${of})`);
      grew = true;
    }
  }
  // A child goes before its parent. A link the parent's delete empties orders nothing, unless it is how the child's rows are known.
  const before = new Map<string, Set<string>>();
  for (const l of links) {
    if (!mine.has(l.child) || !mine.has(l.parent)) continue;
    if (l.act === 'n' && !mine.get(l.child)!.includes(`from ${q(l.parent)} `)) continue;
    before.set(l.parent, (before.get(l.parent) ?? new Set()).add(l.child));
  }
  const out: OrgTable[] = [];
  const state = new Map<string, 'open' | 'done'>();
  const visit = (t: string): void => {
    if (state.has(t)) return;
    state.set(t, 'open');
    for (const child of before.get(t) ?? []) visit(child);
    state.set(t, 'done');
    out.push({ name: t, mine: mine.get(t)!, columns: byTable.get(t)! });
  };
  for (const t of [...mine.keys()].sort()) visit(t);
  return out;
}
