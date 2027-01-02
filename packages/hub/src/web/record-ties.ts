/**
 * What a record connects to (VAN-3002, VAN-3019): the records it leans on
 * and the ones that cite it, what breaks it, what is excused from it, and
 * the work and documents built on it. The card beside a record's title
 * counts them, and the view the card opens names each one. What the reader
 * cannot open is counted, never named, and what the catalog holds is read
 * live (VAN-3211).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { SILENT, breakCounts, breaksOf, countOf, type Breaks } from '../catalog/breaks.ts';
import { factsOf, keysOf, lastPart, type FeatureFact } from '../catalog/features.ts';
import { calendarDay } from '../day.ts';
import { decisionCitations, type Backlinks } from '../decisions/backlinks.ts';
import { itemsAgainst, itemsOnRecord, type AgainstItem, type GroundedItem } from '../decisions/items.ts';
import { openingOf } from '../decisions/points.ts';
import { recordUrl } from '../decisions/read.ts';
import { GONE, byWhere, leansOf, type Leans, type Tie } from '../decisions/ties.ts';
import { STATUS_LABEL, type Decision, type DecisionStatus, type DecisionStub } from '../decisions/types.ts';
import type { NamedList } from '../identity/linked.ts';
import type { ItemState } from '../tracking/state.ts';
import { readableExceptions, standardReader } from '../standards/access.ts';
import { inForce, listExceptions, type ExceptionRow } from '../standards/exceptions.ts';
import { itemUrl } from './work-views.ts';

/** The counts on a record's card, and where it opens. */
export interface TiesCard {
  readonly href: string;
  readonly leans: number;
  readonly by: number;
  /** The work, pages, and diagrams built on it. */
  readonly built: number;
  /** What breaks it now; `silent` when the catalog did not say. */
  readonly breaks: { readonly count: number; readonly silent?: true };
  readonly excused: number;
}

/** What a record's page and its ties both read, once. */
export interface TiesRead {
  readonly leans: Leans;
  readonly cited: Backlinks;
  readonly built: { readonly items: readonly GroundedItem[]; readonly hidden: number };
  readonly against: readonly AgainstItem[];
  readonly excused: readonly { readonly row: ExceptionRow; readonly detail: boolean }[];
}

/** A record's ties as this reader may see them. */
export async function readTies(ctx: AppContext, p: Principal, d: Decision, home: string): Promise<TiesRead> {
  const [leans, cited, built, against, excused] = await Promise.all([
    leansOf(ctx, p, d, home),
    decisionCitations(ctx, p, d.ref),
    itemsOnRecord(ctx, p, d.id),
    itemsAgainst(ctx, p, d.id),
    listExceptions(ctx.dbRead, p.orgId, { state: 'granted', line: d.id }, 1000).then(async (rows) => {
      const now = rows.filter((e) => inForce(e));
      return now.length ? readableExceptions(ctx.dbRead, p.orgId, await standardReader(ctx.dbRead, p), now) : [];
    }),
  ]);
  return { leans, cited, built, against, excused };
}

/** The address of the view a record's card opens, with the filter the reader came by. */
const tiesHref = (workspace: string, ref: string, query: string): string => `${recordUrl(workspace, ref)}${query ? `${query}&` : '?'}view=ties`;

/** The records that cite this one: those that bend its rule, by how, then every other, by the part of them that names it. */
function citers(d: Decision, b: Backlinks): Tie[] {
  const typed = (xs: readonly DecisionStub[], where: string): Tie[] => xs.map((s) => ({ ref: s.ref, title: s.title, status: s.status, href: recordUrl(d.workspace, s.ref), where }));
  const all = [...typed(d.refinedBy, 'Makes its rule stricter'), ...typed(d.departedBy, 'An exception to its rule'), ...b.records.map((r): Tie => ({ ref: r.ref, title: r.title, status: r.status, href: r.url, where: r.where }))];
  const seen = new Set<string>();
  return all.filter((r) => !seen.has(r.ref) && seen.add(r.ref)).sort(byWhere);
}

