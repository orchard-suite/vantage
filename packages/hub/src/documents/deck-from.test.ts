import { describe, expect, test } from 'bun:test';
import { TOOL_DOOR } from '@vantage/mcp';
import { parseDeck } from '@vantage/render';
import { putSecret } from '../secrets.ts';
import { fakeFetch, testApp } from '../testing.ts';
import { agent } from '../mcp/testing.ts';
import { deckFromReport, deckFromStatus } from './deck-from.ts';
import type { StatusEdition } from '../status/edition.ts';

const LAYOUT = `---
data:
  suites: { query: q_8f2c }
  flaky: { tool: flaky_tests, entity: repo:api }
---

# Weekly test automation

What ran across the team's suites this week.

\`\`\`stats
data: suites
items:
  - { name: failed, title: Failed, of: sum, column: failed, better: down, good: 0, bad: 10 }
\`\`\`

\`\`\`narrative
data: [suites]
instruction: Say how the week went.
\`\`\`

## By suite

\`\`\`chart
type: delta
title: Failures by suite
data: suites
x: title
y: failed
\`\`\`

\`\`\`scorecard
title: Suites
data: suites
label: title
columns: [pass_rate]
health:
  pass_rate: { good: 95, bad: 90 }
\`\`\`
`;

const EDITION = { title: 'Weekly test automation', number: 7, publishedAt: '2026-11-27T15:00:00.000Z', blocks: [{ kind: 'heading' }, { kind: 'stats' }, { kind: 'narrative', text: 'A quiet week. The api suite failed twice.' }] };

describe('a deck made from what was published', () => {
  test('an Orrery report becomes a cover, its prose, and a slide a block, each bound to the data set of its name in the newest edition', () => {
    const made = deckFromReport(LAYOUT, EDITION, 'catalog', 'weekly');
    expect(made.data).toEqual({ suites: { source: 'catalog', report: 'weekly', set: 'suites' }, flaky: { source: 'catalog', report: 'weekly', set: 'flaky' } });
    const deck = parseDeck(made.markdown, () => undefined, { names: new Set(Object.keys(made.data)), rows: () => undefined });
    expect(deck.problems).toEqual([]);
    expect(deck.slides.map((s) => [s.title, s.layout])).toEqual([
      ['Weekly test automation', 'cover'],
      ['Weekly test automation', 'stats'],
      ['Weekly test automation', 'statement'],
      ['Failures by suite', 'chart'],
      ['Suites', 'table'],
    ]);
    expect(deck.slides[0]!.paragraphs).toEqual(["What ran across the team's suites this week.", 'Edition 7, published 2026-11-27']);
    expect(deck.slides[2]!.paragraphs).toEqual(['A quiet week. The api suite failed twice.']);
    // A deck has no edition before; a delta reads as bars, and the report's judging stays the report's.
    expect(deck.slides[3]!.chart!.type).toBe('bars');
    expect(made.markdown).not.toContain('health');
  });

  test('a status edition becomes its words, a slide a heading, and its facts by kind, each proof in the notes', () => {
    const e: StatusEdition = {
      scope: 'payments', number: 3, state: 'published', since: null, until: '2026-11-27T00:00:00.000Z', ownerId: null, writtenBy: null, writtenAgent: null, publishedBy: null, publishedAt: '2026-11-27T12:00:00.000Z',
      words: 'Checkout got faster [shipped:SW-12].\n\n## Next\n\n- Split the store.\n- Retire the old queue.',
      facts: [{ id: 'shipped:SW-12', kind: 'shipped', line: 'SW-12 Faster checkout shipped 2026-11-20; proof: 2 commits landed (`SW-12`)', address: 'SW-12' }],
    };
    const made = deckFromStatus(e, 'Payments');
    const deck = parseDeck(made.markdown, () => undefined);
    expect(deck.problems).toEqual([]);
    expect(deck.slides.map((s) => s.title)).toEqual(['Payments status, edition 3', 'Summary', 'Next', 'Shipped']);
    expect(deck.slides[1]!.paragraphs).toEqual(['Checkout got faster SW-12.']);
    expect(deck.slides[3]!.bullets).toEqual([{ text: 'SW-12 Faster checkout shipped 2026-11-20', level: 0 }]);
    expect(deck.slides[3]!.notes).toBe('shipped:SW-12: SW-12');
  });

  test('the action reads the report through the workspace\'s Orrery source and writes the deck into a document', async () => {
    const fake = fakeFetch([
      { match: '/v1/reports/weekly/versions/2', json: { layout: LAYOUT } },
      { match: '/v1/reports/weekly/editions/7', json: { content: EDITION, data: {} } },
      { match: '/v1/reports/weekly', json: { versions: [{ version: 2 }], editions: [{ number: 7 }] } },
    ]);
    const t = await testApp({ fetch: fake.fetch });
    const me = await t.bearer('author', { admin: true });
    const team = await t.json('/api/v1/workspaces', { method: 'POST', headers: me.headers, body: JSON.stringify({ name: 'Quality' }) });
    const ws = String(team.body['slug']);
    const wsId = (await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [ws]))[0]!.id;
    await t.ctx.db.query(`insert into sources (id, org_id, workspace_id, name, slug, connector, config, client_id, enabled) values ('s1', 'default', $1, 'Catalog', 'catalog', 'orrery', '{"url":"https://orrery.example.com","token":"orrery-token"}', 'c1', true)`, [wsId]);
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, 'default', 'orrery-token', 'tok-1');
    const a = await agent(t, me.headers);
    const said = await a.call(TOOL_DOOR, { tool: 'vantage_deck_from', arguments: { from: 'report:catalog/weekly', to: `${ws}/quality`, view: 'weekly' } });
    expect(said).toContain('deck weekly: 5 slides from report:catalog/weekly, its blocks bound to suites, flaky');
    const yaml = await a.call('vantage_read', { addresses: [`${ws}/quality`] });
    expect(yaml).toContain('report: weekly');
    expect(await a.call('vantage_read', { addresses: [`${ws}/quality/pages/weekly.md`] })).toContain('```chart');
  });
});
