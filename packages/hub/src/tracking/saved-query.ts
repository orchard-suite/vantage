/**
 * Saved queries (VAN-3042): a query's text with a name, an owner, and a
 * link, one slug per organization. Anyone in the organization opens one
 * and reads its items as themselves; only its owner rewrites or removes
 * it. It is its owner's own view, or shared in a space they write
 * (VAN-5044), whose Work tab then lists it for everyone. Its text form is
 * a header and the query:
 *
 *   ---
 *   name: Team backlog
 *   space: shop
 *   ---
 *
 *   kind: SW state: open sort: age
 *
 * With `plans: true` in the header its owner plans from it on
 * Orchestrate's Plans (VAN-3211): the next batch of what it finds that no
 * plan holds, in its `sort` and up to its `limit`.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { ownHand, usedByOther } from '../badges/did.ts';
import { randomId } from '../crypto.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { parseQuery } from './query.ts';
import { requireWorkspace } from '../authz.ts';
import { MIRRORED_QUERY } from './saved-mirrored.ts';

export const QUERIES = 'queries';
export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface SavedQuery {
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly owner: string;
  readonly mine: boolean;
  readonly updated: string;
  /** The space it is shared in, by slug; absent while it is its owner's own. */
  readonly space?: string;
  /** Its owner plans batches of it from Orchestrate's Plans. */
  readonly plans?: true;
}

interface Row {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly owner_id: string;
  readonly owner: string;
  readonly updated_at: Date;
  readonly workspace_id: string | null;
  readonly space: string | null;
  readonly in_plans: boolean;
  readonly mirrored: boolean;
}

const SELECT = `select q.id, q.slug, q.name, q.text, q.owner_id, coalesce(u.email, u.display_name, 'a person') as owner, q.updated_at, q.workspace_id, w.slug as space, q.in_plans, ${MIRRORED_QUERY} as mirrored from saved_queries q left join users u on u.id = q.owner_id left join workspaces w on w.id = q.workspace_id`;

const shaped = (p: Principal, r: Row): SavedQuery => ({ slug: r.slug, name: r.name, text: r.text, owner: r.owner, mine: r.owner_id === p.userId && !r.mirrored, updated: new Date(r.updated_at).toISOString().slice(0, 10), ...(r.space ? { space: r.space } : {}), ...(r.in_plans ? { plans: true as const } : {}) });

export const savedLink = (ctx: Pick<AppContext, 'config'>, slug: string): string => `${ctx.config.PUBLIC_URL}/${QUERIES}/${encodeURIComponent(slug)}`;

/** One saved query of the caller's organization, or a refusal that names where they are listed. */
export async function savedQuery(ctx: AppContext, p: Principal, slug: string): Promise<SavedQuery> {
  const r = await maybe<Row>(ctx.db, `${SELECT} where q.org_id = $1 and q.slug = $2`, [p.orgId, slug]);
  if (!r) throw new HttpError(404, `no saved query ${slug}; vantage_outline ${QUERIES} lists them`);
  return shaped(p, r);
}

/** The text a `saved:` clause reads in place. Every run of a saved query reads it here, so this keeps the day it was last run, once a day. */
export async function savedText(ctx: AppContext, p: Principal, slug: string): Promise<string> {
  const q = await savedQuery(ctx, p, slug);
  if (parseQuery(q.text).change.length) throw badRequest(`saved query ${slug} carries a change; a saved query only names items`);
  await ctx.db.query(
    `with opened as (update saved_queries set opened_at = now() where org_id = $1 and slug = $2 and (opened_at is null or opened_at < now() - interval '1 day')),
     ${usedByOther('view-opened', 'select slug as id, org_id, owner_id as maker from saved_queries where org_id = $1 and slug = $2', '$3')}`,
    [p.orgId, slug, ownHand(p) ? p.userId : null],
  );
  return q.text;
}

/** The caller's saved queries first, then the organization's, newest first, a page at a time. */
export async function listSaved(ctx: AppContext, p: Principal, limit: number, offset = 0): Promise<{ queries: SavedQuery[]; total: number }> {
  const total = Number((await ctx.db.query<{ n: number }>('select count(*)::int as n from saved_queries where org_id = $1', [p.orgId]))[0]?.n ?? 0);
  const rows = await ctx.db.query<Row>(`${SELECT} where q.org_id = $1 order by (q.owner_id = $2) desc, q.updated_at desc, q.slug limit ${Math.min(Math.max(1, limit), 100)} offset ${Math.max(0, offset)}`, [p.orgId, p.userId]);
  return { queries: rows.map((r) => shaped(p, r)), total };
}

/** The views a space's Work tab lists: the reader's own, then those shared in the space, by name. */
export async function viewsIn(ctx: AppContext, p: Principal, workspaceId: string): Promise<SavedQuery[]> {
  const rows = await ctx.dbRead.query<Row>(`${SELECT} where q.org_id = $1 and ((q.owner_id = $2 and q.workspace_id is null) or q.workspace_id = $3) order by (q.workspace_id is null) desc, lower(q.name), q.slug limit 100`, [p.orgId, p.userId, workspaceId]);
  return rows.map((r) => shaped(p, r));
}

