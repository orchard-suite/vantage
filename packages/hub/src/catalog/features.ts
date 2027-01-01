/**
 * Domains and features, read live from the catalog (VAN-3211, ORC-1030).
 * Orrery holds what lasts: a program's domains, and in each the features
 * its repositories declare. Vantage keeps no list and no page of them
 * (VAN-5059): a piece of work names its features by key in its `feature`
 * label, or a domain alone in its `domain` label while no feature fits,
 * and every page that shows one reads its name, status, and place here,
 * as the person who reads it. A hub that reads no catalog, or a catalog
 * that does not answer, shows the keys alone.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { entityPage, readerFor, type Reader } from '../widgets/panel/orrery.ts';
import { catalogCall } from './ask.ts';
import { catalogAsk } from './setting.ts';

/** The catalog's kinds for a domain and a feature, as Muster offers them. */
export const DOMAIN_KIND = 'sw_domain';
export const FEATURE_KIND = 'sw_feature';

/** Where a feature stands, as its repository's file says. */
export type FeatureStatus = 'planned' | 'preview' | 'released' | 'retiring';
export const FEATURE_STATUS_WORDS: Readonly<Record<FeatureStatus, string>> = { planned: 'Planned', preview: 'Preview', released: 'Released', retiring: 'Retiring' };

export interface DomainFact {
  readonly key: string;
  readonly title: string;
  /** The team that owns it, by name. */
  readonly team?: string;
  readonly href?: string;
}

export interface FeatureFact {
  readonly key: string;
  readonly title: string;
  readonly status?: FeatureStatus;
  /** The release it arrived in. */
  readonly since?: string;
  /** Its doors, as `kind: value`. */
  readonly surfaces: readonly string[];
  /** The service that builds it, by its key. */
  readonly service?: string;
  readonly domain?: DomainFact;
  readonly href?: string;
}

/** What a list or a page needs: each feature and each domain it names, by key. */
export interface Facts {
  readonly features: ReadonlyMap<string, FeatureFact>;
  readonly domains: ReadonlyMap<string, DomainFact>;
}

export const NO_FACTS: Facts = { features: new Map(), domains: new Map() };

/** The most a read asks for: more than one program declares. */
const MOST = 2000;
/** The feature label's keys: a list joined by commas. */
export const keysOf = (v: unknown): string[] => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

const Rows = z.object({ rows: z.array(z.object({ key: z.string(), values: z.array(z.unknown()) }).loose()) }).loose();
const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : Array.isArray(v) && typeof v[0] === 'string' && v[0] ? v[0] : undefined);
const STATUSES = new Set<string>(Object.keys(FEATURE_STATUS_WORDS));

const FEATURE_COLUMNS = ['$key', 'title', 'status', 'since', 'surfaces', 'r:domain@$key', 'r:domain', 'r:domain.team', 'r:service@$key'] as const;
const DOMAIN_COLUMNS = ['$key', 'title', 'r:team'] as const;

function featureOf(r: Reader, values: readonly unknown[]): FeatureFact {
  const [key, title, status, since, surfaces, domainKey, domainTitle, team, service] = values;
  const k = String(key);
  const dk = text(domainKey);
  const s = text(status);
  const href = entityPage(r, FEATURE_KIND, k);
  const dHref = dk ? entityPage(r, DOMAIN_KIND, dk) : undefined;
  const t = text(team);
  const sv = text(service);
  return {
    key: k,
    title: text(title) ?? k,
    ...(s && STATUSES.has(s) ? { status: s as FeatureStatus } : {}),
    ...(text(since) ? { since: text(since)! } : {}),
    surfaces: Array.isArray(surfaces) ? surfaces.filter((x): x is string => typeof x === 'string') : [],
    ...(sv ? { service: sv } : {}),
    ...(dk ? { domain: { key: dk, title: text(domainTitle) ?? dk, ...(t ? { team: t } : {}), ...(dHref ? { href: dHref } : {}) } } : {}),
    ...(href ? { href } : {}),
  };
}

