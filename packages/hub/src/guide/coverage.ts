/**
 * Whether a program's guide covers its features, and which of its pages
 * may be out of date (VAN-3047). Nobody types a page's state: it is read
 * from four things that move by themselves. Work shipped on the feature,
 * its doors changed, its screen looks different from its picture, or the
 * feature is gone. A page of no feature is a topic of its own: only its
 * own pictures can mark it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { keysOf, lastPart, programFeatures, programKey } from '../catalog/features.ts';
import { movedTies } from '../text/stale.ts';
import { pageNumber, type GuideBook } from './book.ts';
import { can } from '../roles.ts';
import { isShipped } from './of.ts';
import { orgGuideKey } from './org.ts';
import { movedSays } from './subject-words.ts';
import { isAgent, isGroup, isSubject, orgSubjects } from './subjects.ts';
import { draftItems, marksOf, seePages, type CoveredFeature, type Mark, type SeenPage } from './seen.ts';
import { shippedFeatureKey, shippedFeatures } from './shipped.ts';

/** Statuses of a feature people have now; a planned one owes no page. */
const LIVE = new Set(['released', 'preview']);

/** A finished item, by the features it says it changed. */
export interface FinishedWork {
  readonly key: string;
  readonly features: readonly string[];
  readonly at: string;
  readonly began: string;
}

/** What a page says whose film could not be made again. */
const BROKE = 'The task in its film stopped working at one of its steps.';

export type Why = 'gone' | 'work' | 'code' | 'screen';

export interface PageHealth {
  readonly page: string;
  readonly title: string;
  /** Its number in the guide. */
  readonly no: number;
  /** Where it stands: its feature's domain, or its part of the guide. */
  readonly place: string;
  readonly state: 'right' | 'maybe';
  readonly why?: Why;
  /** Why, in a line a person reads. */
  readonly says?: string;
  /** The item an agent's draft of it is on. */
  readonly draft?: string;
  /** When it was last right. */
  readonly since?: string;
  /** The version of its agent or tool it was last right of. */
  readonly version?: number;
}

export interface NoPage {
  readonly feature: CoveredFeature;
  readonly draft?: string;
}

export interface GuideHealth {
  /** Features people use now. */
  readonly features: number;
  readonly right: readonly PageHealth[];
  readonly maybe: readonly PageHealth[];
  readonly none: readonly NoPage[];
}

const NUMBERS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const count = (n: number, one: string, many: string): string => `${NUMBERS[n] ?? n} ${n === 1 ? one : many}`;
const DAY = 86_400_000;
/** Work that began before a page was last right often shipped with it, and is only counted when it finished well after. */
const SHIPPED_WITH_DAYS = 3;

const day = (iso: string, zone: string): string => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: zone }).format(new Date(iso));

/** The finished work that moved a feature since a page was last right. */
function workSince(work: readonly FinishedWork[], features: ReadonlySet<string>, since: string): FinishedWork[] {
  const from = Date.parse(since);
  return work.filter((w) => w.features.some((f) => features.has(f)) && Date.parse(w.at) > from && (Date.parse(w.began) > from || Date.parse(w.at) > from + SHIPPED_WITH_DAYS * DAY));
}

export interface CoverageInput {
  readonly book: GuideBook;
  readonly features: readonly CoveredFeature[];
  readonly seen: ReadonlyMap<string, SeenPage>;
  readonly marks: ReadonlyMap<string, Mark>;
  readonly work: readonly FinishedWork[];
  /** The day the code a page cites as its evidence last changed, by page. */
  readonly ties: ReadonlyMap<string, string>;
  readonly zone: string;
}

/** Judges every page of a guide against its features. */
export function judge(i: CoverageInput): GuideHealth {
  const byId = new Map(i.features.map((f) => [f.id, f]));
  const held = new Set<string>();
  const right: PageHealth[] = [];
  const maybe: PageHealth[] = [];
  const draftOf = (page: string): { draft?: string; since?: string; version?: number } => {
    const m = i.marks.get(page);
    const s = i.seen.get(page);
    return { ...(m?.act === 'draft' && m.item ? { draft: m.item } : {}), ...(s ? { since: s.since, ...(s.version !== undefined ? { version: s.version } : {}) } : {}) };
  };
  const movedOf = (page: string, features: readonly string[]): { why: Why; says: string } | undefined => {
    const s = i.seen.get(page);
    if (!s) return undefined;
    const known = features.flatMap((f) => (byId.has(f) ? [byId.get(f)!] : []));
    const work = workSince(i.work, new Set(known.map((f) => f.key)), s.since);
    if (work.length) return { why: 'work', says: `${count(work.length, 'finished item', 'finished items')} changed it since this page was last right.` };
    if (s.picturesMoved) return { why: 'screen', says: s.broke ? BROKE : 'Its screen no longer looks as it did when this page was last right.' };
    const tie = i.ties.get(page);
    const code = s.doorsMoved ?? (tie && Date.parse(tie) > Date.parse(s.since) ? tie : undefined);
    const subject = features.find((f) => isSubject(f) && !isGroup(f));
    if (code) return { why: 'code', says: subject ? `Its ${isAgent(subject) ? 'agent' : 'tool'} changed on ${day(code, i.zone)}. ${movedSays(s.change)}`.trim() : `Its code changed on ${day(code, i.zone)}.` };
    return undefined;
  };
  const kept = (page: string): boolean => i.marks.get(page)?.act === 'keep';

  const parts = new Map(i.book.guide.parts.flatMap((part) => part.pages.map((p) => [p, part.name] as const)));
  for (const page of i.book.pages.values()) {
    if (i.seen.get(page.id)?.away) continue;
    for (const f of page.features) held.add(f);
    const about = page.features.filter((f) => !isGroup(f));
    const live = about.flatMap((f) => (byId.has(f) ? [byId.get(f)!] : []));
    const base = { page: page.id, title: page.title, no: pageNumber(i.book, page.id) ?? 0, place: live[0]?.domain || (parts.get(page.id) ?? ''), ...draftOf(page.id) };
    // A page of no feature is a topic of its own, and nothing it names can move under it.
    if (about.length && (!live.length || live.every((f) => f.status === 'retiring')) && !kept(page.id)) {
      // Its doors went the day the hub first saw it gone.
      const gone = i.seen.get(page.id)?.doorsMoved;
      maybe.push({ ...base, state: 'maybe', why: 'gone', says: live.length ? 'The feature is being retired. The page should go too.' : isSubject(about[0]!) ? `Nobody has this ${isAgent(about[0]!) ? 'agent' : 'tool'} any more. The page should go too.` : `The feature was removed${gone ? ` on ${day(gone, i.zone)}` : ''}. The page should go too.` });
      continue;
    }
    const m = movedOf(page.id, about);
    if (m) maybe.push({ ...base, state: 'maybe', ...m });
    else right.push({ ...base, state: 'right' });
  }

  const live = i.features.filter((f) => LIVE.has(f.status));
  const none = live.filter((f) => !held.has(f.id) && i.marks.get(`feature:${f.id}`)?.act !== 'away').map((feature) => ({ feature, ...draftOf(`feature:${feature.id}`) }));
  return { features: live.length, right, maybe, none };
}

