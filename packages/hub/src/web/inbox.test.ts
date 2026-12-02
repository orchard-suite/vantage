/** The Inbox is home: what waits on the reader opens in the pane beside the list (VAN-5010). */
import { describe, expect, test } from 'bun:test';
import { seeded } from '../decisions/test-kit.ts';

describe('the Inbox', () => {
  test('lists a record that waits on the reader, opens it in the pane, and its own page keeps the breadcrumb in the bar', async () => {
    const s = await seeded();
    const proposed = await s.create({ status: 'proposed', deciders: ['Nobody Here'] });
    const home = await (await s.t.app.request('/', { headers: s.me.headers })).text();
    expect(home).toContain('<h1>Inbox</h1>');
    expect(home).toContain('Waiting on you');
    expect(home).toContain(`href="/w/${s.ws.slug}/decisions/${proposed.ref}" data-pane`);
    expect(home).toContain('1 thing waits on you');

    const pane = await (await s.t.app.request(`/w/${s.ws.slug}/decisions/${proposed.ref}?pane=1`, { headers: s.me.headers })).text();
    expect(pane.startsWith('<div class="pane">')).toBe(true);
    expect(pane).not.toContain('<aside class="spaces"');
    expect(pane).toContain(proposed.title);

    const page = await (await s.t.app.request(`/w/${s.ws.slug}/decisions/${proposed.ref}`, { headers: s.me.headers })).text();
    const bar = page.slice(page.indexOf('<header class="topbar">'), page.indexOf('</header>', page.indexOf('<header class="topbar">')));
    expect(bar).toContain(`<b aria-current="page"><span class="key">${proposed.ref}</span></b>`);
    expect(page.slice(page.indexOf('<main'))).not.toContain('class="crumbs"');
  });

  test('says all clear when nothing waits, and the library moves to All documents', async () => {
    const s = await seeded();
    const record = await s.create();
    expect((await s.save(record.ref)).status).toBe(201);
    const home = await (await s.t.app.request('/', { headers: s.me.headers })).text();
    expect(home).toContain('Nothing waits on you');
    expect(home).toContain('href="/?show=all"');
  });
});
