/**
 * The work list by Domain › Feature (VAN-3211): each feature a group under
 * its domain, read live from the catalog (catalog/features.ts), with its
 * status and how much of it is open; its head opens a card of what the
 * catalog says of it beside what the list holds of it. An item groups under
 * the first feature it names; one that names a domain alone groups under
 * that domain with no feature yet; one that names neither comes last.
 */
import { FEATURE_STATUS_WORDS, keysOf, lastPart, type DomainFact, type Facts, type FeatureFact, type FeatureStatus } from '../catalog/features.ts';
import type { Cell, Group, GroupCard, GroupChip, Grouping } from './list/model.ts';
import type { ItemRow } from './work-source.ts';
import { plural } from './library.ts';

/** The prefix of a group that holds work naming a domain alone. */
const DOMAIN_ONLY = 'domain:';
const TONE: Readonly<Record<FeatureStatus, GroupChip['tone']>> = { planned: '', preview: 'info', released: 'ok', retiring: 'warn' };
const open = (r: ItemRow): boolean => r.class === 'not-started' || r.class === 'in-progress';

/** The group an item sits in: its first feature, else its domain alone, else none. */
export function featureGroupOf(labels: Readonly<Record<string, unknown>>): string {
  const first = keysOf(labels['feature'])[0];
  if (first) return first;
  const d = typeof labels['domain'] === 'string' ? labels['domain'].trim() : '';
  return d ? `${DOMAIN_ONLY}${d}` : '';
}

/** Every feature and domain key the rows name, for one read of the catalog. */
export function namedKeys(rows: readonly Pick<ItemRow, 'labels'>[]): { readonly features: string[]; readonly domains: string[] } {
  const features = rows.flatMap((r) => keysOf(r.labels['feature']));
  const domains = rows.flatMap((r) => (typeof r.labels['domain'] === 'string' && r.labels['domain'].trim() ? [r.labels['domain'].trim()] : []));
  return { features: [...new Set(features)], domains: [...new Set(domains)] };
}

/** The feature cell a row shows: Domain › Feature, with every other feature it names counted. */
export function featureCell(labels: Readonly<Record<string, unknown>>, facts: Facts): Cell | undefined {
  const keys = keysOf(labels['feature']);
  const f = keys[0] ? facts.features.get(keys[0]) : undefined;
  if (keys[0]) {
    const words = `${f?.domain ? `${f.domain.title} › ` : ''}${f?.title ?? lastPart(keys[0])}${keys.length > 1 ? ` +${keys.length - 1}` : ''}`;
    return { kind: 'text', text: words, tone: 'tag', title: keys.map((k) => facts.features.get(k)?.title ?? k).join(', ') };
  }
  const d = typeof labels['domain'] === 'string' ? labels['domain'].trim() : '';
  if (!d) return undefined;
  return { kind: 'text', text: `${facts.domains.get(d)?.title ?? lastPart(d)} › no feature yet`, tone: 'tag', title: d };
}

