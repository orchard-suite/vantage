/**
 * When a page was last updated, read from version history (VAN-3046). A
 * document may hold several pages, so each one points at the version that
 * last changed it: its title, its words, or its fields. A save works it out
 * once and keeps it. Housekeeping on someone's page (links that follow a
 * move) changes neither the day nor the person.
 */
import { createHash } from 'node:crypto';
import { parse } from 'yaml';
import { canonicalJson } from '../canonical.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Attachment } from '../documents/assets.ts';

/** What each page of a version says, as one hash by its view's id; none for a text that does not parse. */
export function pageDigests(yaml: string, attachments: readonly Pick<Attachment, 'path' | 'hash'>[]): Map<string, string> {
  const out = new Map<string, string>();
  let views: unknown;
  try {
    views = (parse(yaml) as { views?: unknown } | null)?.views;
  } catch {
    return out;
  }
  if (!Array.isArray(views)) return out;
  const files = new Map(attachments.map((a) => [a.path, a.hash]));
  for (const v of views as (Record<string, unknown> | null)[]) {
    if (v?.['kind'] !== 'doc' || typeof v['id'] !== 'string') continue;
    const file = typeof v['file'] === 'string' ? v['file'] : undefined;
    const says = { title: v['title'], text: v['text'], page: file === undefined ? undefined : (files.get(file) ?? null), fields: v['fields'] };
    out.set(v['id'], createHash('sha256').update(canonicalJson(says)).digest('hex').slice(0, 16));
  }
  return out;
}

export interface UpdatedVersion {
  readonly id: string;
  readonly yaml: string;
  readonly attachments: readonly Pick<Attachment, 'path' | 'hash'>[];
  readonly at: Date;
  readonly userId: string | null;
}

/** Keeps which version last changed each page, as a save leaves them. `carried` is housekeeping: a page it touches keeps its day and its person. */
export async function keepUpdated(tx: Db, documentId: string, v: UpdatedVersion, carried: boolean): Promise<void> {
  const rows = [...pageDigests(v.yaml, v.attachments)].map(([view, digest]) => ({ view, digest }));
  await tx.query('delete from page_updates where document_id = $1 and not (view_id = any($2::text[]))', [documentId, rows.map((r) => r.view)]);
  if (!rows.length) return;
  await tx.query(
    `insert into page_updates as u (document_id, view_id, digest, version_id, at, user_id)
       select $1, r.view, r.digest, $3, $4, $5 from jsonb_to_recordset($2::jsonb) as r(view text, digest text)
     on conflict (document_id, view_id) do update set digest = excluded.digest,
       version_id = case when $6 then u.version_id else excluded.version_id end, at = case when $6 then u.at else excluded.at end, user_id = case when $6 then u.user_id else excluded.user_id end
     where u.digest <> excluded.digest`,
    [documentId, JSON.stringify(rows), v.id, v.at, v.userId, carried],
  );
}

/** How many versions one read of a document's history takes. */
const STEP = 40;

/** Reads the pages saved before their days were kept, each once, after the migrations: back through its versions to the one that last changed it. */
export async function backfillUpdated(ctx: Pick<AppContext, 'db' | 'log'>): Promise<number> {
  const docs = await ctx.db.query<{ id: string }>('select k.document_id as id from page_keep k where not exists (select 1 from page_updates u where u.document_id = k.document_id) order by k.document_id');
  for (const d of docs) {
    let now: Map<string, string> | undefined;
    const open = new Map<string, string>();
    const found: { view: string; digest: string; version: string; at: Date; user: string | null }[] = [];
    let last: { id: string; at: Date; user: string | null; carried: boolean } | undefined;
    const settle = (views: readonly string[], v: NonNullable<typeof last>): void => {
      for (const view of views) {
        open.delete(view);
        found.push({ view, digest: now!.get(view)!, version: v.id, at: v.at, user: v.user });
      }
    };
    for (let skip = 0; ; skip += STEP) {
      const versions = await ctx.db.query<{ id: string; yaml: string; attachments: Attachment[]; at: Date; user: string | null; carried: boolean }>(
        `select v.id, v.yaml, v.attachments, v.created_at as at, v.credit_user_id as user, v.parent_id is not null and v.credit_user_id is distinct from v.author_user_id as carried
           from versions v where v.document_id = $1 order by v.created_at desc, v.id limit ${STEP} offset $2`,
        [d.id, skip],
      );
      for (const v of versions) {
        const says = pageDigests(v.yaml, v.attachments);
        if (!now) for (const [view, digest] of (now = says)) open.set(view, digest);
        else {
          const moved = [...open].filter(([view, digest]) => says.get(view) !== digest);
          // Housekeeping made the difference: the page as it read before is what to follow back.
          if (last!.carried) for (const [view] of moved) says.has(view) ? open.set(view, says.get(view)!) : settle([view], last!);
          else settle(moved.map(([view]) => view), last!);
        }
        last = v;
        if (!open.size) break;
      }
      if (!open.size || versions.length < STEP) break;
    }
    if (last && open.size) settle([...open.keys()], last);
    if (found.length)
      await ctx.db.query(
        'insert into page_updates (document_id, view_id, digest, version_id, at, user_id) select $1, r.view, r.digest, r.version, r.at, (select id from users where id = r.user) from jsonb_to_recordset($2::jsonb) as r(view text, digest text, version text, at timestamptz, "user" text) on conflict do nothing',
        [d.id, JSON.stringify(found)],
      );
  }
  ctx.log.info('pages.updated.backfill.end', { documents: docs.length });
  return docs.length;
}
