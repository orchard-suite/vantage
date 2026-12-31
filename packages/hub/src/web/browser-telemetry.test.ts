import { describe, expect, test } from 'bun:test';
import { bare, fakeFetch } from '../testing.ts';
import { MAX_BATCH_BYTES, ownBatch, WEB_APP_NAME } from './browser-telemetry.ts';

describe('browser telemetry', () => {
  test('a batch becomes the hub web client, with the signed-in user and never a claimed one', () => {
    const own = ownBatch(JSON.stringify({ meta: { app: { name: 'evil', version: '1' }, user: { email: 'claimed@example.com' } }, events: [] }), 'u1');
    expect(own?.meta).toEqual({ app: { name: WEB_APP_NAME, version: '1' }, user: { id: 'u1' } });
    expect(ownBatch(JSON.stringify({ meta: { user: { id: 'x' } } }), undefined)?.meta).toEqual({ app: { name: WEB_APP_NAME } });
    expect(ownBatch('[]', 'u1')).toBeNull();
    expect(ownBatch('not json', 'u1')).toBeNull();
  });

  test('the relay hands a batch to the collector with the key, and drops it without one', async () => {
    const collector = fakeFetch([{ match: 'faro.test', status: 200, json: {} }]);
    const relayed = await bare({ env: { FARO_URL: 'http://faro.test/collect', FARO_API_KEY: 'k' }, fetch: collector.fetch });
    const res = await relayed.app.request('/api/telemetry', { method: 'POST', body: JSON.stringify({ meta: { page: { url: 'http://hub.example/search?q=pay%20rise&in=x' } }, events: [], traces: [{ url: 'http://hub.example/api/v1/palette?q=pay+rise' }] }) });
    expect(res.status).toBe(202);
    expect(collector.calls).toHaveLength(1);
    // The words of a search leave the hub in no telemetry (VAN-3127).
    expect(collector.calls[0]!.body).not.toContain('rise');
    expect(JSON.parse(collector.calls[0]!.body!).meta.page.url).toBe('http://hub.example/search?q=redacted&in=x');
    expect(JSON.parse(collector.calls[0]!.body!).meta.app.name).toBe(WEB_APP_NAME);

    const dropped = await bare();
    expect((await dropped.app.request('/api/telemetry', { method: 'POST', body: '{}' })).status).toBe(202);
    expect((await dropped.app.request('/api/telemetry', { method: 'POST', body: '[]' })).status).toBe(400);
    expect((await dropped.app.request('/api/telemetry', { method: 'POST', body: 'x'.repeat(MAX_BATCH_BYTES + 1) })).status).toBe(413);
  });
});
