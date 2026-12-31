/**
 * What the search index holds of each thing (VAN-3084): one indexed item
 * per page of a document, per decision record, per journal day, and per
 * tracked item, while its workspace is in service. A thing that is gone, or
 * whose workspace is archived or deleted (VAN-3077), builds nothing, and
 * the feed turns what the index held of it into removals.
 */
import { mayLeaveSql } from '../areas/area.ts';
import { narrowPage, shownPages } from '../access/narrow.ts';
import { documentHidden, NO_ONE, readerNarrowing } from '../access/narrowing.ts';
import { EDITED, UNRETRACTED } from '../tracking/note-sql.ts';
import { createHash } from 'node:crypto';
import { collectionOf, type AccessEntry, type IndexedItem, type IndexKind, type IndexProperties } from '@vantage/publish';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { readPage } from '../documents/pages.ts';
import { pagePaths } from '../text/things.ts';
import { itemLink, pageLink, recordLink } from '../text/links.ts';
import { refOf } from '../decisions/repo.ts';
import { stateById } from '../tracking/store.ts';
import { ownerKey, ownerLabels } from '../tracking/owner.ts';
import { accessCache, type AccessCache, type IndexWorkspace } from './access.ts';
import { journalDayOf } from './journal.ts';
import { mirroredSource, mirrorNotice } from '../tracking/mirrored.ts';

/** The kinds of thing the feed names; a workspace stands for everything in it, and access for who may open it. */
export type Thing = 'document' | 'record' | 'item' | 'journal' | 'workspace' | 'access';

/** A thing the index holds items of. */
export type Leaf = Exclude<Thing, 'workspace' | 'access'>;

/** One indexed item and the thing it came from, as the index's ledger keeps it. */
export interface Built {
  readonly item: IndexedItem;
  readonly thing: Leaf;
  readonly thingId: string;
  readonly workspaceId: string;
}

/** A stable index id for a thing: its kind, then a hash, so it holds only letters, digits, and `_`. */
export const indexId = (kind: IndexKind, ...parts: string[]): string => `${kind}_${createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 40)}`;

/** The hub's mark, which every indexed item shows as its icon. */
const iconOf = (ctx: AppContext): string => `${ctx.config.PUBLIC_URL.replace(/\/$/, '')}/icon-192.png`;

/** The workspace a thing sits in, if it is in service. */
export async function workspaceInService(ctx: AppContext, id: string): Promise<IndexWorkspace | undefined> {
  return maybe<IndexWorkspace>(ctx.dbRead, 'select w.id, w.org_id, w.slug, w.kind, w.owner_user_id, coalesce(u.email, \'\') as owner_email from workspaces w left join users u on u.id = w.owner_user_id where w.id = $1 and w.disabled_at is null and ' + mayLeaveSql('w'), [id]);
}

function item(ctx: AppContext, ws: IndexWorkspace, acl: readonly AccessEntry[], kind: IndexKind, id: string, p: Omit<IndexProperties, 'iconUrl' | 'workspace' | 'kind'>, content: string): IndexedItem {
  return { id, collection: collectionOf(kind), properties: { ...p, iconUrl: iconOf(ctx), workspace: ws.slug, kind }, content, acl };
}

/** The workspace a thing sits in and who may find what it holds; none when it is out of service or nobody may. The nightly check asks the same (reconcile.ts). */
export async function placed(ctx: AppContext, workspaceId: string, access: AccessCache): Promise<{ ws: IndexWorkspace; acl: readonly AccessEntry[] } | undefined> {
  const ws = await workspaceInService(ctx, workspaceId);
  const acl = ws ? (await access(ws)).acl : [];
  return ws && acl.length ? { ws, acl } : undefined;
}

/** A page's title: its first heading, else its document's name and its path. */
const pageTitle = (doc: string, path: string, text: string): string => /^#\s+(.+)$/m.exec(text)?.[1]?.trim() || `${doc}: ${path}`;

/** A document's pages the index may hold, read as no one in particular; none when it is hidden or has no version. */
async function shownToIndex(ctx: AppContext, doc: NonNullable<Awaited<ReturnType<typeof documentById>>>) {
  const head = await headVersion(ctx.dbRead, doc);
  // The index is shared by every reader of the workspace: what is restricted stays out of it (VAN-2012).
  if (!head || (await documentHidden(ctx.dbRead, NO_ONE, doc.id))) return undefined;
  const n = await readerNarrowing(ctx.dbRead, NO_ONE, doc);
  return { head, n, paths: shownPages(n, pagePaths(head)) };
}

/** The index ids a document's pages take, by the same rule that builds them; the nightly check counts with it. */
export async function documentIndexIds(ctx: AppContext, id: string): Promise<string[]> {
  const doc = await documentById(ctx.dbRead, id);
  const shown = doc ? await shownToIndex(ctx, doc) : undefined;
  return shown ? shown.paths.map((path) => indexId('page', id, path)) : [];
}

async function documentItems(ctx: AppContext, id: string, access: AccessCache): Promise<Built[]> {
  const doc = await documentById(ctx.dbRead, id);
  const at = doc && (await placed(ctx, doc.workspace_id, access));
  const shown = doc && at ? await shownToIndex(ctx, doc) : undefined;
  if (!doc || !at || !shown) return [];
  const { ws, acl } = at;
  const { head, n } = shown;
  const out: Built[] = [];
  for (const path of shown.paths) {
    const text = narrowPage(n, path, (await readPage(ctx, head, path)) ?? '') ?? '';
    const props = { title: pageTitle(doc.name, path, text), url: pageLink(ctx, ws.slug, doc.slug, head.yaml, path), state: '', date: new Date(doc.updated_at).toISOString(), owner: ws.kind === 'personal' ? ws.owner_email : '', source: 'vantage' };
    out.push({ item: item(ctx, ws, acl, 'page', indexId('page', doc.id, path), props, text), thing: 'document', thingId: doc.id, workspaceId: ws.id });
  }
  return out;
}

