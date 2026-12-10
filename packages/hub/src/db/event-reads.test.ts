/** The check that the event log is read by item or by position (VAN-3122): it names a search across items and lets a read by item, by position, or by a key pass. */
import { describe, expect, test } from 'bun:test';
import { testContext } from '../testing.ts';
import { searchesOf } from './event-reads.ts';
import { eventOf, keyed } from '../models/event-keys.ts';

describe('reads of the event log', () => {
  test('a search inside event data across items is named; a read by item, by position, or by a key is not', async () => {
    const ctx = await testContext();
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
});
