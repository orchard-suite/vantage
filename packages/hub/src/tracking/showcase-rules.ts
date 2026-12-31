/**
 * A finished item's showcase (VAN-3143, VAN-3178): one page for people who
 * were not there. Which done items are owed one is a fact the hub works
 * out, never stores:
 *
 * - Only an outcome is owed a page: a done item of a kind that delivers,
 *   with no item of a kind that delivers above it. Its page tells its
 *   direct pieces and folds in theirs. Its pieces are its parts that are
 *   not steps, and the items it names as proof.
 * - An item under an outcome is told in the outcome's page and is owed
 *   none of its own.
 * - An outcome with no pieces is owed a page only when it holds a picture:
 *   an image that says what it shows, one attached with a shot, or one a
 *   tick names as what met its line. Any other image may be a mockup or a
 *   report of a fault, and earns no page.
 * - A page is owed once. A verdict stands until a person changes it, or a
 *   run started by hand for the item makes a new edition.
 * - A person may ask for a page of any item, a piece of an outcome too. Its
 *   builder makes it, and updates it when later work changes what it shows;
 *   the job makes it when the builder left none.
 *
 * The verdict is the one thing stored (showcase.ts). These rules import
 * only the SQL rules, so a list's filter and the job's pass compose them
 * with no loop.
 */
import { maybe, type Db } from '../db/db.ts';
import { fileHref, fileViewHref } from './file-preview.ts';
import { stepPartSql } from './sql-rules.ts';
import type { Showcase } from './showcase-shape.ts';

/** How long after the last write under a done item its showcase waits, so a page is made once the work has come to rest. */
export const SHOWCASE_QUIET_MINUTES = 30;

/** Each item's pieces, as rows of `item_id`, `piece_id`, `class`, and `at` (the piece's last write): parts that are not steps, items named as proof, and the work a plan holds; never a parked one. A piece named two ways comes twice. */
export const PIECES = `(select c.parent_id as item_id, c.id as piece_id, c.class, c.updated_at as at from items c where c.parent_id is not null and c.class <> 'parked' and not ${stepPartSql('c.parent_id')}
  union all select pl.item_id, c.id, c.class, c.updated_at from item_links pl join items c on c.id = pl.target where pl.rel = 'proof' and c.class <> 'parked'
  union all select c.plan_id, c.id, c.class, c.updated_at from items c where c.plan_id is not null and c.class <> 'parked')`;

/** The kind (aliased `k`, or the alias given) does not deliver: a person's step, and the kinds that ask, warn, or measure. Its items are never showcased, and an item under one is not under an outcome. */
const notDelivery = (k = 'k'): string => `coalesce(${k}.root, '') in ('task', 'request', 'insight', 'proposal', 'risk', 'unknown', 'follow-up', 'order', 'plan', 'goal', 'milestone')`;

const HAS_PIECES = `exists (select 1 from ${PIECES} ip where ip.item_id = i.id)`;

/** The item (aliased `i`) is a piece of an item of a kind that delivers, one not parked: that item, or one above it, is the outcome whose page tells it. */
const UNDER_DELIVERY = `exists (select 1 from ${PIECES} up join items p on p.id = up.item_id join item_kinds pk on pk.id = p.kind_id where up.piece_id = i.id and p.class <> 'parked' and not ${notDelivery('pk')})`;

const HAS_PICTURE =
  "exists (select 1 from item_files pf where pf.item_id = i.id and pf.content_type like 'image/%' and (pf.shot is not null or exists (select 1 from jsonb_array_elements(i.ticks) tk where tk -> 'evidence' ->> 'picture' = pf.id::text)))";

/** The item (aliased `i`, its kind `k`) can have a page of its own: it is an outcome, with pieces or a picture. */
export const SHOWABLE = `(not ${notDelivery()} and not ${UNDER_DELIVERY} and (${HAS_PIECES} or ${HAS_PICTURE}))`;

/** A release a proof link names, as `host/owner/name@tag`. */
const RELEASE = "(regexp_match(rl.target, '^release:([^@]+@[^@]+)@'))[1]";

/** What an item's pieces and releases are now, as `<done pieces>.<releases>`: a verdict names it, so its page says what it told. */
export const SHOWCASE_VERSION = `((select count(distinct ip.piece_id) filter (where ip.class = 'done') from ${PIECES} ip where ip.item_id = i.id)::text || '.' ||
  (select count(distinct ${RELEASE}) from item_links rl where rl.rel = 'proof' and rl.target like 'release:%' and (rl.item_id = i.id or rl.item_id in (select ip.piece_id from ${PIECES} ip where ip.item_id = i.id)))::text)`;

