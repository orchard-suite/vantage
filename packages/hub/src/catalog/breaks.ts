/**
 * What breaks a record's rule now, read live from the catalog as the
 * person who reads the page (VAN-3211, ORC-1030). Trellis checks the
 * estate against the standard and keeps each failed check in the catalog
 * as a finding, which names the lines it judges; Vantage keeps no copy. A
 * hub that reads no catalog knows nothing of it, and a catalog that does
 * not answer in time is said so, never counted as none.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { entityPage, readerFor, type Reader } from '../widgets/panel/orrery.ts';
import { ASK_TIMEOUT_MS } from './ask.ts';
import { FEATURE_KIND, lastPart } from './features.ts';
import { among, countsBy, reachesOne, rowsOf } from './rows.ts';

/** The catalog's kind for one failed check, as Trellis writes them. */
export const FINDING_KIND = 'plat_finding';
const SERVICE_KIND = 'sw_service';
const REPOSITORY_KIND = 'sw_repository';

/** How long a page waits for the catalog here. */
const WAIT_MS = ASK_TIMEOUT_MS;
/** How long one person's counts are kept, so stepping through records asks once. */
const COUNTS_MS = 60_000;

/** The catalog knew nothing because it did not answer. */
export const SILENT = 'silent';

/** One service, or the thing itself where no service holds it, with what fails on it and the features that run on it. */
export interface BreakPlace {
  readonly name: string;
  readonly href?: string;
  readonly checks: number;
  /** How many of them are high or critical. */
  readonly high: number;
  /** Each check's reason once, as a sentence. */
  readonly says: readonly string[];
  readonly features: readonly string[];
}

export interface Breaks {
  readonly checks: number;
  /** Whether every place is a service. */
  readonly services: boolean;
  readonly places: readonly BreakPlace[];
  readonly features: number;
}

/** The lines one finding judges: a list, or one text of them joined by commas. */
export const linesOf = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(linesOf) : typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

/** How many findings judge each line. */
export function tally(groups: readonly { readonly value: unknown; readonly count: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const g of groups) for (const line of new Set(linesOf(g.value))) out.set(line, (out.get(line) ?? 0) + g.count);
  return out;
}

const kept = new WeakMap<object, Map<string, { readonly at: number; readonly counts: Promise<ReadonlyMap<string, number>> }>>();

/** How many checks fail for each line of the standard, as this person may see them; undefined when the hub reads no catalog. */
export async function breakCounts(ctx: AppContext, p: Principal): Promise<ReadonlyMap<string, number> | typeof SILENT | undefined> {
  const r = await readerFor(ctx, p, WAIT_MS);
  if (!r) return undefined;
  const held = kept.get(ctx.config) ?? new Map<string, { at: number; counts: Promise<ReadonlyMap<string, number>> }>();
  kept.set(ctx.config, held);
  const who = `${p.orgId}\n${p.userId}`;
  const was = held.get(who);
  const fresh = was && Date.now() - was.at < COUNTS_MS ? was : { at: Date.now(), counts: countsBy(r.call, FINDING_KIND, 'line').then(tally) };
  held.set(who, fresh);
  try {
    return await fresh.counts;
  } catch (e) {
    if (held.get(who) === fresh) held.delete(who);
    ctx.log.warn('catalog.breaks', { error: e instanceof Error ? e.message : String(e) });
    return SILENT;
  }
}

/** A record's count under its key and every key it held before. */
export const countOf = (counts: ReadonlyMap<string, number>, names: readonly string[]): number => names.reduce((n, x) => n + (counts.get(x) ?? 0), 0);

const first = (v: unknown): string | undefined => (Array.isArray(v) ? first(v[0]) : typeof v === 'string' && v.trim() ? v.trim() : undefined);
const sentence = (s: string): string => `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}`;

