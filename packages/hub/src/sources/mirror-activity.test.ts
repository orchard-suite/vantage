/**
 * A mirrored item's last activity is its tracker's own last change, never
 * the time its mirror read it, so a mirror that reads every ticket again
 * moves no item and leaves a quiet one quiet. A mirrored kind takes its
 * stale days from the mapping, as its locked document cannot be edited.
 */
import { describe, expect, test } from 'bun:test';
import { kindFlow } from '../forecast/read.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { f, MAPPING, seeded, ticket, type Mirrored } from './mirror-kit.ts';

const put = (s: Mirrored, mapping: string) => s.t.json(`/api/v1/workspaces/${s.mirror}/mirror`, { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ connector: 'jira', kind: 'shop', mapping }) });
const times = async (s: Mirrored, key: string) => (await s.t.ctx.db.query<{ tracked: string | null; active: string }>("select to_char(tracked_at at time zone 'UTC', 'YYYY-MM-DD') as tracked, to_char(active_at at time zone 'UTC', 'YYYY-MM-DD') as active from items where key = $1", [key]))[0]!;
const quiet = async (s: Mirrored): Promise<string[]> => ((await s.t.json(`/api/v1/items?query=${encodeURIComponent('is: quiet')}`, { headers: s.ada.headers })).body['rows'] as { key: string }[]).map((r) => r.key).sort();

describe("a mirrored item's activity is its tracker's", () => {
  test('a read again moves nothing, a later change in the tracker moves it, and the kind is quiet past the stale days its mapping names', async () => {
    const s = await seeded();
    const r = await put(s, `${MAPPING}stale_days: { shop: 5 }\n`);
    expect(r.status).toBe(200);
    expect(r.body['declared']).toEqual(['shop-jira/shop: stale_days 5']);
    const org = (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id;
    expect((await kindNamed(s.t.ctx.db, org, 'shop-jira/shop'))!.definition.staleDays).toBe(5);

    await s.push([ticket('SHOP-1'), ticket('SHOP-2', { updated: new Date(Date.now() - 86_400_000).toISOString() })]);
    expect(await times(s, 'SHOP-1')).toEqual({ tracked: '2026-01-02', active: '2026-01-02' });
    // Read again whole, nothing in the tracker moved: the item keeps its activity, and it is still quiet.
    expect(await s.push([ticket('SHOP-1')])).toMatchObject({ changed: 0, unchanged: 1 });
    expect(await times(s, 'SHOP-1')).toEqual({ tracked: '2026-01-02', active: '2026-01-02' });
    expect(await quiet(s)).toEqual(['SHOP-1']);

    // Only its tracker's time moved: no change to the item, but its activity follows.
    expect(await s.push([ticket('SHOP-1', { updated: new Date().toISOString() })])).toMatchObject({ changed: 0, unchanged: 1 });
    expect((await times(s, 'SHOP-1')).active).toBe(new Date().toISOString().slice(0, 10));
    expect(await quiet(s)).toEqual([]);
  });

  test("its flow runs from the day its tracker says work began, never the day it was copied", async () => {
    const s = await seeded();
    const ago = (days: number): string => new Date(Date.now() - days * 86_400_000).toISOString();
    // The states of the kind, by the names its tracker gives them.
    const status = (id: string, days: number, from: string, to: string) => ({ id, by: { login: 'acct-ada' }, at: ago(days), changes: [{ field: 'status', from, to }] });
    await s.push([ticket('SHOP-1', { created: ago(30), updated: ago(4), fields: { ...ticket('SHOP-1').fields, Status: f('Done') }, history: [status('h1', 10, 'Open', 'Doing'), status('h2', 4, 'Doing', 'Done')] })]);
    const org = (await s.t.ctx.db.query<{ org_id: string }>('select org_id from workspaces where id = $1', [s.workspaceId]))[0]!.org_id;
    const kind = (await kindNamed(s.t.ctx.db, org, 'shop-jira/shop'))!;
    expect(await kindFlow(s.t.ctx, kind)).toContain('1 done; cycle 50% 6 days, 85% 6 days (from 1)');
  });
});
