/**
 * What an embed's address names (VAN-3047), whoever asks: a view, a box, a page,
 * one of its sections, a slide, an item, a record, a saved query, a set of
 * items, or a line of a standard. A page keeps the thing's own id beside
 * the address it wrote, so a rename or a move never breaks the embed: the
 * address is read first, through every place the thing ever held, and the
 * kept id finds it when the address no longer does.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { resolve } from '../identity/resolve.ts';
import { thingAt, thingById, type Thing } from '../identity/things.ts';
import { editionOf } from '../standards/repo.ts';
import { scopeKey, type StandardLine } from '../standards/model.ts';
import { parseStandardName } from '../standards/text.ts';

export type EmbedTarget =
  | { readonly kind: 'thing'; readonly thing: Thing }
  | { readonly kind: 'query'; readonly id: string; readonly slug: string }
  | { readonly kind: 'set'; readonly query: string }
  | { readonly kind: 'line'; readonly scope: string; readonly part: string };

const QUERY = /^queries\/([a-z0-9][a-z0-9-]{0,63})$/;
/** The things a page embeds; a set of items, a saved query, and a line of a standard have no thing of their own. */
const EMBEDS: ReadonlySet<string> = new Set(['document', 'view', 'box', 'page', 'section', 'item', 'record']);
const LINE = /^standard\/([^#]+)#(.+)$/;

/** The lines of a standard a part names: one record's by its citation, or an area's by its name. */
export const linesNamed = (lines: readonly StandardLine[], part: string): StandardLine[] => {
  const word = part.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const one = lines.filter((l) => l.ref.toLowerCase() === part.trim().toLowerCase() || l.record === part.trim());
  return one.length ? one : lines.filter((l) => (l.topic ?? l.area).toLowerCase().replace(/[^a-z0-9]+/g, '-') === word);
};

/** What an address names now, or undefined when it names nothing here. */
export async function targetOf(db: Db, orgId: string, address: string, keptId?: string | null): Promise<EmbedTarget | undefined> {
  const text = address.trim();
  if (text.startsWith('?')) return text.length > 1 ? { kind: 'set', query: text.slice(1).trim() } : undefined;
  const saved = QUERY.exec(text);
  if (saved) {
    const row = await maybe<{ id: string; slug: string }>(db, 'select id, slug from saved_queries where org_id = $1 and (slug = $2 or id = $3) order by (slug = $2) desc limit 1', [orgId, saved[1]!, keptId ?? '']);
    return row ? { kind: 'query', ...row } : undefined;
  }
  const line = LINE.exec(text);
  if (line) {
    const { name, version } = parseStandardName(line[1]!);
    const e = await editionOf(db, orgId, scopeKey(name), version);
    return e && linesNamed(e.body.lines, line[2]!).length ? { kind: 'line', scope: line[1]!, part: line[2]! } : undefined;
  }
  // The kept id wins while its thing stands: a new thing under the old name is not what the page embedded.
  const kept = keptId ? await thingById(db, orgId, keptId) : undefined;
  const thing = kept && kept.deleted_at === null ? kept : await thingNamed(db, orgId, text);
  return thing && { kind: 'thing', thing };
}

/** The thing an address names now, by any name it ever held; undefined when it is gone, or is nothing a page embeds. */
async function thingNamed(db: Db, orgId: string, text: string): Promise<Thing | undefined> {
  const hash = text.indexOf('#');
  const part = hash < 0 ? undefined : text.slice(hash + 1);
  const slash = part?.indexOf('/') ?? -1;
  // A slide is named after its deck's view, and a heading after its page's: shop/launch#deck/price.
  const inner = slash > 0 ? part!.slice(slash + 1) : undefined;
  const found = await resolve(db, orgId, inner === undefined ? text : `${text.slice(0, hash)}#${part!.slice(0, slash)}`);
  const thing = found?.thing;
  if (!thing || thing.deleted_at !== null || !EMBEDS.has(thing.kind)) return undefined;
  // A part of a document that names nothing in it is no embed; an item's or a record's part shows the whole of it.
  if (found.part !== undefined && ['document', 'page', 'view'].includes(thing.kind)) return undefined;
  if (thing.kind === 'document') {
    // A document named alone is its first view.
    const first = await maybe<{ name: string }>(db, "select name from things where org_id = $1 and home_id = $2 and kind = 'view' and deleted_at is null order by created_at, name limit 1", [orgId, thing.id]);
    return first && (await thingAt(db, orgId, ['view'], thing.id, first.name))?.thing;
  }
  if (inner === undefined || thing.kind === 'section') return thing;
  // The heading or the slide is a thing of its own, in the page's file or in the view.
  const home = thing.kind === 'view' && thing.path !== null ? (await thingAt(db, orgId, ['page'], thing.home_id, thing.path))?.thing : thing;
  const at = home && (await thingAt(db, orgId, ['section'], home.id, inner))?.thing;
  return at && at.deleted_at === null ? at : undefined;
}

/** The id a page keeps beside the address: what the target is found by after a move. A set and a line have none. */
export const keptIdOf = (t: EmbedTarget): string | null => (t.kind === 'thing' ? t.thing.id : t.kind === 'query' ? t.id : null);

/** The id each embed of a document kept, by its address as written. */
export async function keptIds(db: Db, documentId: string): Promise<Map<string, string | null>> {
  const rows = await db.query<{ target_ref: string; target_id: string | null }>("select distinct target_ref, target_id from links where source_id = $1 and rel = 'embed'", [documentId]);
  return new Map(rows.map((r) => [r.target_ref, r.target_id]));
}
