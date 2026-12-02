/** A space opens on its landing: its work by state, now and next, and what it decided lately (VAN-5010). */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../decisions/test-kit.ts';
import { dayOf } from '../day.ts';
import { put } from '../tracking/write.ts';

const ROADMAP = `title: Shop roadmap
kind: { prefix: SR, name: Shop roadmap, base: roadmap-item }
views: []
`;

describe('the space landing', () => {
  test('draws a bar of its items by state, its accepted records, and the now and next groups', async () => {
    const s = await seeded();
    expect((await s.t.json(`/api/v1/workspaces/${s.ws.slug}/documents`, { method: 'POST', headers: s.me.headers, body: JSON.stringify({ yaml: ROADMAP }) })).status).toBe(201);
    await put(s.t.ctx, s.me.principal, { kind: 'SR', title: 'Orders reach the new store', owner: 'me', labels: { horizon: 'now' } }, 'a');
    await put(s.t.ctx, s.me.principal, { kind: 'SR', title: 'Refunds go through the same API', owner: 'me', labels: { horizon: 'next' } }, 'b');
    const record = await s.create({ status: 'accepted', decidedOn: dayOf() });
    // Decided lately looks two weeks back: an older record is in the registry, not here.
    const old = await s.create({ status: 'accepted', decidedOn: '2026-01-05' });

    const html = await (await s.t.app.request(`/w/${s.ws.slug}`, { headers: s.me.headers })).text();
    expect(html).toContain('<b>0 of 2 items</b> shipped');
    expect(html).toContain('class="sp-bar" role="img" aria-label="0 of 2 shipped"');
    const now = html.slice(html.indexOf('id="sp-now"'), html.indexOf('id="sp-next"'));
    expect(now).toContain('Orders reach the new store');
    expect(now).not.toContain('Refunds go through the same API');
    expect(html.slice(html.indexOf('id="sp-next"'))).toContain('Refunds go through the same API');
    const decided = html.slice(html.indexOf('id="sp-decided"'), html.indexOf('id="sp-shipped"'));
    expect(decided).toContain(`/decisions/${record.ref}`);
    expect(decided).not.toContain(`/decisions/${old.ref}`);
    // Now leads, under the bar.
    expect(html.indexOf('id="sp-now"')).toBeLessThan(html.indexOf('id="sp-decided"'));
    // The strip under the bar jumps to each group.
    expect(html).toContain('<a href="#sp-now">');
    // The space's lines sit under it in the Spaces panel, and its Room is the current one.
    expect(html).toContain(`<a class="nv" href="/w/${s.ws.slug}" aria-current="page"><svg`);
    expect(html).toContain(`href="/w/${s.ws.slug}?tab=decisions`);
  });
});