/** The newest release a proof link on the item (aliased `i`) or one of its pieces names, as `host/owner/name@tag`: the one release its card and the showcases list both name. */
/** The newest release that carries the item (aliased `i`) or one of its pieces, picked as `pick` from its repository m[1], tag m[2], and time m[3]. */
const newestRelease = (pick: string): string => `(select ${pick} from item_links rl cross join lateral regexp_match(rl.target, '^release:(.+)@([^@]+)@([^@]+)@[^@]+$') as m
  where rl.rel = 'proof' and rl.target like 'release:%' and (rl.item_id = i.id or rl.item_id in (select ip.piece_id from ${PIECES} ip where ip.item_id = i.id)) order by m[3] desc limit 1)`;

export const NEWEST_RELEASE = newestRelease("m[1] || '@' || m[2]");

/** What NEWEST_RELEASE answers, as its repository and tag. */
export function releaseUnder(release: string | null | undefined): { readonly repository: string; readonly tag: string } | null {
  if (!release) return null;
  const at = release.lastIndexOf('@');
  return { repository: release.slice(0, at), tag: release.slice(at + 1) };
}

/**
 * The release that carries an item, as its card names it for another hub's
 * connector (VAN-3155); nothing when none does. A request is carried by the
 * newest release of the work that came from it, beside its own proof.
 */
export async function releaseField(db: Db, itemId: string, request = false): Promise<{ release?: { repository: string; tag: string } }> {
  const r = await maybe<{ release: string | null }>(
    db,
    `select ${NEWEST_RELEASE} as release from items i where i.id = $1 or ($2::boolean and i.id in (select l.item_id from item_links l where l.rel = 'came-from' and l.target = $1)) order by ${newestRelease('m[3]')} desc nulls last limit 1`,
    [itemId, request],
  );
  const release = releaseUnder(r?.release);
  return release ? { release } : {};
}

/** The item (aliased `i`, its kind `k`) is owed a showcase: a done outcome with no verdict, or any done item a person asked for a page of. A piece that finishes or a release that lands later makes no new edition (VAN-3178). */
export const SHOWCASE_DUE = `(i.class = 'done' and ((i.showcase is null and ${SHOWABLE}) or coalesce(i.showcase ->> 'verdict' = 'asked', false)))`;

/** When the work under the item (aliased `i`) last moved: its own last write, or a piece's. */
export const SHOWCASE_REST = `greatest(i.updated_at, coalesce((select max(ip.at) from ${PIECES} ip where ip.item_id = i.id), i.updated_at))`;

export const SHOWCASE_STATES = ['due', 'made', 'none', 'asked'] as const;
export type ShowcaseState = (typeof SHOWCASE_STATES)[number];

/** The condition a list of items (aliased `i`, its kind `k`) adds to hold only those whose showcase is due, made (it holds a page), none, or asked for by a person, with a page or not yet. */
export function showcaseWhere(state: ShowcaseState): string {
  if (state === 'due') return SHOWCASE_DUE;
  if (state === 'asked') return "(i.showcase -> 'ask' is not null)";
  return state === 'made' ? "(i.showcase ->> 'verdict' = 'made')" : `(i.showcase ->> 'verdict' = 'none' and not ${SHOWCASE_DUE})`;
}

/** Whether one item is owed a showcase now, and the version a verdict on it names. */
export async function showcaseNow(db: Db, itemId: string): Promise<{ readonly due: boolean; readonly version: string }> {
  const rows = await db.query<{ due: boolean; version: string }>(`select ${SHOWCASE_DUE} as due, ${SHOWCASE_VERSION} as version from items i join item_kinds k on k.id = i.kind_id where i.id = $1`, [itemId]);
  return rows[0] ?? { due: false, version: '0.0' };
}

/** The page an item's file is read at, where the hub serves it under its page policy. */
export const showcaseHref = fileViewHref;

/** The showcase's file as it downloads. */
export const showcaseFile = fileHref;

/** Where a person reads an item's showcase inside Vantage, under its space's Showcases. */
export const showcasePath = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/showcases/${encodeURIComponent(key)}`;

/** An item's showcase as its card says it: the page with its link, that it gets none and why, or that one is due; nothing for an item that is owed none. */
export async function showcaseLine(db: Db, origin: string, item: { readonly id: string; readonly key: string; readonly class: string; readonly showcase: Showcase | null }): Promise<string | undefined> {
  const v = item.showcase;
  const asked = v?.ask ? `asked for by a person${v.ask.audience ? `, for ${v.ask.audience}` : ''}` : '';
  const who = v?.by === 'job' ? 'the showcase job' : 'a person';
  if (v?.verdict === 'made') return `made by ${who}, edition ${v.edition ?? 1}: ${v.sentence} ${origin}${showcaseHref(item.key, v.fileId)}${asked ? ` (${asked}: work that changes what it shows updates it, guide#a-showcase-on-request)` : ''}`;
  if (v?.verdict === 'asked') return `${item.class === 'done' ? 'due, ' : ''}${asked}: its builder makes the page before the turn that finishes it ends (guide#a-showcase-on-request)`;
  const due = item.class === 'done' && (await showcaseNow(db, item.id)).due;
  if (due) return 'due: the showcase job makes its page once the work under it has settled';
  return v ? `none, by ${who}: ${v.reason}` : undefined;
}