/** The features a guide is read against: the agents and tools people have for the organization's own, else those of the program its space serves, from the release for Vantage itself, else from the catalog as the reader may see it. */
export async function coveredFeatures(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, book?: Pick<GuideBook, 'key'>): Promise<CoveredFeature[] | undefined> {
  // Which agents people have is told whole to who writes the pages, never to every reader of the space.
  if (book && book.key === (await orgGuideKey(ctx.dbRead, p.orgId))) return ws.role === 'author' || can(p, 'organization', 'read') ? orgSubjects(ctx, p.orgId) : undefined;
  if (isShipped(ws)) return shippedCovered();
  const program = programKey(ws);
  const got = program ? await programFeatures(ctx, p, program) : undefined;
  return got?.features.map((f) => ({ id: lastPart(f.key), key: f.key, title: f.title, domain: f.domain?.title ?? '', status: f.status ?? 'released', ...(f.since ? { since: f.since } : {}), doors: [...f.surfaces].sort() }));
}

/** Vantage's own features, as this release declares them. */
export function shippedCovered(): CoveredFeature[] {
  const d = shippedFeatures();
  const domains = new Map(d.domains.map((x) => [x.id, x.title]));
  return d.features.map((f) => ({
    id: f.id,
    key: shippedFeatureKey(f.id),
    title: f.title,
    domain: domains.get(f.domain) ?? '',
    status: f.status,
    ...(typeof f['since'] === 'string' ? { since: f['since'] } : {}),
    doors: Object.entries(f.surfaces ?? {}).flatMap(([kind, list]) => (list ?? []).map((v) => `${kind}: ${v}`)).sort(),
  }));
}

/** Work that finished on any of these features since a day, a repair of a fault left out: it brings a feature back to what its page says. */
export async function finishedWork(db: Db, orgId: string, features: readonly CoveredFeature[], since: string, but: ReadonlySet<string>): Promise<FinishedWork[]> {
  const keys = new Set(features.map((f) => f.key));
  const rows = await db.query<{ key: string; feature: string; at: Date; began: Date }>(
    `select key, labels ->> 'feature' as feature, state_since as at, coalesce(began, created_at) as began from items
      where org_id = $1 and class = 'done' and state_since > $2 and coalesce(labels ->> 'feature', '') <> '' and coalesce(labels ->> 'type', '') not in ('problem', 'bug', 'question')`,
    [orgId, since],
  );
  return rows.flatMap((r) => {
    const named = keysOf(r.feature).filter((k) => keys.has(k));
    return named.length && !but.has(r.key) ? [{ key: r.key, features: named, at: new Date(r.at).toISOString(), began: new Date(r.began).toISOString() }] : [];
  });
}

/** Reads a guide's coverage as it stands now, against the features given: of every page, and answered for the ones its reader may read. */
export async function healthOf(ctx: AppContext, p: Principal, book: GuideBook, features: readonly CoveredFeature[], zone: string): Promise<GuideHealth> {
  const h = await wholeHealth(ctx, p, book.whole ?? book, features, zone);
  if (!book.whole) return h;
  const mine = (rows: readonly PageHealth[]): PageHealth[] => rows.filter((x) => book.pages.has(x.page));
  return { ...h, right: mine(h.right), maybe: mine(h.maybe) };
}

async function wholeHealth(ctx: AppContext, p: Principal, book: GuideBook, features: readonly CoveredFeature[], zone: string): Promise<GuideHealth> {
  const seen = await seePages(ctx.db, p.orgId, book, new Map(features.map((f) => [f.id, f])));
  const oldest = [...seen.values()].reduce((a, s) => (s.since < a ? s.since : a), new Date().toISOString());
  const [marks, but, ties] = await Promise.all([marksOf(ctx.db, p.orgId, book.key), draftItems(ctx.db, p.orgId, book.key), movedTies(ctx, p.orgId, book.yaml)]);
  const work = await finishedWork(ctx.dbRead, p.orgId, features, oldest, but);
  return judge({ book, features, seen, marks, work, ties, zone });
}

/** Where one page stands; undefined for a page the guide does not show. */
export const pageOf = (h: GuideHealth, page: string): PageHealth | undefined => [...h.maybe, ...h.right].find((x) => x.page === page);