/** The caller's own saved queries, wherever they are shared, by name: what Settings lists. */
export async function ownSaved(ctx: AppContext, p: Principal): Promise<SavedQuery[]> {
  const rows = await ctx.dbRead.query<Row>(`${SELECT} where q.org_id = $1 and q.owner_id = $2 order by lower(q.name), q.slug limit 100`, [p.orgId, p.userId]);
  return rows.map((r) => shaped(p, r));
}

/** A saved query's text form, the one a read answers and a write takes. */
export function savedQueryText(q: SavedQuery, link: string): string {
  return ['---', `query: ${q.slug}`, `name: ${q.name}`, ...(q.space ? [`space: ${q.space}`] : []), ...(q.plans ? ['plans: true'] : []), `owner: ${q.owner}`, `updated: ${q.updated}`, `url: ${link}`, '---', '', q.text, ''].join('\n');
}

/** The header and the query a write gives. The name, the space, and whether it is planned from are the writer's; the rest of the header is the hub's. */
export function parseSavedText(text: string): { name?: string; space?: string; plans?: boolean; query: string } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  const head = m ? m[1]! : '';
  const body = (m ? m[2]! : text).trim();
  const name = /^name:\s*(.+)$/m.exec(head)?.[1]?.trim();
  const space = /^space:\s*(.+)$/m.exec(head)?.[1]?.trim();
  const plans = /^plans:\s*(true|false|yes|no)\s*$/m.exec(head)?.[1];
  return { ...(name ? { name } : {}), ...(space ? { space } : {}), ...(plans ? { plans: plans === 'true' || plans === 'yes' } : {}), query: body.split('\n').map((l) => l.trim()).filter(Boolean).join(' ') };
}

/** Saves a query by its slug: makes it, or rewrites the caller's own. An empty query removes it. */
export async function writeSaved(ctx: AppContext, p: Principal, slug: string, text: string): Promise<{ status: 'created' | 'saved' | 'unchanged'; message: string }> {
  if (!SLUG.test(slug)) throw badRequest(`${slug} is not a query's slug: lower case letters, digits, and dashes, at most 64`);
  const given = parseSavedText(text);
  const existing = await maybe<Row>(ctx.db, `${SELECT} where q.org_id = $1 and q.slug = $2`, [p.orgId, slug]);
  if (existing && existing.owner_id !== p.userId) throw forbidden(`${QUERIES}/${slug} is ${existing.owner}'s; save yours under another slug`);
  if (existing?.mirrored) throw forbidden(`${QUERIES}/${slug} follows a filter in its tracker until ${existing.space} cuts over; change the filter there, or save yours under another slug`);
  if (!given.query) {
    if (!existing) throw badRequest('a saved query needs its query under the header');
    await ctx.db.query('delete from saved_queries where id = $1', [existing.id]);
    return { status: 'saved', message: `removed ${QUERIES}/${slug}` };
  }
  const parsed = parseQuery(given.query);
  if (parsed.change.length) throw badRequest('a saved query only names items; send a change after | as a command, never save one');
  const name = (given.name ?? existing?.name ?? slug).slice(0, 200);
  // Shared in a space only by someone who writes it; with no space named it is the owner's own.
  const space = given.space ? (await requireWorkspace(ctx.db, p, given.space, 'author')).id : null;
  const plans = given.plans ?? existing?.in_plans ?? false;
  const where = `${given.space ? `, shared in ${given.space}` : ''}${plans ? ', shown in Plans' : ''}`;
  if (existing) {
    if (existing.text === given.query && existing.name === name && existing.workspace_id === space && existing.in_plans === plans) return { status: 'unchanged', message: `unchanged: ${QUERIES}/${slug}` };
    await ctx.db.query('update saved_queries set name = $2, text = $3, workspace_id = $4, in_plans = $5, updated_at = now() where id = $1', [existing.id, name, given.query, space, plans]);
    return { status: 'saved', message: `saved ${QUERIES}/${slug}${where}` };
  }
  await ctx.db.query('insert into saved_queries (id, org_id, slug, name, text, owner_id, workspace_id, in_plans) values ($1, $2, $3, $4, $5, $6, $7, $8)', [randomId(), p.orgId, slug, name, given.query, p.userId, space, plans]);
  return { status: 'created', message: `saved ${QUERIES}/${slug}${where}; whoever opens it reads its items as themselves` };
}

/** A saved query shared in a space, by its slug, or undefined when the space shares none of that slug. */
export async function sharedIn(db: Db, orgId: string, spaceId: string, slug: string): Promise<{ readonly name: string; readonly owner: string } | undefined> {
  return maybe<{ name: string; owner: string }>(db, `select q.name, coalesce(u.email, u.display_name, 'a person') as owner from saved_queries q left join users u on u.id = q.owner_id where q.org_id = $1 and q.workspace_id = $2 and q.slug = $3`, [orgId, spaceId, slug]);
}

/** Stops sharing a saved query in a space, a lead's act on the space's setup (VAN-3179): its owner keeps it as their own. Answers whether the space shared it. */
export async function unshareSaved(db: Db, orgId: string, spaceId: string, slug: string): Promise<boolean> {
  return (await db.query('update saved_queries set workspace_id = null, updated_at = now() where org_id = $1 and workspace_id = $2 and slug = $3 returning id', [orgId, spaceId, slug])).length > 0;
}
