/**
 * When each page of a guide was last right. A page's words are the start:
 * the day the hub first saw them as they are, whoever wrote them and
 * wherever they live. From then on the hub keeps what the page's features
 * open on and how its pictures look, and notes the day either is first
 * seen to differ. A person who says a page is still right starts it again
 * from today. Nothing here is typed by an author (VAN-3047).
 */
import { ulid } from '../decisions/ulid.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { sha256 } from '../crypto.ts';
import { guidePages, isPractice, type Place } from '@vantage/model';
import type { Principal } from '../auth/principal.ts';
import { pageNamed, type GuideBook, type GuidePage } from './book.ts';

export type MarkAct = 'right' | 'away' | 'keep' | 'draft';

/** A feature as a guide's coverage reads it, from the catalog or the release's own list. */
export interface CoveredFeature {
  /** The id its repository declares, which a page names. */
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly domain: string;
  readonly status: string;
  readonly since?: string;
  /** Its doors, in order, as `kind: value`. */
  readonly doors: readonly string[];
  /** Which version of it people have: an agent or a tool of the organization. */
  readonly version?: number;
}

/** What of a page's features is new, and what is gone, since the page was last right. */
export interface DoorsChange {
  readonly added: readonly string[];
  readonly gone: readonly string[];
}

export interface SeenPage {
  readonly page: string;
  readonly since: string;
  readonly doorsMoved?: string;
  readonly change?: DoorsChange;
  /** The version of its agent or tool the page was last right of. */
  readonly version?: number;
  readonly picturesMoved?: string;
  /** Its film could not be made again: a step of the task it shows no longer works. */
  readonly broke?: true;
  readonly away?: true;
}

export interface Mark {
  readonly page: string;
  readonly act: MarkAct;
  readonly item?: string;
  readonly at: string;
}

/** What a number of a picture counts, in shares of the picture: where its dot is, and the thing itself. */
export interface MarkPlace {
  readonly dot: readonly [number, number];
  readonly of: Place;
}
/** What the walk that made a picture or a film says of it: how it looks, and how long it plays. */
export interface Look {
  readonly look: string;
  readonly seconds?: number;
  /** How big a picture of a screen reads, in CSS pixels. */
  readonly width?: number;
  readonly height?: number;
  /** Where each number of a picture is, and what it counts. */
  readonly marks?: readonly MarkPlace[];
  /** Where its walk stopped, when it could not be made again: the picture is the last one that could. */
  readonly broke?: string;
}
/** How a picture whose walk stopped is kept beside how it looked, so a person who says its page is still right is not asked again. */
const BROKE = '!';
/** Where a guide keeps what its made pictures and films say of themselves, by path. */
export const LOOKS = 'films/looks.json';
export function looksOf(b: Pick<GuideBook, 'assets'>): Record<string, Look> {
  const bytes = b.assets.read(LOOKS);
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as Record<string, Look>) : {};
}

/** How each picture of a page looks, by its path; a page with no made picture has none. */
export function picturesOf(b: Pick<GuideBook, 'assets'>, page: GuidePage): Record<string, string> {
  const looks = looksOf(b);
  return Object.fromEntries([...page.text.matchAll(/!\[[^\]\n]*\]\(([^)\s]+)\)/g)].flatMap((m) => (looks[m[1]!] ? [[m[1]!, `${looks[m[1]!]!.look}${looks[m[1]!]!.broke ? BROKE : ''}`]] : [])));
}
/** Two looks of one screen differ by more than this many of their 64 bits when the screen itself changed. */
export const LOOK_APART = 10;

/** Whether a picture says something else than it did: its walk stopped, or its screen changed. */
const moved = (was: string, is: string): boolean => (is.endsWith(BROKE) ? !was.endsWith(BROKE) : !sameLook(was.replace(BROKE, ''), is));

const bits = (hex: string): bigint => BigInt(`0x${hex || '0'}`);
/** Whether two looks are of one screen: they differ by a few bits at most, as a moving clock or a new name makes them. */
export function sameLook(a: string, b: string): boolean {
  let x = bits(a) ^ bits(b);
  let n = 0;
  for (; x; x &= x - 1n) n++;
  return n <= LOOK_APART;
}

/** What a page's text says, without its place: the title, the line, and the words. */
export const hashOf = (p: GuidePage): Promise<string> => sha256([p.title, p.line, p.text].join('\n\0'));

