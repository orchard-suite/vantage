/** Every table of the hub has a kind in the catalog, is part of one, or says why it has none (ORC-1001). */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { BLUEPRINTS } from './kinds.ts';
import { COVERAGE } from './coverage.ts';

describe('what the catalog holds of each table', () => {
  test('every table and view has an answer, and no answer names a table that is gone or a kind the hub does not offer', async () => {
    const { ctx: { db } } = await bare();
    const tables = (await db.query<{ name: string }>("select c.relname as name from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'p', 'v') and not c.relispartition and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e') order by 1")).map((r) => r.name);
    expect(tables.filter((t) => !(t in COVERAGE))).toEqual([]);
    expect(Object.keys(COVERAGE).filter((t) => !tables.includes(t))).toEqual([]);
    const kinds = new Set([...BLUEPRINTS.map((b) => b.id), 'vantage_person']);
    for (const [table, c] of Object.entries(COVERAGE)) {
      const named = 'kind' in c ? c.kind : 'in' in c ? c.in : null;
      if (named) expect({ table, kind: kinds.has(named) }).toEqual({ table, kind: true });
    }
  });
});
