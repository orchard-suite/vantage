/**
 * A finished item's showcase (VAN-3143): one page for people who were not
 * there. Which done items are owed one is a fact the hub works out, never
 * stores:
 *
 * - An item with pieces is owed a page about its direct pieces. Its pieces
 *   are its parts that are not steps, and the items it names as proof. A
 *   piece with a page of its own is one line there, with a link.
 * - A single item is told in the page of the item it is a piece of. It is
 *   owed a page of its own only when it is loose (a piece of nothing, or
 *   of an item whose pieces have pieces) and it holds a picture.
 * - A picture is an image that says what it shows: one attached with a
 *   shot, or one a tick names as what met its line. Any other image may be
 *   a mockup or a report of a fault, and earns no page.
 *
 * The verdict is the one thing stored (showcase.ts). A job's verdict
 * stands until the item's pieces or releases move; a person's stands until
 * a person changes it. These rules import only the SQL rules, so a list's
 * filter and the job's pass compose them with no loop.
 */
import type { Db } from '../db/db.ts';
import { stepPartSql } from './sql-rules.ts';
import type { Showcase } from './showcase-shape.ts';

/** How long after the last write under a done item its showcase waits, so a page is made once the work has come to rest. */
export const SHOWCASE_QUIET_MINUTES = 30;

/** Each item's pieces, as rows of `item_id`, `piece_id`, `class`, and `at` (the piece's last write): parts that are not steps, and items named as proof; never a parked one. A piece named both ways comes twice. */
export const PIECES = `(select c.parent_id as item_id, c.id as piece_id, c.class, c.updated_at as at from items c where c.parent_id is not null and c.class <> 'parked' and not ${stepPartSql('c.parent_id')}
  union all select pl.item_id, c.id, c.class, c.updated_at from item_links pl join items c on c.id = pl.target where pl.rel = 'proof' and c.class <> 'parked')`;

/** Kinds whose done items are never showcased: a person's step, and the kinds that ask, warn, or measure rather than deliver. */
const NOT_DELIVERY = "coalesce(k.definition ->> 'root', k.definition ->> 'base', '') in ('task', 'request', 'insight', 'proposal', 'risk', 'unknown', 'follow-up', 'order', 'goal', 'milestone')";

const HAS_PIECES = `exists (select 1 from ${PIECES} ip where ip.item_id = i.id)`;

/** The item (aliased `i`) is a piece of an item whose pieces are all single items: that item's page tells it. */
const TOLD_ABOVE = `exists (select 1 from ${PIECES} up where up.piece_id = i.id and not exists (select 1 from ${PIECES} sib join ${PIECES} deep on deep.item_id = sib.piece_id where sib.item_id = up.item_id))`;

const HAS_PICTURE =
  "exists (select 1 from item_files pf where pf.item_id = i.id and pf.content_type like 'image/%' and (pf.shot is not null or exists (select 1 from jsonb_array_elements(i.ticks) tk where tk -> 'evidence' ->> 'picture' = pf.id::text)))";

/** The item (aliased `i`, its kind `k`) can have a page of its own: it has pieces, or it is loose and holds a picture. */
export const SHOWABLE = `(not ${NOT_DELIVERY} and (${HAS_PIECES} or (not ${TOLD_ABOVE} and ${HAS_PICTURE})))`;

/** A release a proof link names, as `host/owner/name@tag`. */
const RELEASE = "(regexp_match(rl.target, '^release:([^@]+@[^@]+)@'))[1]";

/** What an item's pieces and releases are now, as `<done pieces>.<releases>`: a job's verdict names it, and a finished piece or a new release under the item moves it. */
export const SHOWCASE_VERSION = `((select count(distinct ip.piece_id) filter (where ip.class = 'done') from ${PIECES} ip where ip.item_id = i.id)::text || '.' ||
  (select count(distinct ${RELEASE}) from item_links rl where rl.rel = 'proof' and rl.target like 'release:%' and (rl.item_id = i.id or rl.item_id in (select ip.piece_id from ${PIECES} ip where ip.item_id = i.id)))::text)`;

