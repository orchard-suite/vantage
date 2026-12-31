/**
 * Moving a diagram to another workspace of the same organization, to a new
 * slug, or both; a move with only a new slug renames it in place. The
 * document keeps its id, versions, comments, stars, guest links, and
 * voice walkthroughs; its publications go with it. It leaves its folder,
 * and the workspace icons it names are copied to the new workspace so the
 * picture still draws. Live data now comes from the new workspace's
 * connectors, so the picture is drawn again there. Both workspaces' activity
 * records the move.
 *
 * A document that defines a kind of item takes the kind and its items with
 * it: a program's roadmap and work live where its diagrams do. The old
 * address stays the document's alias for good, kept by the database as
 * the row changes, so a link or a tool that names it is sent to the new
 * one (VAN-3045). The pages that linked it, and its own links to its old
 * neighbours, are rewritten to name where each is now; what cannot follow
 * is listed (VANW-910). A new slug follows the rule a new document's does.
 * A move never lowers a thing's level: it goes only to a workspace at its
 * old workspace's level or higher.
 */
import { kindsMoved } from '../models/kind-counts.ts';
import { openKindsMoved } from '../models/open-leaves.ts';
import { placeKindsMoved } from '../models/place-work.ts';
import { spaceSeries } from '../tracking/codes.ts';
import { intoSeries } from '../tracking/rekey.ts';
import { wantReaders } from '../models/desk.ts';
import type { AppContext } from '../context.ts';
import type { Surface } from '../audit.ts';
import { audit } from '../audit.ts';
import { slug as slugOf } from '@vantage/model';
import { badRequest, conflict } from '../http.ts';
import { enqueueDraw } from '../worker/jobs.ts';
import { headVersion, type DocumentRow } from './repo.ts';
import { JOURNAL } from '../journal/store.ts';
import { DASHBOARDS } from '../dashboards/model.ts';
import type { WorkspaceRow } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { addressHeld } from '../identity/things.ts';
import { auditCrossing, everyoneArea, mayGo, type AreaCrossing, type Leaving, type Mover } from '../areas/area.ts';
import { relinkMoved, type Relinked } from './relink.ts';
import { workspaceById } from '../workspace-by-id.ts';

export interface MoveActor extends Mover {
  readonly orgId: string;
  readonly who: string;
  readonly surface: Surface;
  /** A move inside a reorganization writes no audit entry of its own: the act writes one for all its moves (VAN-3045). */
  readonly quiet?: boolean;
}

export interface MoveTarget {
  /** The workspace it goes to; its own for a rename in place. */
  readonly workspace: WorkspaceRow;
  /** The slug it takes there; its own when absent. */
  readonly slug?: string | undefined;
}

/** A moved document, with what the move did to the links that named it and to its own (VANW-910). */
export type MovedDocument = DocumentRow & { readonly relinked?: Relinked };

