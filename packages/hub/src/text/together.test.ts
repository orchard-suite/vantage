import { describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

/** A pages document of one page, with no title of its own: it takes its page's heading. */
const PAGES = (slug: string) => `views:
  - id: ${slug}
    kind: doc
    title: ${slug}
    file: pages/${slug}.md
`;

describe('one write of new documents that link each other (VANW-911)', () => {
  test('saves them all, checked against each other, each titled by its first heading', async () => {
    const t = await testApp();
    const me = await t.bearer('reader', { admin: true });
    const ws = String((await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Team' }) })).body['slug']);
    const a = await agent(t, me.headers);
    const doc = (slug: string, text: string) => [
      { address: `${ws}/${slug}`, text: PAGES(slug) },
      { address: `${ws}/${slug}/pages/${slug}.md`, text },
    ];
    const saved = await a.call('vantage_write', { writes: [...doc('start', '# Start here\n\nThen [the plan](view:plan>plan).'), ...doc('plan', '# The plan\n\nBack to [the start](view:start>start).')] });
    expect(saved).toContain(`saved ${ws}/start`);
    expect(saved).toContain(`saved ${ws}/plan`);
    const outline = await a.call('vantage_outline', { address: ws });
    expect(outline).toContain(`${ws}/start  Start here`);
    expect(outline).toContain(`${ws}/plan  The plan`);
    // A link to a document neither the workspace nor the write holds is still refused.
    const refused = await a.attempt('vantage_write', { writes: doc('more', '# More\n\nSee [x](view:nowhere>x).') });
    expect(refused.text).toContain('was not saved');
    await t.ctx.db.close();
  });
});