async function recordItems(ctx: AppContext, id: string, access: AccessCache): Promise<Built[]> {
  const d = await maybe<{ id: string; prefix: string; number: number; title: string; status: string; owner: string | null; updated_at: Date; context: string; decision: string; design: string; consequences: string; alternatives: { option: string; rejected: string }[]; workspace_id: string }>(
    ctx.dbRead,
    'select d.id, r.prefix, d.number, d.title, d.status, d.owner, d.updated_at, d.context, d.decision, d.design, d.consequences, d.alternatives, r.workspace_id from decisions d join decision_registries r on r.id = d.registry_id where d.id = $1',
    [id],
  );
  const at = d && (await placed(ctx, d.workspace_id, access));
  if (!d || !at) return [];
  const { ws, acl } = at;
  const ref = refOf(d);
  const sections = [['Context', d.context], ['Decision', d.decision], ['Design', d.design], ['Consequences', d.consequences], ['Alternatives considered', d.alternatives.map((a) => `### ${a.option}\n\n${a.rejected}`).join('\n\n')]].filter(([, text]) => text);
  const content = sections.map(([h, text]) => `## ${h}\n\n${text}`).join('\n\n');
  const props = { title: `${ref} ${d.title}`, url: recordLink(ctx, ws.slug, ref), state: d.status, date: new Date(d.updated_at).toISOString(), owner: d.owner ?? '', source: 'vantage' };
  return [{ item: item(ctx, ws, acl, 'record', indexId('record', d.id), props, content), thing: 'record', thingId: d.id, workspaceId: ws.id }];
}

/** An item's comments, oldest first, as lines its text folds in; a comment a tracker kept says who wrote it there, and when. */
async function notesOf(ctx: AppContext, itemId: string): Promise<string[]> {
  const rows = await ctx.dbRead.query<{ at: Date; text: string; said: string | null; name: string | null }>(
    `select coalesce((e.data -> 'said' ->> 'at')::timestamptz, e.at) as at, coalesce(${EDITED('e')}, e.data ->> 'text') as text, e.data -> 'said' ->> 'name' as said, coalesce(u.display_name, u.email) as name from item_events e left join users u on u.id = e.actor_id where e.item_id = $1 and e.type = 'noted' and ${UNRETRACTED('e')} order by e.position`,
    [itemId],
  );
  return rows.map((r) => `${r.said ?? r.name ?? 'someone'}, ${new Date(r.at).toISOString().slice(0, 10)}: ${r.text}`);
}

async function trackedItems(ctx: AppContext, id: string, access: AccessCache): Promise<Built[]> {
  const s = await stateById(ctx.dbRead, id);
  // A discarded item leaves the index with every other view (VAN-3109).
  const at = s && !s.discarded && (await placed(ctx, s.workspaceId, access));
  if (!s || !at) return [];
  const { ws, acl } = at;
  const body = s.bodyId ? ((await maybe<{ text: string }>(ctx.dbRead, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '') : '';
  const notes = await notesOf(ctx, s.id);
  const mirror = await mirroredSource(ctx.dbRead, s);
  const owner = s.owner ? ((await ownerLabels(ctx.dbRead, [s.owner])).get(ownerKey(s.owner)) ?? '') : '';
  // A mirrored item's text opens with the line a search assistant repeats: where it is kept and where to change it (VAN-3076).
  const content = [...(mirror?.live ? [mirrorNotice(mirror)] : []), body.trim(), ...(notes.length ? [`## Comments\n\n${notes.join('\n\n')}`] : [])].filter(Boolean).join('\n\n');
  const props = { title: `${s.key} ${s.title}`, url: itemLink(ctx, ws.slug, s.key), state: s.state, date: new Date(s.stateSince).toISOString(), owner, source: mirror ? `${mirror.tracker} ${mirror.ticket}` : 'vantage' };
  return [{ item: item(ctx, ws, acl, 'item', indexId('item', s.id), props, content), thing: 'item', thingId: s.id, workspaceId: ws.id }];
}

async function journalItems(ctx: AppContext, thingId: string, access: AccessCache): Promise<Built[]> {
  const [workspaceId, day] = thingId.split('/');
  const at = workspaceId && day ? await placed(ctx, workspaceId, access) : undefined;
  const j = at && day ? await journalDayOf(ctx, at.ws.id, day) : undefined;
  if (!at || !j) return [];
  const { ws, acl } = at;
  const props = { title: j.title, url: j.url, state: '', date: j.updatedAt.toISOString(), owner: j.owner, source: 'vantage' };
  return [{ item: item(ctx, ws, acl, 'journal', indexId('journal', ws.id, j.day), props, j.text), thing: 'journal', thingId, workspaceId: ws.id }];
}

/** What the index should hold of one thing now; nothing when it is gone, out of service, or nobody may find it. */
export function buildThing(ctx: AppContext, thing: Leaf, id: string, access: AccessCache = accessCache(ctx.dbRead)): Promise<Built[]> {
  switch (thing) {
    case 'document':
      return documentItems(ctx, id, access);
    case 'record':
      return recordItems(ctx, id, access);
    case 'item':
      return trackedItems(ctx, id, access);
    case 'journal':
      return journalItems(ctx, id, access);
  }
}