interface Row {
  readonly page: string;
  readonly hash: string;
  readonly since: Date;
  readonly doors: string | null;
  readonly door_list: readonly string[] | null;
  readonly version: number | null;
  readonly pictures: Readonly<Record<string, string>>;
  readonly doors_moved: Date | null;
  readonly pictures_moved: Date | null;
  readonly away: Date | null;
}

const iso = (d: Date): string => new Date(d).toISOString();

/**
 * Reads when each page was last right, and first writes down what the hub
 * has not seen: a page whose words are new, and doors or pictures that
 * moved. `features` is left out where the catalog did not answer, and the
 * doors then wait for a read that has them.
 */
export async function seePages(db: Db, orgId: string, b: GuideBook, features?: ReadonlyMap<string, CoveredFeature>): Promise<Map<string, SeenPage>> {
  const rows = new Map((await db.query<Row>('select page, hash, since, doors, door_list, version, pictures, doors_moved, pictures_moved, away from guide_pages where org_id = $1 and guide = $2', [orgId, b.key])).map((r) => [r.page, r]));
  const now = new Date();
  const out = new Map<string, SeenPage>();
  for (const page of b.pages.values()) {
    const hash = await hashOf(page);
    const list = features ? page.features.flatMap((f) => features.get(f)?.doors ?? [`${f}: gone`]) : undefined;
    const doors = list ? await sha256(list.join('\n')) : undefined;
    const version = page.features.map((f) => features?.get(f)?.version).find((v) => v !== undefined) ?? null;
    const pictures = picturesOf(b, page);
    const was = rows.get(page.id);
    if (!was || was.hash !== hash) {
      await db.query(
        `insert into guide_pages (org_id, guide, page, hash, since, doors, pictures, door_list, version) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (org_id, guide, page) do update set hash = excluded.hash, since = excluded.since, doors = excluded.doors, pictures = excluded.pictures, door_list = excluded.door_list, version = excluded.version, doors_moved = null, pictures_moved = null, away = null`,
        [orgId, b.key, page.id, hash, now, doors ?? null, JSON.stringify(pictures), list ?? null, version],
      );
      out.set(page.id, { page: page.id, since: iso(now), ...(version !== null ? { version } : {}) });
      continue;
    }
    const doorsMoved = was.doors_moved ?? (doors !== undefined && was.doors !== null && was.doors !== doors ? now : null);
    const looked = Object.entries(pictures).some(([path, look]) => was.pictures[path] !== undefined && moved(was.pictures[path]!, look));
    const picturesMoved = was.pictures_moved ?? (looked ? now : null);
    const newPictures = Object.keys(pictures).some((path) => was.pictures[path] === undefined);
    // While nothing it says of itself moved, a page is right of each version that comes.
    const rightOf = doorsMoved || version === null ? was.version : version;
    if (doorsMoved !== was.doors_moved || rightOf !== was.version || (list !== undefined && was.door_list === null && !doorsMoved) || picturesMoved !== was.pictures_moved || (doors !== undefined && was.doors === null) || newPictures) {
      await db.query('update guide_pages set doors = coalesce(doors, $4), pictures = $5::jsonb || pictures, doors_moved = $6, pictures_moved = $7, version = $8, door_list = case when $6::timestamptz is null then coalesce(door_list, $9) else door_list end where org_id = $1 and guide = $2 and page = $3', [orgId, b.key, page.id, doors ?? null, JSON.stringify(pictures), doorsMoved, picturesMoved, rightOf, list ?? null]);
    }
    out.set(page.id, { page: page.id, since: iso(was.since), ...(doorsMoved ? { doorsMoved: iso(doorsMoved), ...(was.door_list && list ? { change: { added: list.filter((x) => !was.door_list!.includes(x)), gone: was.door_list.filter((x) => !list.includes(x)) } } : {}) } : {}), ...(rightOf !== null ? { version: rightOf } : {}), ...(picturesMoved ? { picturesMoved: iso(picturesMoved) } : {}), ...(picturesMoved && Object.values(pictures).some((l) => l.endsWith(BROKE)) ? { broke: true as const } : {}), ...(was.away ? { away: true } : {}) });
  }
  return out;
}

/** What people and agents last said of each page: the newest mark of each. */
export async function marksOf(db: Db, orgId: string, guide: string): Promise<Map<string, Mark>> {
  const rows = await db.query<{ page: string; act: MarkAct; item: string | null; at: Date }>('select distinct on (page) page, act, item, at from guide_marks where org_id = $1 and guide = $2 order by page, at desc, id desc', [orgId, guide]);
  return new Map(rows.map((r) => [r.page, { page: r.page, act: r.act, ...(r.item ? { item: r.item } : {}), at: iso(r.at) }]));
}

