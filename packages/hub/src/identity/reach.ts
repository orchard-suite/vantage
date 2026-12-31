/**
 * What a reader is told about a thing they cannot open (VAN-3045): never
 * "not found" for a thing that exists. Access follows the thing's current
 * place (VAN-2008), so the answer names the workspace it sits in and who
 * can grant access there. Three things answer as if nothing were there:
 * a workspace out of service, for everyone (VAN-3077); a thing that is
 * restricted from the reader, which stays out of every answer to them
 * (VAN-2012); and a thing in a workspace that is gone. A thing that was
 * deleted says so, and when.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError, notFound } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { stakeholderText } from '../filers.ts';
import { stakeholderSql } from '../tracking/sql-rules.ts';
import { addressesOf, thingsById, type Thing } from './things.ts';

interface PlaceRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly level: string | null;
  readonly disabled_at: Date | null;
  readonly owner_user_id: string | null;
}

/**
 * Whether a thing in this place stays out of every answer to a reader who cannot open it. Today a
 * workspace whose level is restricted (VAN-2015) hides all it holds; a thing that narrows its own
 * access inside a workspace (VANR-65) answers here too, by its id.
 */
export function hiddenFrom(ws: Pick<PlaceRow, 'level'>, _thingId?: string): boolean {
  return ws.level === 'restricted';
}

/** The people who can grant access to a workspace: its owner and the people who author it, at most five; none when only an admin can. */
export async function grantorsOf(db: Db, workspaceId: string): Promise<string[]> {
  const rows = await db.query<{ who: string }>(
    `select coalesce(u.email, u.display_name) as who from (
        select owner_user_id as user_id, 0 as rank from workspaces where id = $1 and owner_user_id is not null
        union all
        select subject_id, 1 from grants where workspace_id = $1 and subject_kind = 'user' and role = 'author'
      ) g join users u on u.id = g.user_id
      where u.disabled_at is null and coalesce(u.email, u.display_name) is not null
      group by coalesce(u.email, u.display_name) order by min(g.rank), 1 limit 5`,
    [workspaceId],
  );
  return rows.map((r) => r.who);
}

/**
 * The answer for a reader who cannot open a workspace: that `what` exists there and who to ask, as
 * a 403; or not found, when the workspace is out of service, gone, or hides what it holds. A
 * stakeholder of the workspace is told that standing, which is what bounds them there. In one that
 * hides what it holds they are told so only when they named the workspace itself (`space`), since
 * a thing in it stays out of every answer.
 */
export async function closedAnswer(db: Db, workspaceId: string | null, what: string, reader: Pick<Principal, 'userId' | 'token' | 'module'>, o: { readonly space?: true } = {}): Promise<HttpError> {
  const ws = workspaceId ? await maybe<PlaceRow>(db, 'select id, slug, name, level, disabled_at, owner_user_id from workspaces where id = $1', [workspaceId]) : undefined;
  if (!ws || ws.disabled_at) return notFound(what);
  const hidden = hiddenFrom(ws);
  const person = !reader.module && reader.token?.kind !== 'automation';
  if (person && (!hidden || o.space) && (await maybe(db, `select 1 as x where ${stakeholderSql('$1', '$2')}`, [ws.id, reader.userId]))) return new HttpError(403, stakeholderText(ws.name), { exists: true, workspace: ws.slug, stakeholder: true });
  if (hidden) return notFound(what);
  const grantors = await grantorsOf(db, ws.id);
  const ask = grantors.length ? `ask ${grantors.join(' or ')}` : 'ask an admin of the organization';
  return new HttpError(403, `${what} exists in ${ws.name} (${ws.slug}), which you cannot open; ${ask} for access`, { exists: true, workspace: ws.slug, grantors });
}

/** The answer for a thing that was deleted: it existed, and when it went; a document also says where the views and pages it held went (VANW-910), and as what still exists, a browser shows those words. Not found while its workspace is out of service, gone, or hides it. */
export async function goneAnswer(db: Db, thing: Thing, what: string): Promise<HttpError> {
  const ws = thing.workspace_id ? await maybe<PlaceRow>(db, 'select id, slug, name, level, disabled_at, owner_user_id from workspaces where id = $1', [thing.workspace_id]) : undefined;
  if (!ws || ws.disabled_at || hiddenFrom(ws, thing.id)) return notFound(what);
  const when = thing.deleted_at ?? new Date();
  const went = thing.kind === 'document' ? await wentTo(db, thing) : [];
  const where = went.length ? `; what it held is now at ${went.slice(0, WENT_LISTED).join(', ')}${went.length > WENT_LISTED ? `, and ${went.length - WENT_LISTED} more` : ''}` : '';
  return new HttpError(410, `${what} was deleted on ${when.toISOString().slice(0, 10)}${where}`, { deleted: when.toISOString(), ...(went.length ? { went, exists: true } : {}) });
}

const WENT_LISTED = 10;

/** Where the views and pages a deleted document held are now, each as workspace/document#view, when a split sent them on; a place hidden from everyone is left out. */
async function wentTo(db: Db, doc: Thing): Promise<string[]> {
  const ids = (await db.query<{ thing_id: string }>("select distinct a.thing_id from thing_aliases a join things t on t.id = a.thing_id where a.org_id = $1 and a.home_id = $2 and a.kind in ('view', 'page') and t.deleted_at is null", [doc.org_id, doc.id])).map((r) => r.thing_id);
  if (!ids.length) return [];
  const things = await thingsById(db, doc.org_id, ids);
  const places = await db.query<{ id: string; level: string | null; disabled_at: Date | null; slug: string }>('select id, level, disabled_at, slug from workspaces where id = any($1::text[])', [[...new Set(things.flatMap((t) => (t.workspace_id ? [t.workspace_id] : [])))]]);
  const open = new Set(places.filter((w) => !w.disabled_at && !hiddenFrom(w)).map((w) => w.id));
  const addresses = await addressesOf(db, doc.org_id, things.filter((t) => t.workspace_id && open.has(t.workspace_id)));
  return [...new Set(addresses.values())].sort();
}
