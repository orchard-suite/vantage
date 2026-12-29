/**
 * The things behind a deed, named for one reader (VAN-5101): the item that
 * was finished, the page that was written. Each is looked up in the reader's
 * own reach, so a thing they may not open is not there at all.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { ownWorkspaces } from '../authz.ts';
import { blended, reachOf, visibleWhere } from '../tracking/access.ts';
import { recordUrl } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import { itemHref } from '../web/item-href.ts';

export type ThingKind = 'item' | 'page' | 'diagram' | 'deck' | 'record';
export interface NamedThing {
  readonly id: string;
  readonly kind: ThingKind;
  readonly title: string;
  readonly href: string;
  readonly workspace: string;
  /** Its space, by the name people read. */
  readonly space: string;
}

/** The things among these ids that the reader may open, by id. A deed's thing is an item, a document, or a record; one that is none of them is left out. */
export async function thingsNamed(ctx: AppContext, p: Principal, ids: readonly string[]): Promise<Map<string, NamedThing>> {
  if (!ids.length) return new Map();
  const [reach, open] = await Promise.all([reachOf(ctx, p), ownWorkspaces(ctx.db, p)]);
  const spaces = new Map(open.map((w) => [w.id, w]));
  const seen = visibleWhere(blended(reach), 3);
  const [items, documents, records] = await Promise.all([
    ctx.db.query<{ id: string; key: string; title: string; workspace_id: string; slug: string; name: string }>(`select i.id, i.key, i.title, i.workspace_id, w.slug, w.name from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.id = any($2::text[]) and ${seen.sql}`, [p.orgId, [...ids], ...seen.params]),
    ctx.db.query<{ id: string; slug: string; name: string; form: string; workspace_id: string }>("select id, slug, name, form, workspace_id from documents where org_id = $1 and id = any($2::text[]) and form in ('pages', 'diagram', 'deck')", [p.orgId, [...ids]]),
    ctx.db.query<{ id: string; prefix: string; number: number; title: string; workspace_id: string }>('select d.id, r.prefix, d.number, d.title, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id where d.org_id = $1 and d.id = any($2::text[])', [p.orgId, [...ids]]),
  ]);
  const out = new Map<string, NamedThing>();
  for (const i of items) out.set(i.id, { id: i.id, kind: 'item', title: i.title, href: itemHref(i.slug, i.key), workspace: i.workspace_id, space: i.name });
  for (const d of documents) {
    const w = spaces.get(d.workspace_id);
    if (w) out.set(d.id, { id: d.id, kind: d.form === 'pages' ? 'page' : d.form === 'deck' ? 'deck' : 'diagram', title: d.name, href: `/w/${encodeURIComponent(w.slug)}/${encodeURIComponent(d.slug)}`, workspace: w.id, space: w.name });
  }
  for (const d of records) {
    const w = spaces.get(d.workspace_id);
    if (w) out.set(d.id, { id: d.id, kind: 'record', title: d.title, href: recordUrl(w.slug, refOf(d)), workspace: w.id, space: w.name });
  }
  return out;
}
