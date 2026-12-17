/**
 * Feature switches from Azure App Configuration (VAN-3171): each store's
 * feature flags, under every label, as delivery evidence. A switch names
 * the items it ships in its `work` tag (any tag the binding names), keys
 * apart by spaces or commas; one that names none is left out and counted.
 * Each label is mapped to the tier a delivery path names, once, by the
 * binding's `tiers`; a label it does not map goes with no tier, and the
 * hub reads it as a tier only when the organization holds one by that
 * name. A switch is on when its flag is enabled, for everyone or for the
 * audience its filters name. It reads as the connector's own app, else as
 * the machine signs in, with the App Configuration Data Reader role.
 */
import { z } from 'zod';
import { WORK_KEY, type Batch, type Switch } from '../../batch.ts';
import { fetchJson, type Connector, type ConnectorContext } from '../../connector.ts';
import { tierOf } from '../orrery/deployments.ts';

export const AzureAppConfigurationConfigSchema = z
  .object({
    stores: z.array(z.string().url()).min(1).max(100).describe("Each store's endpoint: https://<name>.azconfig.io"),
    tiers: z
      .record(z.string().min(1).max(100), z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'a tier is lower case letters, digits, and dashes'))
      .default({})
      .describe('Each label the stores use to the tier a delivery path names: { Prod: production, Test: test }. A label that is a tier already needs no entry'),
    tag: z.string().min(1).max(100).default('work').describe('The tag on a feature flag that names the items it ships, such as SW-12'),
  })
  .strict();

export type AzureAppConfigurationConfig = z.output<typeof AzureAppConfigurationConfigSchema>;

/** A token for a scope, for a run with no app identity: workload identity, managed identity, environment, or az login, in that order. */
export type AzureScopedToken = (scope: string, signal: AbortSignal) => Promise<string>;

export const defaultScopedToken: AzureScopedToken = async (scope, signal) => {
  const { DefaultAzureCredential } = await import('@azure/identity');
  return (await new DefaultAzureCredential().getToken(scope, { abortSignal: signal })).token;
};

const FLAGS = '.appconfig.featureflag/';

interface KeyValue {
  key: string;
  label?: string | null;
  value?: string | null;
  tags?: Record<string, string> | null;
  last_modified?: string | null;
}

interface Page {
  items: KeyValue[];
  '@nextLink'?: string;
}

/** The item keys a tag names, apart by spaces, commas, or semicolons; anything else is not a key. */
export function keysIn(tag: string | undefined): string[] {
  return [...new Set((tag ?? '').split(/[\s,;]+/).map((k) => k.trim().toUpperCase()).filter((k) => WORK_KEY.test(k)))].slice(0, 50);
}

/** A feature flag as a switch, or nothing when it names no item or cannot be read. */
export function switchOf(store: string, kv: KeyValue, config: AzureAppConfigurationConfig): Switch | undefined {
  const items = keysIn(Object.entries(kv.tags ?? {}).find(([k]) => k.toLowerCase() === config.tag.toLowerCase())?.[1]);
  if (!items.length || !kv.key.startsWith(FLAGS) || !kv.last_modified || Number.isNaN(Date.parse(kv.last_modified))) return undefined;
  let flag: { id?: unknown; enabled?: unknown };
  try {
    flag = JSON.parse(kv.value ?? '') as { id?: unknown; enabled?: unknown };
  } catch {
    return undefined;
  }
  const name = typeof flag.id === 'string' && flag.id ? flag.id : kv.key.slice(FLAGS.length);
  const label = kv.label ?? '';
  const tier = label ? tierOf(config.tiers, label.toLowerCase()) : undefined;
  const host = new URL(store).host;
  return { id: `${host}/${name}@${label}`.slice(0, 500), name: name.slice(0, 200), label: label.slice(0, 100), ...(tier ? { tier } : {}), on: flag.enabled === true, items, at: new Date(kv.last_modified).toISOString() };
}

/** Reads as the connector's own app when the runner signed in as it; otherwise as whatever the machine signs in as. */
export function createAzureAppConfigurationConnector(fallback: AzureScopedToken = defaultScopedToken): Connector<AzureAppConfigurationConfig> {
  return {
    id: 'azure-app-configuration',
    configSchema: AzureAppConfigurationConfigSchema,
    async *discover(ctx: ConnectorContext<AzureAppConfigurationConfig>): AsyncIterable<Batch> {
      const { config, log } = ctx;
      const switches: Switch[] = [];
      let read = 0;
      let unnamed = 0;
      for (const store of config.stores) {
        const origin = new URL(store).origin;
        const scope = `${origin.replace(/^https:\/\/[^.]+\./, 'https://')}/.default`;
        const token = ctx.identity ? await ctx.identity.token(scope) : await fallback(scope, ctx.signal);
        const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.microsoft.appconfig.kvset+json, application/problem+json' };
        for (let next: string | undefined = `/kv?key=${encodeURIComponent(FLAGS)}*&label=*&api-version=1.0`; next; ) {
          const page: Page = await fetchJson<Page>(ctx, `${origin}${next}`, { headers });
          for (const kv of page.items) {
            read++;
            const s = switchOf(store, kv, config);
            if (s) switches.push(s);
            else unnamed++;
          }
          next = page['@nextLink'];
        }
      }
      log.info('azure app configuration switches read', { stores: config.stores.length, read, kept: switches.length, unnamed });
      yield { source: 'azure-app-configuration', observed: ctx.now().toISOString(), entities: [], relations: [], ...(switches.length ? { switches: switches.slice(0, 2000) } : {}) };
    },
  };
}

export const azureAppConfigurationConnector = createAzureAppConfigurationConnector();
