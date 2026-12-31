/**
 * Reads the text already saved for names the link index did not know when
 * it was written (VANW-267): once after the release that began it, and
 * then for each new glossary term and each person who joins. A save names
 * what the hub knows as it saves, so only a new name needs this. A batch a
 * job, each job queueing the next, and a text that holds none of the new
 * names is not read again.
 */
import { wordFinder } from '@vantage/model';
import { MapAssetSource } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { randomId } from '../crypto.ts';
import { indexItem, indexRecord, pageBytes } from '../decisions/citations.ts';
import { assetKey } from '../documents/assets.ts';
import { loadStored } from '../documents/model.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { namesOf, partsOf } from '../render/save-facts.ts';
import { enqueue } from '../worker/jobs.ts';
import { indexNames } from './index-names.ts';
import { passageNames } from './names-in.ts';
import { syncParts } from './things.ts';

/** Rows of text the database reads in one batch, and things whose text is in the file store. */
const ROWS = 500;
const FILES = 25;

/** Whether a text is worth reading again: it holds a name of the pass, or the pass reads everything. */
type Wanted = (text: string) => boolean;

/** Reads one batch after an id, in order, and answers the last id it read, or nothing at the end. */
type Read = (ctx: AppContext, orgId: string, after: string, wanted: Wanted) => Promise<string | undefined>;

const rest = (rows: readonly { readonly id: string }[], most: number): string | undefined => (rows.length === most ? rows.at(-1)!.id : undefined);

/** One text failing is that text's own: the pass goes on, and says which. */
async function each<T extends { readonly id: string }>(ctx: AppContext, rows: readonly T[], read: (row: T) => Promise<void>): Promise<void> {
  for (const r of rows) await read(r).catch((err: unknown) => ctx.log.warn('names.pass.failed', { id: r.id, error: (err as Error).message }));
}

async function documents(ctx: AppContext, orgId: string, after: string, wanted: Wanted): Promise<string | undefined> {
  const rows = await ctx.db.query<{ id: string }>('select id from documents where org_id = $1 and id > $2 and head_version_id is not null order by id limit $3', [orgId, after, FILES]);
  await each(ctx, rows, async ({ id }) => {
    const doc = await documentById(ctx.db, id);
    const head = doc && (await headVersion(ctx.db, doc));
    if (!doc || !head) return;
    const pages = await pageBytes(ctx, orgId, head.attachments);
    if (!wanted([head.yaml, ...Object.values(pages).map((b) => new TextDecoder().decode(b))].join('\n'))) return;
    const model = loadStored(head.yaml, head.imports).model;
    if (!model) return;
    const assets = new MapAssetSource({ ...pages });
    await ctx.db.transaction(async (tx) => {
      // A save since then named what it holds itself.
      const now = await tx.query('select 1 as x from documents where id = $1 and head_version_id = $2 for update', [id, head.id]);
      if (!now.length) return;
      await syncParts(tx, doc, head.id, partsOf(model, assets));
      await indexNames(tx, orgId, { kind: 'document', id, version: head.id, since: head.created_at }, namesOf(model, assets));
    });
  });
  return rest(rows, FILES);
}

async function records(ctx: AppContext, orgId: string, after: string, wanted: Wanted): Promise<string | undefined> {
  const rows = await ctx.db.query<{ id: string; text: string }>("select id, concat_ws(' ', title, context, decision, design, consequences, alternatives::text) as text from decisions where org_id = $1 and id > $2 order by id limit $3", [orgId, after, ROWS]);
  await each(ctx, rows.filter((r) => wanted(r.text)), (r) => ctx.db.transaction((tx) => indexRecord(tx, orgId, r.id)));
  return rest(rows, ROWS);
}

async function items(ctx: AppContext, orgId: string, after: string, wanted: Wanted): Promise<string | undefined> {
  const rows = await ctx.db.query<{ id: string; body_id: string; text: string }>('select i.id, i.body_id, b.text from items i join item_bodies b on b.id = i.body_id where i.org_id = $1 and i.id > $2 order by i.id limit $3', [orgId, after, ROWS]);
  await each(ctx, rows.filter((r) => wanted(r.text)), (r) =>
    ctx.db.transaction(async (tx) => {
      const now = await tx.query('select 1 as x from item_rows where id = $1 and body_id = $2 for share', [r.id, r.body_id]);
      if (now.length) await indexItem(tx, orgId, r.id, r.body_id, r.text);
    }),
  );
  return rest(rows, ROWS);
}

async function days(ctx: AppContext, orgId: string, after: string, wanted: Wanted): Promise<string | undefined> {
  const rows = await ctx.db.query<{ id: string; workspace_id: string; day: string; head: string; hash: string }>(
    `select d.workspace_id || '/' || d.day as id, d.workspace_id, d.day, v.id as head, v.hash from journal_days d join journal_versions v on v.id = d.head_version_id join workspaces w on w.id = d.workspace_id
      where d.org_id = $1 and w.level is distinct from 'restricted' and d.workspace_id || '/' || d.day > $2 order by 1 limit $3`,
    [orgId, after, FILES],
  );
  await each(ctx, rows, async (r) => {
    const text = new TextDecoder().decode((await ctx.blob.get(assetKey(orgId, r.hash))) ?? new Uint8Array());
    if (!wanted(text)) return;
    await ctx.db.transaction(async (tx) => {
      const now = await tx.query('select 1 as x from journal_days where workspace_id = $1 and day = $2 and head_version_id = $3 for update', [r.workspace_id, r.day, r.head]);
      if (now.length) await indexNames(tx, orgId, { kind: 'day', id: r.id, version: r.head }, passageNames(text));
    });
  });
  return rest(rows, FILES);
}

const READS: readonly Read[] = [documents, records, items, days];

/** Where a pass stands: its own id, the store it reads, and the last id read there. `all` reads every text, whatever it holds. */
interface At {
  readonly pass?: string;
  readonly all?: boolean;
  readonly read?: number;
  readonly after?: string;
}

/** Takes the names no pass has read for as this one's; answers how many. */
async function take(ctx: AppContext, orgId: string, pass: string): Promise<number> {
  return (await ctx.db.query('insert into link_words (org_id, word, pass) select org_id, word, $2 from link_names where org_id = $1 on conflict do nothing returning word', [orgId, pass])).length;
}

/** Begins a pass, or reads its next batch, and queues the one after. */
export async function namesPass(ctx: AppContext, orgId: string, at: At): Promise<void> {
  const pass = at.pass ?? randomId();
  const all = at.all === true;
  if (!at.pass) {
    const names = await take(ctx, orgId, pass);
    ctx.log.info('names.pass.begin', { orgId, names, all });
    if (!names && !all) return;
  }
  const find = wordFinder(all ? [] : (await ctx.db.query<{ word: string }>('select word from link_words where org_id = $1 and pass = $2', [orgId, pass])).map((r) => r.word));
  const n = at.read ?? 0;
  const after = await READS[n]!(ctx, orgId, at.after ?? '', (text) => all || find(text).length > 0);
  const next: At = { pass, ...(all ? { all } : {}), ...(after === undefined ? { read: n + 1 } : { read: n, after }) };
  if (next.read! < READS.length) await enqueue(ctx.db, { orgId, kind: 'link-names', payload: { ...next } });
  else ctx.log.info('names.pass.end', { orgId });
}