async function ask(r: Reader, kind: string, filter: unknown, columns: readonly string[]): Promise<readonly (readonly unknown[])[]> {
  const got = Rows.parse(await r.call('POST', `/v1/query?limit=${MOST}`, { sources: [{ blueprint: kind, filter }], columns }));
  return got.rows.map((x) => x.values);
}

/** Reads the facts of the features and domains named, as the person may see them; none when the hub reads no catalog or it does not answer. */
export async function factsOf(ctx: AppContext, p: Principal, features: readonly string[], domains: readonly string[] = []): Promise<Facts> {
  const fk = [...new Set(features)];
  const dk = [...new Set(domains)];
  if (!fk.length && !dk.length) return NO_FACTS;
  const r = await readerFor(ctx, p);
  if (!r) return NO_FACTS;
  try {
    const [fs, ds] = await Promise.all([
      fk.length ? ask(r, FEATURE_KIND, { field: '$key', op: 'in', value: fk }, FEATURE_COLUMNS) : [],
      dk.length ? ask(r, DOMAIN_KIND, { field: '$key', op: 'in', value: dk }, DOMAIN_COLUMNS) : [],
    ]);
    const feats = fs.map((v) => featureOf(r, v));
    const doms = new Map(feats.flatMap((f) => (f.domain ? [[f.domain.key, f.domain] as const] : [])));
    for (const v of ds) {
      const key = String(v[0]);
      const href = entityPage(r, DOMAIN_KIND, key);
      const t = text(v[2]);
      doms.set(key, { key, title: text(v[1]) ?? key, ...(t ? { team: t } : {}), ...(href ? { href } : {}) });
    }
    return { features: new Map(feats.map((f) => [f.key, f])), domains: doms };
  } catch (e) {
    ctx.log.warn('catalog.features', { error: e instanceof Error ? e.message : String(e) });
    return NO_FACTS;
  }
}

/** What a person opens from a feature: the guide page that explains it, and the product it belongs to, by name. */
export interface FeatureDoors {
  readonly guide?: string;
  readonly product?: string;
}

/** The kind a hub's guide pages have in the catalog, each joined to the features it explains. */
const GUIDE_KIND = 'vantage_guide_page';

/** Each feature's guide page and product. Asked apart from the facts, since a catalog that keeps no guide pages refuses the question, and a name must never be lost to it. */
export async function featureDoors(ctx: AppContext, p: Principal, features: readonly string[]): Promise<ReadonlyMap<string, FeatureDoors>> {
  const r = features.length ? await readerFor(ctx, p) : undefined;
  if (!r) return new Map();
  try {
    const rows = await ask(r, FEATURE_KIND, { field: '$key', op: 'in', value: [...new Set(features)] }, ['$key', 'r:domain.program', `r:<-${GUIDE_KIND}:features@url`]);
    return new Map(rows.map(([key, product, guide]) => [String(key), { ...(text(guide) ? { guide: text(guide)! } : {}), ...(text(product) ? { product: text(product)! } : {}) }]));
  } catch (e) {
    ctx.log.warn('catalog.doors', { error: e instanceof Error ? e.message : String(e) });
    return new Map();
  }
}

/** A program's domains and every feature in them, for a picker and a count; none when the hub reads no catalog. */
export async function programFeatures(ctx: AppContext, p: Principal, program: string): Promise<{ readonly domains: readonly DomainFact[]; readonly features: readonly FeatureFact[] } | undefined> {
  const r = await readerFor(ctx, p);
  if (!r) return undefined;
  try {
    const [ds, fs] = await Promise.all([ask(r, DOMAIN_KIND, { relation: 'program', target: program }, DOMAIN_COLUMNS), ask(r, FEATURE_KIND, { relation: 'domain', where: { relation: 'program', target: program } }, FEATURE_COLUMNS)]);
    const domains = ds.map((v): DomainFact => {
      const key = String(v[0]);
      const href = entityPage(r, DOMAIN_KIND, key);
      const t = text(v[2]);
      return { key, title: text(v[1]) ?? key, ...(t ? { team: t } : {}), ...(href ? { href } : {}) };
    });
    const features = fs.map((v) => featureOf(r, v));
    const byTitle = (a: { title: string }, b: { title: string }): number => a.title.localeCompare(b.title);
    return { domains: domains.sort(byTitle), features: features.sort(byTitle) };
  } catch (e) {
    ctx.log.warn('catalog.features', { program, error: e instanceof Error ? e.message : String(e) });
    return undefined;
  }
}

