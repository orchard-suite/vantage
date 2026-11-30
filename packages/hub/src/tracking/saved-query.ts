/**
 * Saved queries (VAN-3042): a query's text with a name, an owner, and a
 * link, one slug per organization. Anyone in the organization opens one
 * and reads its items as themselves; only its owner rewrites or removes
 * it. Its text form is a header and the query:
 *
 *   ---
 *   name: Team backlog
 *   ---
 *
 *   kind: SW state: open sort: age
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { parseQuery } from './query.ts';

export const QUERIES = 'queries';
export const SLUG = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface SavedQuery {
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly owner: string;
  readonly mine: boolean;
  readonly updated: string;
}

interface Row {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly owner_id: string;
  readonly owner: string;
  readonly updated_at: Date;
}

const SELECT = "select q.id, q.slug, q.name, q.text, q.owner_id, coalesce(u.email, u.display_name, 'a person') as owner, q.updated_at from saved_queries q left join users u on u.id = q.owner_id";

const shaped = (p: Principal, r: Row): SavedQuery => ({ slug: r.slug, name: r.name, text: r.text, owner: r.owner, mine: r.owner_id === p.userId, updated: new Date(r.updated_at).toISOString().slice(0, 10) });

export const savedLink = (ctx: Pick<AppContext, 'config'>, slug: string): string => `${ctx.config.PUBLIC_URL}/${QUERIES}/${encodeURIComponent(slug)}`;

/** One saved query of the caller's organization, or a refusal that names where they are listed. */
export async function savedQuery(ctx: AppContext, p: Principal, slug: string): Promise<SavedQuery> {
  const r = await maybe<Row>(ctx.db, `${SELECT} where q.org_id = $1 and q.slug = $2`, [p.orgId, slug]);
  if (!r) throw new HttpError(404, `no saved query ${slug}; vantage_outline ${QUERIES} lists them`);
  return shaped(p, r);
}

/** The text a `saved:` clause reads in place. */
export async function savedText(ctx: AppContext, p: Principal, slug: string): Promise<string> {
  const q = await savedQuery(ctx, p, slug);
  if (parseQuery(q.text).change.length) throw badRequest(`saved query ${slug} carries a change; a saved query only names items`);
  return q.text;
}

/** The caller's saved queries first, then the organization's, newest first, a page at a time. */
export async function listSaved(ctx: AppContext, p: Principal, limit: number, offset = 0): Promise<{ queries: SavedQuery[]; total: number }> {
  const total = Number((await ctx.db.query<{ n: number }>('select count(*)::int as n from saved_queries where org_id = $1', [p.orgId]))[0]?.n ?? 0);
  const rows = await ctx.db.query<Row>(`${SELECT} where q.org_id = $1 order by (q.owner_id = $2) desc, q.updated_at desc, q.slug limit ${Math.min(Math.max(1, limit), 100)} offset ${Math.max(0, offset)}`, [p.orgId, p.userId]);
  return { queries: rows.map((r) => shaped(p, r)), total };
}

/** A saved query's text form, the one a read answers and a write takes. */
export function savedQueryText(q: SavedQuery, link: string): string {
  return ['---', `query: ${q.slug}`, `name: ${q.name}`, `owner: ${q.owner}`, `updated: ${q.updated}`, `url: ${link}`, '---', '', q.text, ''].join('\n');
}

/** The header and the query a write gives. Only the name is the writer's; the rest of the header is the hub's. */
export function parseSavedText(text: string): { name?: string; query: string } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  const head = m ? m[1]! : '';
  const body = (m ? m[2]! : text).trim();
  const name = /^name:\s*(.+)$/m.exec(head)?.[1]?.trim();
  return { ...(name ? { name } : {}), query: body.split('\n').map((l) => l.trim()).filter(Boolean).join(' ') };
}

/** Saves a query by its slug: makes it, or rewrites the caller's own. An empty query removes it. */
export async function writeSaved(ctx: AppContext, p: Principal, slug: string, text: string): Promise<{ status: 'created' | 'saved' | 'unchanged'; message: string }> {
  if (!SLUG.test(slug)) throw badRequest(`${slug} is not a query's slug: lower case letters, digits, and dashes, at most 64`);
  const given = parseSavedText(text);
  const existing = await maybe<Row>(ctx.db, `${SELECT} where q.org_id = $1 and q.slug = $2`, [p.orgId, slug]);
  if (existing && existing.owner_id !== p.userId) throw forbidden(`${QUERIES}/${slug} is ${existing.owner}'s; save yours under another slug`);
  if (!given.query) {
    if (!existing) throw badRequest('a saved query needs its query under the header');
    await ctx.db.query('delete from saved_queries where id = $1', [existing.id]);
    return { status: 'saved', message: `removed ${QUERIES}/${slug}` };
  }
  const parsed = parseQuery(given.query);
  if (parsed.change.length) throw badRequest('a saved query only names items; send a change after | as a command, never save one');
  const name = (given.name ?? existing?.name ?? slug).slice(0, 200);
  if (existing) {
    if (existing.text === given.query && existing.name === name) return { status: 'unchanged', message: `unchanged: ${QUERIES}/${slug}` };
    await ctx.db.query('update saved_queries set name = $2, text = $3, updated_at = now() where id = $1', [existing.id, name, given.query]);
    return { status: 'saved', message: `saved ${QUERIES}/${slug}` };
  }
  await ctx.db.query('insert into saved_queries (id, org_id, slug, name, text, owner_id) values ($1, $2, $3, $4, $5, $6)', [randomId(), p.orgId, slug, name, given.query, p.userId]);
  return { status: 'created', message: `saved ${QUERIES}/${slug}; whoever opens it reads its items as themselves` };
}
