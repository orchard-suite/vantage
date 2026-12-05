/** A mirror reads a ticket when its tracker says it changed, and its timed read becomes the net that reports what no event named. */
import { describe, expect, test } from 'bun:test';
import { jiraMirrorConnector } from '@vantage/connectors';
import { TEST_MODULE_ROLE } from '../testing.ts';
import { servedConfig } from '../scopes/catalog.ts';
import { sourceById } from './repo.ts';
import { seeded, ticket } from './mirror-kit.ts';
import { NET_MINUTES, restsOnEvents, TRACKER_EVENT } from './mirror-heard.ts';

async function hearing() {
  const s = await seeded({ connectors: [jiraMirrorConnector] });
  await s.t.ctx.db.query("update sources set every_minutes = 10, approval = 'approved' where id = 'jm1'");
  const admin = await s.t.bearer('admin', { admin: true });
  expect((await s.t.json('/api/v1/apps', { method: 'POST', headers: admin.headers, body: JSON.stringify({ clientId: 'tracker-client', name: 'Tracker forwarder', workspace: s.native, kinds: [] }) })).status).toBe(200);
  const app = await s.t.connector('tracker-client', { roles: [TEST_MODULE_ROLE] });
  let n = 0;
  const send = (data: unknown, source = 'app:tracker-client') => s.t.json('/api/v1/events', { method: 'POST', headers: { ...app, 'content-type': 'application/cloudevents+json' }, body: JSON.stringify({ specversion: '1.0', id: `t-${++n}`, source, type: TRACKER_EVENT, data }) });
  const served = async () => (await servedConfig(s.t.ctx, (await sourceById(s.t.ctx.db, 'jm1'))!)) as { keys?: string[]; keysOnly?: boolean };
  const heard = () => s.t.ctx.db.query<{ key: string; read: boolean }>('select key, read_at is not null as read from mirror_heard order by key');
  return { ...s, send, served, heard };
}

describe("a mirror reads a ticket when its tracker says it changed (VAN-3076)", () => {
  test("the tracker's event, from a registered app, names the tickets each live mirror of their project reads again", async () => {
    const s = await hearing();
    expect((await s.send({ site: 'https://example.atlassian.net', keys: ['SHOP-2'] }, 'app:someone-else')).status).toBe(403);
    expect((await s.send({ site: 'https://example.atlassian.net', keys: [] })).status).toBe(400);
    const r = await s.send({ site: 'https://EXAMPLE.atlassian.net/', keys: ['SHOP-2', 'shop-3', 'OTHER-1', 'not a key'] });
    expect(r.status).toBe(202);
    expect(r.body).toEqual({ event: 'heard', mirrors: 1, tickets: 2 });
    expect(await s.heard()).toEqual([{ key: 'SHOP-2', read: false }, { key: 'SHOP-3', read: false }]);
    const runs = await s.t.ctx.db.query<{ payload: { trigger: string } }>("select payload from jobs where kind = 'connector-run'");
    expect(runs.map((j) => j.payload.trigger)).toEqual(['event']);
    // Another site's tickets are no mirror's.
    expect((await s.send({ site: 'https://elsewhere.atlassian.net', keys: ['SHOP-2'] })).body).toEqual({ event: 'heard', mirrors: 0, tickets: 0 });
  });

  test('the run reads the named tickets alone between nets; each one it writes is read, and one heard after the run began still waits', async () => {
    const s = await hearing();
    await s.send({ site: 'https://example.atlassian.net', keys: ['SHOP-2', 'SHOP-3'] });
    // The first run is the net: the mirror has had none yet.
    const net = await s.served();
    expect(net).toMatchObject({ keys: ['SHOP-2', 'SHOP-3'] });
    expect(net.keysOnly).toBeUndefined();
    const between = await s.served();
    expect(between).toMatchObject({ keys: ['SHOP-2', 'SHOP-3'], keysOnly: true });
    const began = new Date(Date.now() - 60_000).toISOString();
    await s.t.ctx.db.query("update mirror_heard set heard_at = now() - interval '2 minutes' where key = 'SHOP-2'");
    const now = new Date().toISOString();
    await s.push([ticket('SHOP-2', { updated: now }), ticket('SHOP-3', { updated: now })], began);
    expect(await s.heard()).toEqual([{ key: 'SHOP-2', read: true }, { key: 'SHOP-3', read: false }]);
    expect((await s.served()).keys).toEqual(['SHOP-3']);
  });

  test('the timed read rests until the net is due, and the net reports each change no event named as missed', async () => {
    const s = await hearing();
    await s.send({ site: 'https://example.atlassian.net', keys: ['SHOP-2'] });
    await s.served();
    expect(await restsOnEvents(s.t.ctx.db, 'jm1')).toBe(true);
    expect(await restsOnEvents(s.t.ctx.db, 'jm1', Date.now() + NET_MINUTES * 60_000)).toBe(false);
    const now = new Date().toISOString();
    const r = await s.push([ticket('SHOP-2', { updated: now }), ticket('SHOP-4', { updated: now }), ticket('SHOP-5', { updated: '2026-01-02T00:00:00.000Z' })]);
    expect(r.missed).toEqual(['SHOP-4']);
    expect(r.warnings).toEqual(['1 changed tickets were read with no tracker event naming them: SHOP-4']);
    // Read again unchanged, as the net's overlap does, a ticket is no change and no miss.
    expect((await s.push([ticket('SHOP-4', { updated: now })])).missed).toEqual([]);
  });

  test('a mirror whose tracker sends no events reads on its interval as it always did', async () => {
    const s = await hearing();
    expect(await restsOnEvents(s.t.ctx.db, 'jm1')).toBe(false);
    const config = await s.served();
    expect(config.keys).toBeUndefined();
    expect(config.keysOnly).toBeUndefined();
    expect(await restsOnEvents(s.t.ctx.db, 'jm1')).toBe(false);
    expect((await s.push([ticket('SHOP-4', { updated: new Date().toISOString() })])).missed).toEqual([]);
  });
});
