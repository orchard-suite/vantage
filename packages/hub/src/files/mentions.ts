/**
 * Which work names which file (VAN-5028 point 12): an item, a record, or a
 * document whose text holds a file's address, its page here, or a link
 * into the store. The worker reads the text, old work and new, so saving
 * waits on nothing. What a name opens is looked up as each person whose
 * work holds it, so nobody learns the name of a file they may not open.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { ownWorkspaces } from '../authz.ts';
import { qualifiedRef } from '@vantage/model';
import { readEachAttachments, type Attachment } from '../documents/assets.ts';
import { recordUrl } from '../decisions/read.ts';
import { itemHref } from '../web/item-href.ts';
import { isFileId, linkId } from './address.ts';
import { keepFiles } from './facts.ts';
import type { NamedFile, NamedIn } from './file-model.ts';
import { fileFacts } from './files.ts';
import { KEPT, keptFile, type KeptRow } from './kept.ts';
import { servedBy } from './preview.ts';
import type { Store } from './session.ts';

export type SourceKind = 'item' | 'record' | 'document';

/** An id as a store gives one, apart from a path in a repository that happens to begin with files/. */
const STORE_ID = /^(?:[A-Za-z0-9!._-]+~)?(?:01[A-Z0-9]{8,}|[A-Z0-9]{2,}![A-Za-z0-9]+)$/;
/** The most files one thing's text is read for. */
const PER_SOURCE = 40;