/** The items a guide's drafts are written on: work on the page, never work on its feature. */
export const draftItems = async (db: Db, orgId: string, guide: string): Promise<Set<string>> => new Set((await db.query<{ item: string }>("select distinct item from guide_marks where org_id = $1 and guide = $2 and act = 'draft' and item is not null", [orgId, guide])).map((r) => r.item));

/** Keeps what a person or an agent said of a page, and starts the page again from now where it is still right. */
export async function markPage(db: Db, p: Principal, b: Pick<GuideBook, 'key'>, page: string, act: MarkAct, item?: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.query('insert into guide_marks (id, org_id, guide, page, act, item, by_user, by_agent) values ($1, $2, $3, $4, $5, $6, $7, $8)', [ulid(), p.orgId, b.key, page, act, item ?? null, p.userId, p.agent?.id ?? null]);
    if (act === 'right' || act === 'keep') await tx.query("update guide_pages set since = now(), doors = null, door_list = null, version = null, pictures = '{}'::jsonb, doors_moved = null, pictures_moved = null, away = null where org_id = $1 and guide = $2 and page = $3", [p.orgId, b.key, page]);
    if (act === 'away') await tx.query('update guide_pages set away = now() where org_id = $1 and guide = $2 and page = $3', [p.orgId, b.key, page]);
  });
}

/** The pages a person put away, which the guide no longer shows. */
export const awayPages = async (db: Db, orgId: string, guide: string): Promise<Set<string>> => new Set((await db.query<{ page: string }>('select page from guide_pages where org_id = $1 and guide = $2 and away is not null', [orgId, guide])).map((r) => r.page));

export interface ReaderPlace {
  readonly path?: string;
  readonly read: readonly string[];
  /** The practices they did to the end, by name. */
  readonly practices?: readonly string[];
  readonly starred?: true;
}

/** Where a reader is in a guide: the path they picked, and the pages whose basics they read. */
export async function readerPlace(db: Db, p: Principal, guide: string): Promise<ReaderPlace> {
  const r = await maybe<{ path: string | null; chapters: string[]; practices: string[]; starred: boolean }>(db, 'select path, chapters, practices, starred_at is not null as starred from guide_readers where org_id = $1 and user_id = $2 and guide = $3', [p.orgId, p.userId, guide]);
  return { ...(r?.path ? { path: r.path } : {}), read: r?.chapters ?? [], practices: r?.practices ?? [], ...(r?.starred ? { starred: true } : {}) };
}

/** The name of every practice a guide has, on a page or on its home. */
export const practicesIn = (b: GuideBook): Set<string> => new Set([...(b.guide.try ?? []), ...[...b.pages.values()].flatMap((p) => [...p.text.matchAll(/!\[[^\]\n]*\]\(([^)\s]+)\)/g)].flatMap((m) => (isPractice(m[1]!) ? [m[1]!.replace(/^.*\/|\.json$/g, '')] : [])))]);

export async function keepPlace(db: Db, p: Principal, b: GuideBook, change: { readonly path?: string | undefined; readonly read?: string | undefined; readonly done?: string | undefined; readonly star?: boolean | undefined }): Promise<ReaderPlace> {
  const read = change.read ? pageNamed(b, change.read)?.id : undefined;
  const chapters = read && guidePages(b.guide).includes(read) ? [read] : [];
  const practices = change.done !== undefined && practicesIn(b).has(change.done) ? [change.done] : [];
  await db.query(
    `insert into guide_readers (org_id, user_id, guide, path, chapters, starred_at, practices) values ($1, $2, $3, $4, $5, case when $6::boolean then now() end, $7)
     on conflict (org_id, user_id, guide) do update set path = coalesce(excluded.path, guide_readers.path), chapters = (select coalesce(array_agg(distinct x), '{}') from unnest(guide_readers.chapters || excluded.chapters) x), practices = (select coalesce(array_agg(distinct x), '{}') from unnest(guide_readers.practices || excluded.practices) x), starred_at = case when $6::boolean is null then guide_readers.starred_at when $6::boolean then coalesce(guide_readers.starred_at, now()) end, at = now()`,
    [p.orgId, p.userId, b.key, change.path ?? null, chapters, change.star ?? null, practices],
  );
  return readerPlace(db, p, b.key);
}