/** The service a feature is built in, without its forge: orchard-suite/vantage/packages/server. */
const builtIn = (service: string): string => service.replace(/^[^/]+\//, '');

/** What a feature's head opens: the catalog's facts beside the open work the list holds of it. */
function cardOf(f: FeatureFact, rows: readonly ItemRow[], titles: ReadonlyMap<string, string>): GroupCard {
  const live = rows.filter(open);
  const building = live.filter((r) => r.class === 'in-progress').length;
  const plans = [...new Set(live.map((r) => r.columns?.['plan']).filter((p): p is string => !!p && p !== 'none'))];
  const where = !live.length ? '' : !plans.length ? ' · in no plan' : plans.length === 1 && live.every((r) => r.columns?.['plan'] === plans[0]) ? ` · ${live.length === 1 ? '' : live.length === 2 ? 'both ' : 'all '}in ${titles.get(plans[0]!) ?? plans[0]}` : ` · in ${plural(plans.length, 'plan')}`;
  const epics = [...new Set(rows.map((r) => r.columns?.['epic']).filter((e): e is string => !!e && e !== 'none'))].map((e) => titles.get(e) ?? e);
  const change = f.status === 'released' && f.since ? `Released in ${f.since}` : f.since ? `Arrived in ${f.since}` : undefined;
  const doors = f.surfaces.map((s) => s.slice(s.indexOf(': ') + 2));
  return {
    label: 'Feature',
    title: f.title,
    ...(f.status ? { chip: { text: FEATURE_STATUS_WORDS[f.status], tone: TONE[f.status] } } : {}),
    ...(f.domain ? { aside: f.domain.title } : {}),
    facts: [
      { k: 'Owner', v: f.domain?.team ?? 'Its program' },
      ...(f.service ? [{ k: 'Built in', v: builtIn(f.service), mono: true }] : []),
      ...(doors.length ? [{ k: 'Reached at', v: doors.length > 4 ? `${doors.length - 4} more` : '', chips: doors.slice(0, 4) }] : []),
      { k: 'Open work', v: live.length ? `${plural(live.length, 'item')} · ${building} building${where}` : 'None' },
      ...(epics.length ? [{ k: 'Epics', v: epics.join(', ') }] : []),
      ...(change ? [{ k: 'Last change', v: change }] : []),
    ],
    source: "From the catalog; its repository's file moves its status.",
    ...(f.href ? { href: f.href, hrefText: 'Open in catalog' } : {}),
  };
}

/** The Domain › Feature grouping: features in their domains, domains and features by name, work with no feature last. */
export function featureGrouping(rows: readonly ItemRow[], facts: Facts, titles: ReadonlyMap<string, string> = new Map()): Grouping {
  const by = new Map<string, ItemRow[]>();
  for (const r of rows) {
    const id = featureGroupOf(r.labels);
    by.set(id, [...(by.get(id) ?? []), r]);
  }
  const domainOf = (id: string): DomainFact | undefined => (id.startsWith(DOMAIN_ONLY) ? (facts.domains.get(id.slice(DOMAIN_ONLY.length)) ?? { key: id.slice(DOMAIN_ONLY.length), title: lastPart(id.slice(DOMAIN_ONLY.length)) }) : facts.features.get(id)?.domain);
  const ids = [...by.keys()].filter(Boolean);
  // Each domain's head: its owner, how many features the list holds in it, and how many of its items are open.
  const heads = new Map<string, { title: string; note: string }>();
  for (const d of new Set(ids.map((id) => domainOf(id)?.key ?? ''))) {
    const mine = ids.filter((id) => (domainOf(id)?.key ?? '') === d);
    const fact = mine.map(domainOf).find(Boolean);
    const features = mine.filter((id) => !id.startsWith(DOMAIN_ONLY)).length;
    const live = mine.flatMap((id) => by.get(id) ?? []).filter(open).length;
    heads.set(d, { title: fact?.title ?? 'No domain', note: [fact?.team, plural(features, 'feature'), `${live} open`].filter(Boolean).join(' · ') });
  }
  const groupOf = (id: string): Group => {
    const d = domainOf(id);
    const head = heads.get(d?.key ?? '')!;
    const held = by.get(id) ?? [];
    const f = facts.features.get(id);
    const under = { id: d?.key ?? '', label: 'Domain', text: head.title, note: head.note };
    const note = `${held.filter(open).length} open`;
    if (id.startsWith(DOMAIN_ONLY)) return { id, text: 'No feature yet', label: 'Feature', under, note, bare: true, drop: { label: 'domain', value: id.slice(DOMAIN_ONLY.length) } };
    return { id, text: f?.title ?? lastPart(id), label: 'Feature', under, note, bare: true, ...(f?.status ? { chip: { text: FEATURE_STATUS_WORDS[f.status], tone: TONE[f.status] } } : {}), ...(f ? { card: cardOf(f, held, titles) } : {}), drop: { label: 'feature', value: id } };
  };
  const sortKey = (id: string): string => `${heads.get(domainOf(id)?.key ?? '')?.title ?? '￿'}\u0000${id.startsWith(DOMAIN_ONLY) ? '￿' : (facts.features.get(id)?.title ?? lastPart(id))}`;
  const groups = ids.sort((a, b) => sortKey(a).localeCompare(sortKey(b))).map(groupOf);
  return { id: 'feature', text: 'Domain › Feature', groups: [...groups, { id: '', text: 'No feature', drop: { label: 'feature', value: '' } }] };
}