/** The files a text names, each by the id its address takes: `files/<id>`, a file's page on this hub, and a link into the store. */
export function filesNamed(text: string, hub: string, stores: readonly string[]): string[] {
  const out = new Set<string>();
  const add = (id: string): void => {
    if (out.size < PER_SOURCE && isFileId(id)) out.add(id);
  };
  for (const m of text.matchAll(/https?:\/\/[^\s<>"'`|)\]}]+/g)) {
    const link = m[0].replace(/[.,;:!?*_]+$/, '');
    if (link.startsWith(`${hub}/files/`)) {
      const id = decoded(link.slice(`${hub}/files/`.length).split(/[?#/]/)[0]!);
      if (id) add(id);
    } else if (servedBy(stores, link)) add(linkId(link));
  }
  for (const m of text.matchAll(/(?<![\w/.%-])files\/([A-Za-z0-9!._~-]+)/g)) {
    const id = m[1]!.replace(/[.-]+$/, '');
    if (STORE_ID.test(id)) add(id);
  }
  return [...out];
}

function decoded(s: string): string | undefined {
  try {
    return decodeURIComponent(s);
  } catch {
    return undefined;
  }
}

/** Keeps the files one thing's text names now, in place of what it named before. */
export async function keepNamed(db: Db, orgId: string, kind: SourceKind, of: readonly { readonly id: string; readonly names: readonly string[] }[]): Promise<void> {
  if (!of.length) return;
  await db.query('delete from file_mentions where source_kind = $1 and source_id = any($2::text[])', [kind, of.map((o) => o.id)]);
  const rows = of.flatMap((o) => o.names.map((written) => ({ id: o.id, written })));
  if (rows.length) await db.query('insert into file_mentions (org_id, source_kind, source_id, written) select $1, $2, r.id, r.written from jsonb_to_recordset($3::jsonb) as r(id text, written text) on conflict do nothing', [orgId, kind, JSON.stringify(rows)]);
}

/** The words of each kind of work, by when it changed. */
const TEXTS: Readonly<Record<SourceKind, string>> = {
  item: "select i.id, i.updated_at as at, i.title || E'\\n' || coalesce(b.text, '') as text from item_rows i left join item_bodies b on b.id = i.body_id where i.org_id = $1 and (i.updated_at, i.id) > ($2, $3) and i.updated_at < now() - interval '10 seconds' order by i.updated_at, i.id limit $4",
  record:
    "select d.id, d.updated_at as at, concat_ws(E'\\n', d.title, d.context, d.decision, d.design, d.consequences, d.alternatives::text) as text from decisions d where d.org_id = $1 and (d.updated_at, d.id) > ($2, $3) and d.updated_at < now() - interval '10 seconds' order by d.updated_at, d.id limit $4",
  // A document's words are its YAML and its pages, which its files hold.
  document: "select d.id, d.updated_at as at, v.yaml as text, v.attachments from documents d join versions v on v.id = d.head_version_id where d.org_id = $1 and (d.updated_at, d.id) > ($2, $3) and d.updated_at < now() - interval '10 seconds' order by d.updated_at, d.id limit $4",
};
const BATCH: Readonly<Record<SourceKind, number>> = { item: 200, record: 200, document: 50 };
/** The most batches of one kind a pass reads, so the first reading of all old work gives way to people's own lists. */
const BATCHES = 10;

/** A moment to the microsecond, as the database keeps it, so no work between two readings is passed over. */
const EXACT = `to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

interface Text {
  readonly id: string;
  readonly exact: string;
  readonly text: string;
  readonly attachments?: readonly Attachment[];
}

/** Reads the work that changed since the last reading, a few batches of each kind; answers whether more waits. */
export async function readNamed(ctx: AppContext, orgId: string): Promise<boolean> {
  let more = false;
  for (const kind of ['item', 'record', 'document'] as const) {
    await ctx.db.query('insert into file_mention_marks (org_id, source_kind) values ($1, $2) on conflict do nothing', [orgId, kind]);
    for (let n = 0; ; n++) {
      if (n === BATCHES) {
        more = true;
        break;
      }
      const [mark] = await ctx.db.query<{ at: string; id: string }>(`select ${EXACT} as at, id from file_mention_marks where org_id = $1 and source_kind = $2`, [orgId, kind]);
      const rows = await ctx.db.query<Text>(`select t.*, ${EXACT} as exact from (${TEXTS[kind]}) t order by t.at, t.id`, [orgId, mark!.at, mark!.id, BATCH[kind]]);
      const last = rows.at(-1);
      if (!last) break;
      const pages = kind === 'document' ? await readEachAttachments(ctx, orgId, rows.map((r) => (r.attachments ?? []).filter((a) => /\.md$/i.test(a.path)))) : [];
      const named = rows.map((r, i) => ({ id: r.id, names: filesNamed([r.text, ...Object.values(pages[i] ?? {}).map((b) => new TextDecoder().decode(b))].join('\n'), ctx.config.PUBLIC_URL, ctx.config.SPROUT_FILES_PREVIEWS) }));
      const kept = await ctx.db.transaction(async (tx) => {
        // Another worker that read the same work first has kept it already.
        const moved = await tx.query(`update file_mention_marks set at = $3, id = $4 where org_id = $1 and source_kind = $2 and ${EXACT} = $5 and id = $6 returning id`, [orgId, kind, last.exact, last.id, mark!.at, mark!.id]);
        if (moved.length) await keepNamed(tx, orgId, kind, named);
        return moved.length > 0;
      });
      if (!kept || rows.length < BATCH[kind]) break;
    }
  }
  return more;
}

/** What a person's own work names: items they own or asked for, and the records and documents they wrote. */
const MINE = `select m.written, m.source_kind, m.source_id, t.updated_at, t.key, t.title, t.workspace_id, t.prefix, t.number, t.slug from file_mentions m join lateral (
    select i.updated_at, i.key, i.title, i.workspace_id, null::text as prefix, null::int as number, null::text as slug from item_rows i
      where m.source_kind = 'item' and i.id = m.source_id and i.discarded is null and ((i.owner_kind = 'user' and i.owner_id = $2) or i.asker_id = $2 or i.askers ? $2)
    union all
    select d.updated_at, null, d.title, r.workspace_id, r.prefix, d.number, null from decisions d join decision_registries r on r.id = d.registry_id where m.source_kind = 'record' and d.id = m.source_id and d.created_by = $2
    union all
    select d.updated_at, null, d.name, d.workspace_id, null, null, d.slug from documents d where m.source_kind = 'document' and d.id = m.source_id and d.created_by = $2) t on true
  where m.org_id = $1`;

/** How many names one pass looks up for a person. */
const LOOKUPS = 20;

/** Looks up, as the person, what the names in their work open, newest first; one that opened nothing is asked again after a day. */
export async function openNamed(ctx: AppContext, p: Principal, store: Store): Promise<void> {
  const rows = await ctx.db.query<{ written: string; known: boolean }>(
    `select w.written, exists (select 1 from person_files f where f.user_id = $2 and f.file_id = w.written) as known
       from (select written, max(updated_at) as at from (${MINE}) x group by written) w
       left join file_links l on l.user_id = $2 and l.written = w.written
      where l.written is null or (l.file_id is null and l.read_at < now() - interval '1 day')
      order by w.at desc limit $3`,
    [p.orgId, p.userId, LOOKUPS],
  );
  const keep = (written: string, file: string | null) => ctx.db.query('insert into file_links (org_id, user_id, written, file_id) values ($1, $2, $3, $4) on conflict (user_id, written) do update set file_id = excluded.file_id, read_at = now()', [p.orgId, p.userId, written, file]);
  await Promise.all(
    rows.map(async (r) => {
      if (r.known) return keep(r.written, r.written);
      try {
        const file = await fileFacts(ctx, p, store, r.written);
        await keepFiles(ctx.db, p, [file]);
        await keep(r.written, file.id);
      } catch (err) {
        // Not theirs to open, a folder, or nothing there: kept as opening nothing. A store that did not answer is asked again.
        if (!(err instanceof HttpError) || err.status === 502 || err.status === 503) return;
        await keep(r.written, null);
      }
    }),
  );
}

interface SourceRow {
  readonly source_kind: SourceKind;
  readonly key: string | null;
  readonly title: string;
  readonly workspace_id: string;
  readonly prefix: string | null;
  readonly number: number | null;
  readonly slug: string | null;
}

function namedIn(r: SourceRow, space: string): NamedIn {
  if (r.source_kind === 'item') return { key: r.key!, title: r.title, href: itemHref(space, r.key!) };
  if (r.source_kind === 'record') {
    const ref = qualifiedRef(r.prefix!, r.number!);
    return { key: ref, title: r.title, href: recordUrl(space, ref) };
  }
  return { title: r.title, href: `/w/${encodeURIComponent(space)}/${encodeURIComponent(r.slug!)}` };
}

/** The files a person's own work names, newest work first, each with the thing that names it. */
export async function namedInWork(ctx: AppContext, p: Principal, limit: number): Promise<NamedFile[]> {
  const spaces = new Map((await ownWorkspaces(ctx.dbRead, p)).map((w) => [w.id, w.slug]));
  const rows = await ctx.dbRead.query<SourceRow & KeptRow>(
    `select * from (
       select distinct on (f.file_id) w.source_kind, w.key, w.title, w.workspace_id, w.prefix, w.number, w.slug, w.updated_at, ${KEPT}
         from (${MINE}) w join file_links l on l.user_id = $2 and l.written = w.written join person_files f on f.user_id = $2 and f.file_id = l.file_id
        where w.workspace_id = any($3::text[])
        order by f.file_id, w.updated_at desc) t
      order by updated_at desc limit $4`,
    [p.orgId, p.userId, [...spaces.keys()], limit],
  );
  return rows.map((r) => ({ file: keptFile(r), in: namedIn(r, spaces.get(r.workspace_id)!) }));
}

/** The work that names a file, of what its reader may open, newest first. */
export async function workNaming(ctx: AppContext, p: Principal, id: string, open: string | undefined, limit: number): Promise<NamedIn[]> {
  const spaces = new Map((await ownWorkspaces(ctx.dbRead, p)).map((w) => [w.id, w.slug]));
  const rows = await ctx.dbRead.query<SourceRow>(
    `select distinct on (t.updated_at, m.source_id) m.source_kind, t.* from file_mentions m join lateral (
         select i.updated_at, i.key, i.title, i.workspace_id, null::text as prefix, null::int as number, null::text as slug from item_rows i where m.source_kind = 'item' and i.id = m.source_id and i.discarded is null
         union all
         select d.updated_at, null, d.title, r.workspace_id, r.prefix, d.number, null from decisions d join decision_registries r on r.id = d.registry_id where m.source_kind = 'record' and d.id = m.source_id
         union all
         select d.updated_at, null, d.name, d.workspace_id, null, null, d.slug from documents d where m.source_kind = 'document' and d.id = m.source_id) t on true
      where m.org_id = $1 and t.workspace_id = any($3::text[]) and m.written in (select written from file_links where user_id = $2 and file_id = $4 union select unnest($5::text[]))
      order by t.updated_at desc, m.source_id limit $6`,
    [p.orgId, p.userId, [...spaces.keys()], id, [id, ...(open ? [linkId(open)] : [])], limit],
  );
  return rows.map((r) => namedIn(r, spaces.get(r.workspace_id)!));
}