export async function moveDocument(ctx: AppContext, actor: MoveActor, document: DocumentRow, target: MoveTarget): Promise<MovedDocument> {
  const to = target.workspace;
  const slug = target.slug ?? document.slug;
  if (slugOf(slug) !== slug) throw badRequest(`${slug} is not a slug: lower case letters, digits, and single dashes${slugOf(slug) ? `; try ${slugOf(slug)}` : ''}`);
  if (slug === JOURNAL) throw badRequest(`${JOURNAL} is the address of a space's journal; pick another slug`);
  if (slug === DASHBOARDS) throw badRequest(`${DASHBOARDS} is the address of a space's dashboards; pick another slug`);
  const across = to.id !== document.workspace_id;
  if (!across && slug === document.slug) return document;
  let exit: AreaCrossing | undefined;
  if (across) {
    // A thing goes only into a workspace at its level or higher (VAN-2015): its level is the one it leaves.
    const from = await maybe<Leaving>(ctx.db, 'select id, slug, level, area_of, owner_user_id, steward_user_id from workspaces where id = $1', [document.workspace_id]);
    if (from) exit = await mayGo(ctx.db, actor.orgId, actor, { label: document.slug, document: document.id }, from, to);
  }
  const head = across ? await headVersion(ctx.db, document) : undefined;
  // A workspace icon is named as pack/name; the head's text says which ones it uses.
  const text = head ? [head.yaml, ...Object.values(head.imports)].join('\n') : '';
  const moved = await ctx.db.transaction(async (tx) => {
    const taken = await tx.query('select 1 as x from documents where workspace_id = $1 and slug = $2', [to.id, slug]);
    if (taken.length) throw conflict(`${to.name} already has a diagram at ${slug}; pick another slug or rename that one first`);
    // An address another document held before stays that document's for good (VAN-3045).
    if (await addressHeld(tx, actor.orgId, 'document', to.id, slug, document.id)) throw conflict(`${to.slug}/${slug} was another document's address, and an old address always finds the thing that had it; pick another slug`);
    const icons = await tx.query<{ id: string }>('select id from workspace_icons where workspace_id = $1', [document.workspace_id]);
    const named = icons.map((i) => i.id).filter((id) => text.includes(id));
    if (named.length) {
      await tx.query(
        `insert into workspace_icons (workspace_id, org_id, id, hash, content_type, size)
           select $2, org_id, id, hash, content_type, size from workspace_icons where workspace_id = $1 and id = any($3::text[])
         on conflict (workspace_id, id) do nothing`,
        [document.workspace_id, to.id, named],
      );
    }
    // A rename in place keeps its folder; a document that leaves its workspace leaves its folder too.
    const rows = await tx.query<DocumentRow>(
      'update documents set workspace_id = $2, slug = $3, folder_id = case when workspace_id = $2 then folder_id end, place = case when workspace_id = $2 then place end where id = $1 returning *',
      [document.id, to.id, slug],
    );
    await tx.query('update publications set workspace_id = $2 where document_id = $1', [document.id, to.id]);
    await tx.query('update revisions set workspace_id = $2 where document_id = $1 and workspace_id is not null', [document.id, to.id]);
    // A kind's items go with it, so one kept in an area of its space would leave the area: its steward moves each back to the space first (VAN-2033).
    const kept = across ? await tx.query<{ key: string; area: string }>("select i.key, w.slug as area from item_rows i join item_kinds k on k.id = i.kind_id join workspaces w on w.id = i.workspace_id where k.document_id = $1 and w.kind = 'area' and i.workspace_id <> $2 order by i.key", [document.id, document.workspace_id]) : [];
    if (kept.length) throw badRequest(`${document.slug} defines a kind whose items ${kept.map((k) => `${k.key} (in ${k.area})`).join(', ')} sit in an area, and a kind's items go where it goes: the area's steward brings each back to the space first (vantage_item area false, with why)`);
    const kinds = await tx.query<{ id: string; series_id: string | null }>('update item_kinds set workspace_id = $2 where document_id = $1 returning id, series_id', [document.id, to.id]);
    if (kinds.length && everyoneArea(to)) throw badRequest(`${document.slug} defines a kind, and ${to.slug} holds things to read, never a kind: its items would all go with it. Move the items the organization should read, one by one`);
    const items = kinds.length ? await tx.query<{ key: string }>('update item_rows set workspace_id = $2 where kind_id = any($1::text[]) returning key', [kinds.map((k) => k.id), to.id]) : [];
    // A kind that keeps numbers of its own takes them along; any other gives its items to the code of the space it goes to, and each old key still finds its item (VAN-3144).
    for (const k of across ? kinds : []) {
      if (k.series_id) {
        await tx.query('update key_series set workspace_id = $2 where id = $1', [k.series_id, to.id]);
        continue;
      }
      const series = await spaceSeries(tx, to.id);
      const ids = await tx.query<{ id: string }>('select id from item_rows where kind_id = $1 and series_id is distinct from $2 order by created_at, number, id', [k.id, series]);
      await intoSeries(tx, actor.orgId, ids.map((r) => r.id), series);
      await tx.query('update key_codes set series_id = $2 where kind_id = $1 and home_id = $1', [k.id, series]);
    }
    // The items move with no event, so the read models that hold them are told here (VAN-3123).
    await kindsMoved(tx, kinds.map((k) => k.id));
    await openKindsMoved(tx, kinds.map((k) => k.id));
    await placeKindsMoved(tx, kinds.map((k) => k.id));
    await wantReaders(tx, items.map((i) => i.key));
    const details = { documentId: document.id, slug: document.slug, newSlug: slug, name: document.name, from: document.workspace_id, to: to.id, icons: named.length, items: items.length };
    if (!actor.quiet) await audit(tx, ctx.log, { orgId: actor.orgId, who: actor.who, what: 'document.move', surface: actor.surface, target: `workspace:${document.workspace_id}`, details });
    if (across && !actor.quiet) await audit(tx, ctx.log, { orgId: actor.orgId, who: actor.who, what: 'document.move', surface: actor.surface, target: `workspace:${to.id}`, details });
    await auditCrossing(tx, ctx.log, actor, exit, to.slug);
    return rows[0]!;
  });
  // Live data comes from the workspace's connectors, so only a new workspace draws it again.
  if (across) await enqueueDraw(ctx.db, { orgId: actor.orgId, kind: 'overlay', documentId: document.id, payload: { reason: 'moved' } });
  ctx.log.info('document.moved', { documentId: document.id, from: document.workspace_id, to: to.id, slug: document.slug, newSlug: slug, by: actor.userId });
  if (!across) return moved;
  // The links that named it, and its own to its old neighbours, follow it (VANW-910).
  const was = (await workspaceById(ctx.db, document.workspace_id))?.slug ?? '';
  const relinked = await relinkMoved(ctx, actor, moved, { slug: document.slug, workspace: was }, { workspace: to.slug });
  return { ...moved, relinked };
}
