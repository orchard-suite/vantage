/** The check that the event log is read by item or by position (VAN-3122): it names a search across items and lets a read by item, by position, or by a key pass. */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';
import { eventReadsChecked, searchesOf } from './event-reads.ts';
import { TestPool } from './test-pool.ts';
import { eventOf, keyed } from '../models/event-keys.ts';

describe('reads of the event log', () => {
  test('a search inside event data across items is named; a read by item, by position, or by a key is not', async () => {
    const { ctx } = await bare();
    const searches = async (sql: string, params: readonly unknown[]): Promise<string[]> => {
      await ctx.db.query('set enable_seqscan = off');
      const rows = await ctx.db.query<{ 'QUERY PLAN': { Plan: Parameters<typeof searchesOf>[0] }[] }>(`explain (format json) ${sql}`, params);
      return searchesOf(rows[0]!['QUERY PLAN'][0]!.Plan);
    };
    expect(await searches("select id from item_events where org_id = $1 and data ->> 'userId' = $2", ['default', 'u1'])).not.toEqual([]);
    expect(await searches("select id from item_events where org_id = $1 and type = 'ran' and at > now() - interval '7 days'", ['default'])).not.toEqual([]);
    expect(await searches('select id from item_events where item_id = $1 order by position', ['i1'])).toEqual([]);
    expect(await searches('select id from item_events where org_id = $1 and position > $2 order by position limit 10', ['default', 5])).toEqual([]);
    expect(searchesOf({ 'Node Type': 'Seq Scan', 'Relation Name': 'item_events_202612', Filter: "((\"position\" > COALESCE((InitPlan 2).col1, '0'::bigint)) AND (type = 'ran'::text))" })).toEqual([]);
    expect(await searches(`select e.id from ${keyed('$1', "'run:run-a'")} k ${eventOf('k', 'e')}`, ['default'])).toEqual([]);
  });

  test('a statement is judged the same after a busy test: a wiped database keeps the size of its indexes, and the planner prices a read by it', async () => {
    const pool = new TestPool();
    const busy = await pool.take();
    await busy.db.exec('set session_replication_role = replica');
    await busy.db.query("insert into item_events (id, org_id, item_id, kind_id, type, actor_kind, surface, data, answer) select 'e' || g, 'default', 'i' || (g % 7), 'k', 'asked', 'person', 'api', '{}'::jsonb, '' from generate_series(1, 60000) g");
    await busy.db.exec('set session_replication_role = default');
    await busy.db.close();
    const loan = await pool.take();
    const db = eventReadsChecked(loan.db, () => pool.planning());
    // An event read by position, and its ask by item.
    expect(await db.query("select e.position from item_events e join item_events a on a.item_id = e.item_id and a.type = 'asked' and a.data ->> 'id' = e.data ->> 'asked' where e.type = 'answered' and e.position <= $1", [0])).toEqual([]);
    await loan.db.close();
  });
});
