import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { agent } from '../mcp/testing.ts';
import { testApp } from '../testing.ts';
import { capped, TooLarge } from '../blob/blob.ts';

const KIND = `title: Shop work
kind:
  prefix: SW
  name: Shop work
  base: work-item
views: []
`;

describe('files on items', () => {
  test('a file past the old 25 MB cap initiatives in and comes back whole, and its bytes live in the store, not the database', async () => {
    const t = await testApp();
    const me = await t.bearer('author');
    const hub = await agent(t, me.headers);
    await hub.call('vantage_write', { writes: [{ address: '~/shop-work', text: KIND }] });
    await hub.call('vantage_write', { writes: [{ address: 'SW', text: '---\ntitle: A recording\n---\n' }] });
    const bytes = new Uint8Array(40 * 1024 * 1024).map((_, i) => (i * 31) & 255);
    const sent = await t.app.request('/api/v1/items/AUTH-1/files?name=walkthrough.mp4', { method: 'POST', headers: { ...me.headers, 'content-type': 'video/mp4', 'idempotency-key': 'big-file' }, body: new Blob([bytes]).stream(), duplex: 'half' } as RequestInit);
    expect(sent.status).toBe(200);
    const [row] = await t.ctx.db.query<{ id: string; size: number; blob_key: string }>('select id, size, blob_key from item_files');
    expect(row!.size).toBe(bytes.length);
    const back = await t.app.request(`/api/v1/items/AUTH-1/files/${row!.id}`, { headers: me.headers });
    expect(back.headers.get('content-length')).toBe(String(bytes.length));
    const hash = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
    expect(hash(new Uint8Array(await back.arrayBuffer()))).toBe(hash(bytes));
    // The database holds the key and the size; no row of it is near the file's size.
    const [largest] = await t.ctx.db.query<{ n: number }>("select max(octet_length(data::text))::int as n from item_events where type = 'attached'");
    expect(largest!.n).toBeLessThan(1000);
  });

  test('a capped initiative errors past its limit, so a store keeps nothing', async () => {
    const over = capped(new Blob([new Uint8Array(11)]).stream(), 10);
    await expect(new Response(over).arrayBuffer()).rejects.toBeInstanceOf(TooLarge);
    expect((await new Response(capped(new Blob([new Uint8Array(10)]).stream(), 10)).arrayBuffer()).byteLength).toBe(10);
  });
});