/** The key of every feature a program's repositories declare, read as the hub itself, for a push that no person asked for; none when the hub reads no catalog. */
export async function featureKeysOf(ctx: AppContext, orgId: string, program: string): Promise<string[]> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return [];
  const got = Rows.parse(await catalogCall(ctx, orgId, setting, 'POST', `/v1/query?limit=${MOST}`, { sources: [{ blueprint: FEATURE_KIND, filter: { relation: 'domain', where: { relation: 'program', target: program } } }], columns: ['$key'] }));
  return got.rows.map((x) => x.key);
}

/** Every feature and domain key the catalog holds, read as the hub itself. */
export interface Places {
  readonly features: readonly string[];
  readonly domains: readonly string[];
}

/** How long the hub keeps the keys: a feature a landing just declared is named within it. */
const PLACES_MS = 5 * 60_000;
const places = new WeakMap<object, Map<string, { readonly at: number; readonly keys: Places }>>();

/** The keys a commit or a write may name (VAN-3201); none when the hub reads no catalog or it does not answer. */
export async function allPlaces(ctx: AppContext, orgId: string): Promise<Places | undefined> {
  const setting = catalogAsk(ctx.config);
  if (!setting) return undefined;
  const held = places.get(ctx.config) ?? new Map<string, { readonly at: number; readonly keys: Places }>();
  places.set(ctx.config, held);
  const was = held.get(orgId);
  if (was && Date.now() - was.at < PLACES_MS) return was.keys;
  const read = async (kind: string): Promise<string[]> => Rows.parse(await catalogCall(ctx, orgId, setting, 'POST', `/v1/query?limit=${MOST}`, { sources: [{ blueprint: kind }], columns: ['$key'] })).rows.map((x) => x.key);
  try {
    const [features, domains] = await Promise.all([read(FEATURE_KIND), read(DOMAIN_KIND)]);
    held.set(orgId, { at: Date.now(), keys: { features, domains } });
    return { features, domains };
  } catch (e) {
    ctx.log.warn('catalog.places', { error: e instanceof Error ? e.message : String(e) });
    return was?.keys;
  }
}

/** The catalog key of the program a space serves: its program, else its own scope when that is one. A scope id may carry its kind (`program:beacon`); the key never does. */
export function programKey(ws: { readonly program?: string | null; readonly scope?: string | null }): string | undefined {
  const kind = 'program:';
  if (ws.program) return ws.program.startsWith(kind) ? ws.program.slice(kind.length) : ws.program;
  return ws.scope?.startsWith(kind) ? ws.scope.slice(kind.length) : undefined;
}

/** A key's last part, where the catalog did not answer its name. */
export const lastPart = (key: string): string => key.slice(key.lastIndexOf('/') + 1);

/** Where one piece of work sits: each feature it names, and the domain it names alone, by name where the catalog answers. */
export interface Sited {
  readonly features: readonly FeatureFact[];
  readonly domain?: DomainFact;
}

/** Where a piece of work sits, read live from its feature and domain labels; none when it names neither. */
export async function sitedOf(ctx: AppContext, p: Principal, labels: Readonly<Record<string, unknown>>): Promise<Sited | undefined> {
  const fk = keysOf(labels['feature']);
  const dk = keysOf(labels['domain']);
  if (!fk.length && !dk.length) return undefined;
  const facts = await factsOf(ctx, p, fk, dk);
  return { features: fk.map((k) => facts.features.get(k) ?? { key: k, title: lastPart(k), surfaces: [] }), ...(dk[0] ? { domain: facts.domains.get(dk[0]) ?? { key: dk[0], title: lastPart(dk[0]) } } : {}) };
}
