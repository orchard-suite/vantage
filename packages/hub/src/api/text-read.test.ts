/** GET /text/read answers the part an address names after #, as vantage_read does, so a run that reads by REST never takes a whole thing for one part. */
import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';

describe('GET /text/read', () => {
  test("reads a guide topic, a document's part, and an item's part; an unknown part is refused", async () => {
    const t = await testApp();
    const ada = await t.bearer('ada', { admin: true });
    const read = (address: string) => t.json(`/api/v1/text/read?address=${encodeURIComponent(address)}`, { headers: ada.headers });

    const whole = await read('guide');
    const topic = await read('guide#the-close-shipped-job');
    expect(topic.status).toBe(200);
    const text = topic.body['text'] as string;
    expect(text.startsWith('### The close-shipped job')).toBe(true);
    expect(text.length).toBeLessThan((whole.body['text'] as string).length / 20);
    expect(topic.body['address']).toBe('guide#the-close-shipped-job');

    const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    const made = await send('POST', '/workspaces', { name: 'Shop floor', slug: 'shop-floor' });
    expect(made.status).toBe(201);
    expect((await send('POST', '/workspaces/shop-floor/documents', { yaml: 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n' })).status).toBe(201);
    expect((await send('PUT', '/items', { kind: 'SW', title: 'Oil the press', body: 'Why.\n\n## Done when\n\n- The press runs quiet.\n' })).status).toBeLessThan(300);
    const criteria = await read('SW-1#criteria');
    expect(criteria.status).toBe(200);
    expect(criteria.body['text']).toContain('The press runs quiet');
    expect(criteria.body['text']).not.toContain('Why.');

    expect((await read('SW-1')).body['text']).toContain('Why.');
    expect((await read('guide#no-such-topic')).status).toBe(400);
  });
});