const COLUMNS = ['$key', 'title', 'line', 'rule', 'severity', 'detail', 'subject', 'r:sw_service@$key', 'r:sw_service', 'r:sw_repository@$key', `r:${FEATURE_KIND}`] as const;
const URGENT = new Set(['high', 'critical']);

interface Found {
  readonly key: string;
  readonly rule: string;
  readonly says: string;
  readonly high: boolean;
  readonly place: string;
  readonly name: string;
  readonly href?: string;
  readonly service?: string;
  readonly feature?: string;
}

function foundOf(r: Reader, v: readonly unknown[]): Found {
  const [key, title, , rule, severity, detail, subject, service, serviceTitle, repository, feature] = v;
  const s = first(service);
  const repo = first(repository);
  const name = first(serviceTitle) ?? (s ? lastPart(s) : undefined) ?? (repo ? lastPart(repo) : undefined) ?? first(subject) ?? first(title) ?? String(key);
  const href = s ? entityPage(r, SERVICE_KIND, s) : repo ? entityPage(r, REPOSITORY_KIND, repo) : entityPage(r, FINDING_KIND, String(key));
  const f = first(feature);
  return { key: String(key), rule: first(rule) ?? '', says: sentence(first(detail) ?? first(title) ?? 'A check fails'), high: URGENT.has(first(severity)?.toLowerCase() ?? ''), place: s ?? repo ?? name, name, ...(href ? { href } : {}), ...(s ? { service: s } : {}), ...(f ? { feature: f } : {}) };
}

/** What fails against a record now, by the service it fails on, the most features first. */
export async function breaksOf(ctx: AppContext, p: Principal, names: readonly string[]): Promise<Breaks | typeof SILENT | undefined> {
  const r = await readerFor(ctx, p, WAIT_MS);
  if (!r) return undefined;
  try {
    const rows = (await Promise.all(names.map((n) => rowsOf(r.call, FINDING_KIND, [{ field: 'line', op: 'contains', value: n }], COLUMNS)))).flat();
    // The catalog matches part of a text, so BEA-300 would bring BEA-3001's: the line is read again here.
    const found = [...new Map(rows.filter((v) => linesOf(v[2]).some((l) => names.includes(l))).map((v) => foundOf(r, v)).map((f) => [f.key, f])).values()];
    const services = [...new Set(found.flatMap((f) => f.service ?? []))];
    const runs = services.length ? await rowsOf(r.call, FEATURE_KIND, [reachesOne('service', [among('$key', services)])], ['title', 'r:service@$key']) : [];
    const by = new Map<string, Set<string>>();
    const put = (place: string, feature: string): void => void by.set(place, (by.get(place) ?? new Set()).add(feature));
    for (const [title, service] of runs) if (first(title)) for (const s of Array.isArray(service) ? service : [service]) put(String(s), first(title)!);
    for (const f of found) if (f.feature) put(f.place, f.feature);
    const places = new Map<string, Found[]>();
    for (const f of found) places.set(f.place, [...(places.get(f.place) ?? []), f]);
    const list = [...places].map(([place, fs]): BreakPlace => {
      const reasons = new Map<string, string>();
      for (const f of fs) if (!reasons.has(f.rule)) reasons.set(f.rule, f.says);
      return { name: fs[0]!.name, ...(fs[0]!.href ? { href: fs[0]!.href } : {}), checks: fs.length, high: fs.filter((f) => f.high).length, says: [...new Set(reasons.values())], features: [...(by.get(place) ?? [])].sort((a, b) => a.localeCompare(b)) };
    });
    return {
      checks: found.length,
      services: found.every((f) => f.service),
      places: list.sort((a, b) => b.features.length - a.features.length || b.high - a.high || b.checks - a.checks || a.name.localeCompare(b.name)),
      features: list.reduce((n, x) => n + x.features.length, 0),
    };
  } catch (e) {
    ctx.log.warn('catalog.breaks', { error: e instanceof Error ? e.message : String(e) });
    return SILENT;
  }
}