/** The newest release a proof link on the item (aliased `i`) or one of its pieces names, as `host/owner/name@tag`: the one release its card and the showcases list both name. */
export const NEWEST_RELEASE = `(select m[1] || '@' || m[2] from item_links rl cross join lateral regexp_match(rl.target, '^release:(.+)@([^@]+)@([^@]+)@[^@]+$') as m
  where rl.rel = 'proof' and rl.target like 'release:%' and (rl.item_id = i.id or rl.item_id in (select ip.piece_id from ${PIECES} ip where ip.item_id = i.id)) order by m[3] desc limit 1)`;

/** What NEWEST_RELEASE answers, as its repository and tag. */
export function releaseUnder(release: string | null | undefined): { readonly repository: string; readonly tag: string } | null {
  if (!release) return null;
  const at = release.lastIndexOf('@');
  return { repository: release.slice(0, at), tag: release.slice(at + 1) };
}

/** The item (aliased `i`, its kind `k`) is owed a showcase: done, able to have one, and with no verdict, or a job's verdict its pieces or releases have moved past. */
export const SHOWCASE_DUE = `(i.class = 'done' and ${SHOWABLE} and (i.showcase is null or (i.showcase ->> 'by' = 'job' and i.showcase ->> 'version' <> ${SHOWCASE_VERSION})))`;

/** When the work under the item (aliased `i`) last moved: its own last write, or a piece's. */
export const SHOWCASE_REST = `greatest(i.updated_at, coalesce((select max(ip.at) from ${PIECES} ip where ip.item_id = i.id), i.updated_at))`;

export const SHOWCASE_STATES = ['due', 'made', 'none'] as const;
export type ShowcaseState = (typeof SHOWCASE_STATES)[number];

/** The condition a list of items (aliased `i`, its kind `k`) adds to hold only those whose showcase is due, made (it holds a page, even one a new edition is due for), or none. */
export function showcaseWhere(state: ShowcaseState): string {
  if (state === 'due') return SHOWCASE_DUE;
  return state === 'made' ? "(i.showcase ->> 'verdict' = 'made')" : `(i.showcase ->> 'verdict' = 'none' and not ${SHOWCASE_DUE})`;
}

/** Whether one item is owed a showcase now, and the version a verdict on it names. */
export async function showcaseNow(db: Db, itemId: string): Promise<{ readonly due: boolean; readonly version: string }> {
  const rows = await db.query<{ due: boolean; version: string }>(`select ${SHOWCASE_DUE} as due, ${SHOWCASE_VERSION} as version from items i join item_kinds k on k.id = i.kind_id where i.id = $1`, [itemId]);
  return rows[0] ?? { due: false, version: '0.0' };
}

/** The page an item's file is read at, where the hub serves it under its page policy. */
export const showcaseHref = (key: string, fileId: string): string => `/api/v1/items/${encodeURIComponent(key)}/files/${encodeURIComponent(fileId)}/view`;

/** The showcase's file as it downloads. */
export const showcaseFile = (key: string, fileId: string): string => `/api/v1/items/${encodeURIComponent(key)}/files/${encodeURIComponent(fileId)}`;

/** Where a person reads an item's showcase inside Vantage, under its space's Showcases. */
export const showcasePath = (workspace: string, key: string): string => `/w/${encodeURIComponent(workspace)}/showcases/${encodeURIComponent(key)}`;

/** An item's showcase as its card says it: the page with its link, that it gets none and why, or that one is due; nothing for an item that is owed none. */
export async function showcaseLine(db: Db, origin: string, item: { readonly id: string; readonly key: string; readonly class: string; readonly showcase: Showcase | null }): Promise<string | undefined> {
  const v = item.showcase;
  const due = item.class === 'done' && (await showcaseNow(db, item.id)).due;
  const who = v?.by === 'job' ? 'the showcase job' : 'a person';
  if (v?.verdict === 'made') return `made by ${who}, edition ${v.edition ?? 1}${due ? ', a new edition is due' : ''}: ${v.sentence} ${origin}${showcaseHref(item.key, v.fileId)}`;
  if (due) return 'due: the showcase job makes its page once the work under it has been at rest';
  return v ? `none, by ${who}: ${v.reason}` : undefined;
}