/** One page or diagram built on the record. */
export interface TiedDocument {
  readonly title: string;
  readonly href: string;
  readonly note: string;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The documents whose boxes the record governs, then those that cite it. */
function documentsOf(b: Backlinks): TiedDocument[] {
  const drawn = new Map<string, { title: string; href: string; boxes: number }>();
  for (const g of b.governs) {
    const href = `/w/${encodeURIComponent(g.workspace)}/${encodeURIComponent(g.document)}`;
    const was = drawn.get(href);
    drawn.set(href, { title: g.documentName, href: was?.href ?? `${href}${g.view ? `#${encodeURIComponent(g.view)}` : ''}`, boxes: (was?.boxes ?? 0) + 1 });
  }
  return [
    ...[...drawn.values()].map((x) => ({ title: x.title, href: x.href, note: `Drawn in ${count(x.boxes, 'box', 'boxes')}` })),
    ...b.documents.filter((x) => !drawn.has(x.url)).map((x) => ({ title: x.documentName, href: x.url, note: `Cited in ${count(x.places.length, 'place')}` })),
  ];
}

/** The card's counts. What fails on the estate is counted from the catalog's own tally, so the card never waits for every finding. */
export async function tiesCard(ctx: AppContext, p: Principal, d: Decision, t: TiesRead, query = ''): Promise<TiesCard> {
  const counts = await breakCounts(ctx, p);
  const failing = counts === undefined || counts === SILENT ? 0 : countOf(counts, [d.ref, ...d.aliases]);
  return {
    href: tiesHref(d.workspace, d.ref, query),
    leans: t.leans.ties.length,
    by: citers(d, t.cited).length,
    built: t.built.items.length + documentsOf(t.cited).length,
    breaks: { count: failing + t.against.length, ...(counts === SILENT ? { silent: true as const } : {}) },
    excused: t.excused.length,
  };
}

/** One record in the picture of what it leans on and what cites it. */
export interface TieRow {
  readonly ref: string;
  readonly title: string;
  readonly href: string;
  /** Where the link stands, or its state when it no longer holds. */
  readonly note: string;
  readonly gone: boolean;
}

/** One item in the view: its key, its title, its state. */
export interface TiedItem {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly state: string;
  readonly class: ItemState['class'];
  /** The line it goes against. */
  readonly quote?: string;
}

/** A name that opens its page in the catalog when it has one. */
export interface Place {
  readonly title: string;
  readonly href?: string;
}

/** The work built on a record in one feature of one domain. */
export interface BuiltGroup {
  readonly domain: Place;
  readonly feature?: Place;
  readonly note: string;
  readonly items: readonly TiedItem[];
}

/** One service a check fails on. */
export interface BrokenPlace {
  readonly name: string;
  readonly href?: string;
  readonly checks: string;
  readonly high: boolean;
  readonly says: readonly string[];
  readonly features?: string;
}

/** One thing excused from the record's rule. */
export interface ExcusedThing {
  readonly name: string;
  readonly href: string;
  readonly ends: string;
  readonly reason?: string;
  readonly kind?: string;
}

/** The view a record's card opens. */
export interface RecordTiesView {
  readonly ref: string;
  readonly href: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly statusLabel: string;
  readonly day?: string;
  readonly leans: readonly TieRow[];
  readonly by: readonly TieRow[];
  /** What it leans on and what cites it that the reader cannot open. */
  readonly hidden: { readonly leans: number; readonly by: number; readonly built: number };
  readonly breaks: { readonly count: number; readonly says: string; readonly silent?: true; readonly place: string; readonly places: readonly BrokenPlace[]; readonly work: readonly TiedItem[] };
  readonly excused: readonly ExcusedThing[];
  /** How many different items and documents are built on it. */
  readonly built: number;
  readonly groups: readonly BuiltGroup[];
  readonly documents: readonly TiedDocument[];
  /** What names the record and does not cite it. */
  readonly named?: NamedList;
}

const tieRow = (t: Tie): TieRow => ({ ref: t.ref, title: t.title, href: t.href, note: GONE.has(t.status) || t.status === 'proposed' ? STATUS_LABEL[t.status] : t.where, gone: GONE.has(t.status) });
const tiedItem = (i: GroundedItem | AgainstItem): TiedItem => ({ key: i.key, title: i.title, href: itemUrl(i.workspace, i.key), state: i.stateText, class: i.class, ...('quote' in i ? { quote: i.quote } : {}) });
const named = (title: string, href: string | undefined): Place => ({ title, ...(href ? { href } : {}) });

const NO_DOMAIN = 'No domain named';

/** The work built on a record by the domain and the feature it names, read from the catalog; an item that names several features stands under each. */
async function groupsOf(ctx: AppContext, p: Principal, items: readonly GroundedItem[]): Promise<BuiltGroup[]> {
  const features = (i: GroundedItem): string[] => keysOf(i.labels['feature']);
  const domains = (i: GroundedItem): string[] => keysOf(i.labels['domain']);
  const facts = await factsOf(ctx, p, items.flatMap(features), items.flatMap(domains));
  const groups = new Map<string, { domain: Place; feature?: Place; items: TiedItem[] }>();
  const put = (i: GroundedItem, domain: Place, feature?: Place): void => {
    const key = `${domain.title}\n${feature?.title ?? ''}`;
    const g = groups.get(key) ?? { domain, ...(feature ? { feature } : {}), items: [] };
    g.items.push(tiedItem(i));
    groups.set(key, g);
  };
  for (const i of items) {
    const dk = domains(i)[0];
    const alone = dk ? facts.domains.get(dk) : undefined;
    const domain = dk ? named(alone?.title ?? lastPart(dk), alone?.href) : undefined;
    const fs = features(i);
    if (!fs.length) put(i, domain ?? { title: NO_DOMAIN });
    for (const k of fs) {
      const f: FeatureFact | undefined = facts.features.get(k);
      put(i, f?.domain ? named(f.domain.title, f.domain.href) : (domain ?? { title: NO_DOMAIN }), named(f?.title ?? lastPart(k), f?.href));
    }
  }
  return [...groups.values()]
    .sort((a, b) => Number(a.domain.title === NO_DOMAIN) - Number(b.domain.title === NO_DOMAIN) || a.domain.title.localeCompare(b.domain.title) || (a.feature?.title ?? '').localeCompare(b.feature?.title ?? ''))
    .map((g) => ({ ...g, note: `${count(g.items.length, 'work item')}${g.feature ? '' : ', no feature named'}` }));
}

/** The names of a few features, and how many more. */
const SOME = 3;
const some = (names: readonly string[]): string => `${count(names.length, 'feature')}: ${names.slice(0, SOME).join(', ')}${names.length > SOME ? `, and ${names.length - SOME} more` : ''}`;

function breaksView(b: Breaks | typeof SILENT | undefined, against: readonly AgainstItem[]): RecordTiesView['breaks'] {
  const work = against.map(tiedItem);
  const open = work.length ? `${count(work.length, 'open work item')} ${work.length === 1 ? 'goes' : 'go'} against it.` : '';
  if (b === SILENT) return { count: work.length, says: ['The catalog did not answer, so the checks that fail are not known.', open].filter(Boolean).join(' '), silent: true, place: 'places', places: [], work };
  const one = b?.services === false ? 'place' : 'service';
  const fails = b?.checks ? `${count(b.checks, 'check fails', 'checks fail')} in ${count(b.places.length, one)}.` : '';
  const runs = b?.features ? `${count(b.features, 'feature runs', 'features run')} on ${b.places.length === 1 ? `that ${one}` : `those ${one}s`}.` : '';
  return {
    count: (b?.checks ?? 0) + work.length,
    says: [fails, runs, open].filter(Boolean).join(' '),
    place: `${one}s`,
    places: (b?.places ?? []).map((x) => ({ name: x.name, ...(x.href ? { href: x.href } : {}), checks: `${count(x.checks, 'check fails', 'checks fail')}${x.high ? `, ${x.high} high` : ''}`, high: x.high > 0, says: x.says, ...(x.features.length ? { features: some(x.features) } : {}) })),
    work,
  };
}

/** What a thing is, by the last type in its path, where it is a cloud resource. */
function kindOf(thing: string): string | undefined {
  const type = /\/providers\/[^/]+\/([^/]+)\/[^/]+$/i.exec(thing)?.[1];
  const KINDS: Readonly<Record<string, string>> = { storageaccounts: 'Storage account', vaults: 'Key vault', servers: 'Database server', configurationstores: 'Configuration store' };
  return type ? (KINDS[type.toLowerCase()] ?? 'Cloud resource') : undefined;
}

/** What each exception excuses: its things by name, each on its own row, when the reader may read them. */
function excusedOf(workspace: string, excused: TiesRead['excused']): ExcusedThing[] {
  return excused.flatMap(({ row: e, detail }) => {
    const base = { href: `/w/${encodeURIComponent(workspace)}/standard/exceptions/${e.number}`, ends: `Ends ${calendarDay(e.ends!)}` };
    const said = detail && e.reason.trim() ? { reason: openingOf(e.reason) } : {};
    if (!detail || !e.things.length) return [{ ...base, name: `Exception ${e.number}`, ...said }];
    return [{ ...base, name: `${lastPart(e.things[0]!)}${e.things.length > 1 ? ` and ${e.things.length - 1} more` : ''}`, ...said, ...(kindOf(e.things[0]!) ? { kind: kindOf(e.things[0]!)! } : {}) }];
  });
}

/** Everything the card counts, by name. */
export async function tiesView(ctx: AppContext, p: Principal, d: Decision, t: TiesRead, on: { readonly space: string; readonly named: NamedList; readonly query: string }): Promise<RecordTiesView> {
  const [breaks, groups] = await Promise.all([breaksOf(ctx, p, [d.ref, ...d.aliases]), groupsOf(ctx, p, t.built.items)]);
  const documents = documentsOf(t.cited);
  const day = d.status !== 'proposed' && d.decidedOn ? calendarDay(d.decidedOn) : undefined;
  return {
    ref: d.ref,
    href: `${recordUrl(d.workspace, d.ref)}${on.query}`,
    title: d.title,
    status: d.status,
    statusLabel: STATUS_LABEL[d.status],
    ...(day ? { day } : {}),
    leans: t.leans.ties.map(tieRow),
    by: citers(d, t.cited).map(tieRow),
    hidden: { leans: t.leans.hidden, by: t.cited.hidden, built: t.built.hidden },
    breaks: breaksView(breaks, t.against),
    excused: excusedOf(on.space, t.excused),
    built: t.built.items.length + documents.length,
    groups,
    documents,
    ...(on.named.in.length ? { named: on.named } : {}),
  };
}
