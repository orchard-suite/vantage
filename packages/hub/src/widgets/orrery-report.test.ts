/**
 * The report widget (VAN-5064 point 3) reads a report as the person who
 * opens the dashboard, by name through the catalog's `for=`, so each sees
 * only the reports and editions Orrery lets them read.
 */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, testApp } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { READS, memo, type WidgetEnv } from './read.ts';
import { readPanel } from './panel/read.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com/' };
const USD = { kind: 'currency', currency: 'USD', minor: true };
const PAGE = {
  report: { key: 'cloud-cost', title: 'Monthly cloud cost' },
  editions: [
    { number: 12, publishedAt: '2026-12-03T15:00:00Z', summary: 'Over budget.', period: '2026-11', headline: { spend: 6_420_000, share: 107 } },
    { number: 11, publishedAt: '2026-11-03T15:00:00Z', summary: 'Under budget.', period: '2026-10', headline: { spend: 5_310_000, share: 96.5 }, replaced: true },
    { number: 10, publishedAt: '2026-11-02T15:00:00Z', summary: 'Under budget.', period: '2026-10', headline: { spend: 5_300_000, share: 96.4 } },
  ],
  stats: [{ name: 'spend', title: 'Spend', format: USD }, { name: 'share', title: 'Of budget', unit: '%', decimals: 1 }],
};

describe('a pinned Orrery report', () => {
  test('reads as each person by name: one it is shared with sees its editions, one it is not sees that it is not theirs', async () => {
    const net = fakeFetch([
      { match: '/v1/reports/cloud-cost?for=ada%40example.com', json: PAGE },
      { match: '/v1/reports/cloud-cost?for=bo%40example.com', status: 404, json: { error: 'no such report' } },
    ]);
    const t = await testApp({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
    const ada = await t.bearer('ada');
    const bo = await t.bearer('bo');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
    const env = (who: { readonly principal: WidgetEnv['p'] }): WidgetEnv => ({ ctx: t.ctx, p: who.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: '2026-12-17', once: memo() });
    const slot = (size: 's' | 'l') => ({ kind: 'report' as const, size, ref: 'cloud-cost' });

    const small = await READS.report(env(ada), 's', 'cloud-cost', slot('s'));
    expect(small).toMatchObject({ title: 'Monthly cloud cost', href: 'https://orrery.example.com/reports/cloud-cost' });
    expect('editions' in small && small.editions.map((e) => [e.number, e.href, e.numbers.map((n) => n.text)])).toEqual([[12, 'https://orrery.example.com/reports/cloud-cost?edition=12', ['$64,200', '107.0%']]]);
    // Large puts the newest two side by side, past a revision a later one replaced.
    const large = await READS.report(env(ada), 'l', 'cloud-cost', slot('l'));
    expect('editions' in large && [large.editions.map((e) => e.number), large.compare]).toEqual([[12, 10], 'https://orrery.example.com/reports/cloud-cost?edition=12&compare=10']);

    expect(await READS.report(env(bo), 's', 'cloud-cost', slot('s'))).toEqual({ missing: 'cloud-cost is not a report you may read in Orrery' });
    expect(net.calls.every((c) => c.headers['authorization'] === 'Bearer ask-123')).toBe(true);
    await t.ctx.db.close();
  });
});

describe('a report section on a panel', () => {
  test('draws one section of the newest edition as Orrery writes it, with its edition, and says so in place when it has no such section', async () => {
    const SECTION = { report: { key: 'qa-weekly', title: 'QA weekly' }, edition: { number: 7, publishedAt: '2026-12-14T15:00:00Z' }, section: 'Open defects', markdown: '| Owner | Open |\n| --- | --- |\n| a | 3 |', sections: ['Open defects', 'Releases'] };
    const net = fakeFetch([
      { match: '/v1/reports/qa-weekly/section?name=open-defects&for=ada%40example.com', json: SECTION },
      { match: '/v1/reports/qa-weekly/section?name=Shipping&for=ada%40example.com', json: { ...SECTION, section: 'Shipping', markdown: null } },
      { match: '/v1/reports/qa-weekly/section?name=open-defects&for=bo%40example.com', status: 404, json: { error: 'no such report' } },
    ]);
    const t = await testApp({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
    const ada = await t.bearer('ada');
    const bo = await t.bearer('bo');
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
    const env = (who: { readonly principal: WidgetEnv['p'] }): WidgetEnv => ({ ctx: t.ctx, p: who.principal, inbox: () => Promise.reject(new Error('no inbox here')), day: '2026-12-17', once: memo() });
    const spec = (section: string) => ({ source: { report: { key: 'qa-weekly', section } }, view: { show: 'table' as const } });

    expect(await readPanel(env(ada), spec('open-defects'))).toMatchObject({ name: 'QA weekly: Open defects', note: SECTION.markdown, hint: 'Edition 7, Dec 14, 2026', href: 'https://orrery.example.com/reports/qa-weekly?edition=7' });
    expect(await readPanel(env(ada), spec('Shipping'))).toMatchObject({ note: 'Edition 7 of QA weekly has no section "Shipping". Its sections are "Open defects", "Releases".' });
    expect(await readPanel(env(bo), spec('open-defects'))).toEqual({ missing: 'qa-weekly is not a report you may read in Orrery, or it has no edition yet' });
    await t.ctx.db.close();
  });
});
