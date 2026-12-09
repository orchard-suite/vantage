import { describe, expect, test } from 'bun:test';
import { testApp, headVersionOf } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const MAP = (withSeam: boolean) => `title: Map
nodes:
  - { id: users, name: Users }
views:
  - id: whole
    title: The Whole Map
${withSeam ? '  - id: seam\n    title: The Seam\n' : ''}`;

describe('every document of a workspace, listed and checked (VANW-912)', () => {
  test('the outline pages through every document, and one call checks them all', async () => {
    const t = await testApp();
    const me = await t.bearer('reader', { admin: true });
    const ws = String((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) })).body['slug']);
    const create = (body: Record<string, unknown>) => t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify(body) });
    expect((await create({ yaml: MAP(true) })).status).toBe(201);
    expect((await create({ yaml: 'title: Guide\nviews:\n  - { id: guide, kind: doc, title: Guide, file: pages/guide.md }\n', pages: { 'pages/guide.md': 'See [the seam](view:map>seam).' } })).status).toBe(201);
    for (let i = 0; i < 130; i++) expect((await create({ yaml: `title: Shelf ${String(i).padStart(3, '0')} of the long workspace\nnodes:\n  - { id: a, name: A }\n` })).status).toBe(201);
    // The map loses the view the guide names; the save warns and goes on.
    expect((await t.json(`/api/v1/workspaces/${ws}/documents/map`, { method: 'PUT', headers: me.headers, body: JSON.stringify({ yaml: MAP(false), expectedVersion: await headVersionOf(t, ws, 'map') }) })).status).toBe(200);
    const a = await agent(t, me.headers);

    const first = await a.call('vantage_outline', { address: ws });
    const more = /documents 1 to (\d+) of 132 shown\. more: vantage_outline (\S+)/.exec(first);
    expect(more).not.toBeNull();
    // Paging on reaches every document, each once.
    const seen = new Set(first.match(new RegExp(`^  ${ws}/\\S+`, 'gm')) ?? []);
    let next: string | undefined = more![2];
    for (let n = 0; next && n < 10; n++) {
      const page = await a.call('vantage_outline', { address: next });
      for (const line of page.match(new RegExp(`^  ${ws}/\\S+`, 'gm')) ?? []) seen.add(line);
      next = /more: vantage_outline (\S+)/.exec(page)?.[1];
    }
    expect(seen.size).toBe(132);

    const checked = await a.attempt('vantage_validate', { address: ws });
    expect(checked.isError).toBe(true);
    expect(checked.text).toContain(`${ws}: documents 1 to 132 of 132 checked; 1 fail`);
    expect(checked.text).toContain(`${ws}/guide: 1 error`);
    expect(checked.text).toContain('map>seam');
    const later = await a.attempt('vantage_validate', { address: `${ws}#documents:100` });
    expect(later.text).toContain('documents 100 to 132 of 132 checked');
    await t.ctx.db.close();
  }, 60_000);
});
