/**
 * Documents out of their space's main list (VAN-3046): one that is archived,
 * with the document that took its place when one did, and one written for
 * agents. Each still opens by its address, is found by a search, and is
 * read by an agent as any other. The document's own text says it
 * (`archived`, `replaced_by`, `for`), and a save keeps it on the row, the
 * replacement by its id.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, workspaceBySlug } from '../authz.ts';
import { documentHidden } from '../access/narrowing.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, HttpError } from '../http.ts';
import { thingAt } from '../identity/things.ts';
import { requireDocumentAt } from '../text/things.ts';
import type { AsideFacts } from './aside-model.ts';

/** In the main list (`d` documents). */
export const IN_USE = '(not d.archived and not d.for_agents)';

/** The documents one points at, one after the other, itself left out; a ring ends where it closes. */
const CHAIN = `with recursive chain as (
    select d.replaced_by_id as id, 1 as n, array[d.id] as seen from documents d where d.id = $1 and d.replaced_by_id is not null
    union all select d.replaced_by_id, c.n + 1, c.seen || d.id from chain c join documents d on d.id = c.id where d.replaced_by_id is not null and not d.replaced_by_id = any(c.seen || d.id))`;

/**
 * The document a save says took this one's place, by id. It has to be there
 * and open to the writer, and it may not lead back here. A name the version
 * before gave too keeps the id it had, so a document that moved since is
 * still the one, and one deleted since stops no save.
 */
export async function replacementId(ctx: AppContext, tx: Db, doc: { readonly id: string; readonly org_id: string; readonly replaced_by_id: string | null }, says: AsideFacts, before: string | undefined, writer: Principal | undefined): Promise<string | null> {
  const ref = says.replacedBy;
  if (ref === undefined) return null;
  const same = ref === before;
  if (same && doc.replaced_by_id !== null) return doc.replaced_by_id;
  const [space, document] = ref.split('/') as [string, string];
  const inTx = { ...ctx, db: tx, dbRead: tx };
  let id: string | undefined;
  if (writer) {
    id = await requireDocumentAt(inTx, writer, { workspace: space, document }, 'viewer').then(
      (at) => at.doc.id,
      (err: unknown) => {
        if (err instanceof HttpError) return undefined;
        throw err;
      },
    );
    if (id === undefined && !same) throw badRequest(`nothing was saved: replaced_by names ${ref}, and you can open no document there. Save the document that takes its place first`);
  } else {
    const ws = await workspaceBySlug(tx, doc.org_id, space);
    id = ws && (await thingAt(tx, doc.org_id, ['document'], ws.id, document))?.thing.id;
  }
  if (id === undefined) return null;
  const back = id === doc.id || (await maybe(tx, `${CHAIN} select 1 as x from chain where id = $2`, [id, doc.id])) !== undefined;
  if (back) throw badRequest(`nothing was saved: ${ref} is ${id === doc.id ? 'this document' : 'itself replaced by this document'}, so neither would be the one to read`);
  return id;
}

/** The document to read in place of a replaced one: the last of the chain. No name where the reader may not open it. */
export interface Replacement {
  readonly address?: string;
  readonly title?: string;
}

/** What took each of these documents' place, for one reader. */
export async function replacementsOf(ctx: AppContext, p: Principal, documentIds: readonly string[]): Promise<Map<string, Replacement>> {
  const out = new Map<string, Replacement>();
  for (const from of documentIds) {
    const to = await maybe<{ id: string; workspace_id: string; space: string; slug: string; name: string }>(ctx.dbRead, `${CHAIN} select d.id, d.workspace_id, w.slug as space, d.slug, d.name from chain c join documents d on d.id = c.id join workspaces w on w.id = d.workspace_id order by c.n desc limit 1`, [from]);
    if (!to) continue;
    const opens = (await accessibleWorkspaces(ctx.db, p)).some((w) => w.id === to.workspace_id) && !(await documentHidden(ctx.db, p, to.id));
    out.set(from, opens ? { address: `${to.space}/${to.slug}`, title: to.name } : {});
  }
  return out;
}

/** What a list or a search says of a document out of the main list. */
export const asideWords = (d: { readonly archived: boolean; readonly agents: boolean }, by?: Replacement): string =>
  [d.archived ? `archived${by?.address ? `, replaced by ${by.address}` : by ? ', and another took its place' : ''}` : '', d.agents ? 'for agents only' : ''].filter(Boolean).join('; ');

/** The documents among these addresses (`<space>/<document>`) out of the main list, each with what to say of it. The caller found them all, so no name here is news to them. */
export async function asideAmong(ctx: AppContext, p: Principal, addresses: readonly string[]): Promise<Map<string, string>> {
  const asked = [...new Set(addresses)];
  if (!asked.length) return new Map();
  const rows = await ctx.dbRead.query<{ id: string; at: string; archived: boolean; agents: boolean; replaced: boolean }>(
    `select d.id, w.slug || '/' || d.slug as at, d.archived, d.for_agents as agents, d.replaced_by_id is not null as replaced from documents d join workspaces w on w.id = d.workspace_id
      where d.org_id = $1 and w.slug || '/' || d.slug = any($2::text[]) and not ${IN_USE}`,
    [p.orgId, asked],
  );
  const by = await replacementsOf(ctx, p, rows.filter((r) => r.replaced).map((r) => r.id));
  return new Map(rows.map((r) => [r.at, asideWords(r, by.get(r.id))]));
}
