/** A space opens on its landing: its work by state, now and next, and what it decided lately (VAN-5010). */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../decisions/test-kit.ts';
import { put } from '../tracking/write.ts';

const ROADMAP = `title: Shop roadmap
kind: { prefix: SR, name: Shop roadmap, base: roadmap-item }
views: []
`;

describe('the space landing', () => {
  test('draws a bar of its items by state, the now and next lanes, and its accepted records', async () => {
    const s = await seeded();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ yaml: ROADMAP }) })).status).toBe(201);
    await put(s.t.ctx, s.me.principal, { kind: 'SR', title: 'Orders reach the new store', owner: 'me', labels: { horizon: 'now' } }, 'a');
    await put(s.t.ctx, s.me.principal, { kind: 'SR', title: 'Refunds go through the same API', owner: 'me', labels: { horizon: 'next' } }, 'b');
    const record = await s.create({ status: 'accepted' });

    const html = await (await s.t.app.request(`/w/${s.ws.slug}`, { headers: s.me.headers })).text();
    expect(html).toContain('class="sp-bar" role="img" aria-label="2 not started"');
    const now = html.slice(html.indexOf('aria-label="Now"'), html.indexOf('aria-label="Next"'));
    expect(now).toContain('Orders reach the new store');
    expect(now).not.toContain('Refunds go through the same API');
    expect(html.slice(html.indexOf('aria-label="Next"'))).toContain('Refunds go through the same API');
    expect(html.slice(html.indexOf('aria-label="Recently decided"'))).toContain(`/decisions/${record.ref}`);
    // The space's parts sit under it in the sidebar, and the landing is the current one.
    expect(html).toContain(`<a href="/w/${s.ws.slug}" aria-current="page"><svg`);
    expect(html).toContain(`href="/w/${s.ws.slug}?tab=decisions"`);
  });
});
