/**
 * What a finished sprint changed on screen (VAN-3211), read from the
 * pictures its builders put on its work. A screen is one name within one
 * epic: its newest picture from after the change, beside its earliest from
 * before. Work whose commits changed a screen and that shows no picture
 * keeps the reason its builder gave (`shown-work.ts` asks for both).
 */
import type { Db } from '../db/db.ts';
import type { Tick } from '../tracking/criteria.ts';
import { NO_PICTURE } from '../tracking/shown-work.ts';
import type { Shot } from '../tracking/showcase-shape.ts';
import { itemHref } from '../web/item-href.ts';
import type { ReviewPicture, ReviewPiece, ReviewScreen, ReviewWorkRef } from './contract.ts';

/** One piece of work that shipped in the plan. */
export interface ShippedItem {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly workspace: string;
  readonly parent_id: string | null;
  readonly ticks: readonly Tick[];
}

/** SQL: the work that shipped in plan `$2` of organization `$1`, in the plan's order; more conditions follow it. */
export const SHIPPED_SQL = `select i.id, i.key, i.title, w.slug as workspace, i.parent_id, i.ticks
  from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.plan_id = $2 and i.class = 'done'`;
export const PLAN_ORDER = 'order by i.plan_rank collate "C", i.key';

/** The most screens of one review the check looks at (check.ts), in the order of the work. */
export const SCREENS_MAX = 40;

export const refTo = (i: Pick<ShippedItem, 'key' | 'title' | 'workspace'>): ReviewWorkRef => ({ key: i.key, title: i.title, url: itemHref(i.workspace, i.key) });
export const fileSrc = (key: string, file: string): string => `/api/v1/items/${encodeURIComponent(key)}/files/${encodeURIComponent(file)}`;

interface FileRow {
  readonly id: string;
  readonly item_id: string;
  readonly shot: Shot | null;
}

/** The changed screens of each epic, by the epic's id, or the work's own when it is part of none, in the order of the work. */
export async function screensOf(db: Db, items: readonly ShippedItem[]): Promise<Map<string, ReviewScreen[]>> {
  const out = new Map<string, ReviewScreen[]>();
  if (!items.length) return out;
  const files = await db.query<FileRow>("select id, item_id, shot from item_files where item_id = any($1::text[]) and content_type like 'image/%' order by created_at, id", [items.map((i) => i.id)]);
  const byItem = new Map<string, FileRow[]>();
  for (const f of files) byItem.set(f.item_id, [...(byItem.get(f.item_id) ?? []), f]);
  const found = new Map<string, Map<string, { name: string; before?: ReviewPicture; after?: { picture: ReviewPicture; item: ReviewWorkRef } }>>();
  for (const i of items) {
    const group = i.parent_id ?? i.id;
    const screens = found.get(group) ?? new Map();
    found.set(group, screens);
    const own = byItem.get(i.id) ?? [];
    // A picture that met a Done when line shows the finished work even when nobody named its screen.
    const proved = new Set(i.ticks.flatMap((t) => ('picture' in t.evidence ? [t.evidence.picture] : [])));
    const named = own.some((f) => f.shot?.when === 'after');
    for (const f of own) {
      const shot = f.shot ?? (!named && proved.has(f.id) ? { screen: i.title, when: 'after' as const } : null);
      if (!shot) continue;
      const at = shot.screen.trim().toLowerCase();
      const one = screens.get(at) ?? { name: shot.screen.trim() };
      const picture: ReviewPicture = { item: i.key, file: f.id, src: fileSrc(i.key, f.id), screen: one.name };
      if (shot.when === 'before') one.before ??= picture;
      else one.after = { picture, item: refTo(i) };
      screens.set(at, one);
    }
  }
  for (const [group, screens] of found) out.set(group, [...screens.values()].flatMap((s) => (s.after ? [{ name: s.name, item: s.after.item, ...(s.before ? { before: s.before } : {}), after: s.after.picture }] : [])));
  return out;
}

/** The work whose builder changed a screen and showed no picture of it, by the item's id, each with the reason they gave. */
export async function unseenOf(db: Db, orgId: string, items: readonly ShippedItem[]): Promise<Map<string, NonNullable<ReviewPiece['unseen']>>> {
  if (!items.length) return new Map();
  const byKey = new Map(items.map((i) => [i.key, i]));
  const ids = items.map((i) => i.id);
  const [commits, pictured, notes] = await Promise.all([
    db.query<{ work: string[]; closes: string[] }>("select work, closes from run_commits where org_id = $1 and work && $2::text[] and screens <> '{}'", [orgId, [...byKey.keys()]]),
    db.query<{ item_id: string }>("select distinct item_id from item_files where item_id = any($1::text[]) and content_type like 'image/%' and coalesce(shot ->> 'when', 'after') <> 'before'", [ids]),
    db.query<{ item_id: string; text: string }>("select distinct on (item_id) item_id, data ->> 'text' as text from item_events where item_id = any($1::text[]) and type = 'noted' and data ->> 'text' ilike $2 order by item_id, position desc", [ids, `${NO_PICTURE}%`]),
  ]);
  const shown = new Set(pictured.map((r) => r.item_id));
  const why = new Map(notes.map((n) => [n.item_id, n.text.slice(NO_PICTURE.length).trim()]));
  const changed = new Set(why.keys());
  for (const c of commits) {
    const work = c.work.filter((k) => byKey.has(k));
    // One picture on any item a commit names shows it; else the item it finished, or the first it names, owes one.
    if (work.some((k) => shown.has(byKey.get(k)!.id))) continue;
    changed.add(byKey.get(c.closes.find((k) => byKey.has(k)) ?? work[0]!)!.id);
  }
  return new Map(items.filter((i) => changed.has(i.id) && !shown.has(i.id)).map((i) => [i.id, why.get(i.id) ? { why: why.get(i.id)! } : {}]));
}
