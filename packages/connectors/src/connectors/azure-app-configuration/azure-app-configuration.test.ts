import { expect, test } from 'bun:test';
import { BatchSchema } from '../../batch.ts';
import { drain, fixtureFetch, fixtureContext } from '../../testing.ts';
import { AzureAppConfigurationConfigSchema, createAzureAppConfigurationConnector, keysIn } from './azure-app-configuration.ts';

const flag = (id: string, enabled: boolean): string => JSON.stringify({ id, enabled, conditions: { client_filters: [] } });

test('App Configuration feature flags that name items are read as switches, each label mapped to its tier, page by page, with the store\'s token', async () => {
  // a work tag names items apart by spaces, commas, or semicolons, in any case; anything else is not a key
  {
    expect(keysIn('SW-12, plan-3;SW-12  nothing')).toEqual(['SW-12', 'PLAN-3']);
    expect(keysIn(undefined)).toEqual([]);
  }
  // every label is read, the label maps to a tier once, and a flag that names no item is left out and counted
  {
    const f = fixtureFetch('', [
      { match: 'after=abc', json: { items: [{ key: '.appconfig.featureflag/search', label: null, value: flag('search', true), tags: { work: 'SW-14' }, last_modified: '2026-11-03T10:00:00Z' }] } },
      { match: '/kv?key=.appconfig.featureflag%2F*&label=*', json: { items: [
        { key: '.appconfig.featureflag/checkout-v2', label: 'Prod', value: flag('checkout-v2', true), tags: { Work: 'SW-12' }, last_modified: '2026-11-02T10:00:00Z' },
        { key: '.appconfig.featureflag/checkout-v2', label: 'Test', value: flag('checkout-v2', false), tags: { work: 'SW-12' }, last_modified: '2026-11-01T10:00:00Z' },
        { key: '.appconfig.featureflag/maintenance', label: 'Prod', value: flag('maintenance', false), tags: {}, last_modified: '2026-11-01T10:00:00Z' },
      ], '@nextLink': '/kv?key=.appconfig.featureflag%2F*&label=*&api-version=1.0&after=abc' } },
    ]);
    const scopes: string[] = [];
    const connector = createAzureAppConfigurationConnector(async (scope) => (scopes.push(scope), 'tok'));
    const config = AzureAppConfigurationConfigSchema.parse({ stores: ['https://shop.azconfig.io'], tiers: { prod: 'production' } });
    const ctx = fixtureContext(config, f.fetch);
    const [batch] = await drain(connector.discover(ctx));
    expect(BatchSchema.safeParse(batch).success).toBe(true);
    expect(batch!.switches!.map(({ id, name, label, tier, on, items, at }) => [id, name, label, tier, on, items, at])).toEqual([
      ['shop.azconfig.io/checkout-v2@Prod', 'checkout-v2', 'Prod', 'production', true, ['SW-12'], '2026-11-02T10:00:00.000Z'],
      ['shop.azconfig.io/checkout-v2@Test', 'checkout-v2', 'Test', undefined, false, ['SW-12'], '2026-11-01T10:00:00.000Z'],
      ['shop.azconfig.io/search@', 'search', '', undefined, true, ['SW-14'], '2026-11-03T10:00:00.000Z'],
    ]);
    expect(scopes).toEqual(['https://azconfig.io/.default']);
    expect(f.calls[0]!.headers.authorization).toBe('Bearer tok');
    expect(ctx.log.records.some((r) => r.message === 'azure app configuration switches read' && (r.fields as { unnamed: number }).unnamed === 1)).toBe(true);
  }
});
