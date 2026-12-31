/**
 * The links saved before the hub kept an icon for every site (VANW-7790),
 * read once after the release that began it: a batch of one table's rows a
 * job, each job queueing the next, so no job holds a worker for long.
 */
import type { AppContext } from '../context.ts';
import { headVersion, documentById } from '../documents/repo.ts';
import { readPage } from '../documents/pages.ts';
import { assetKey } from '../documents/assets.ts';
import { enqueue } from '../worker/jobs.ts';
import { askSites } from './linked.ts';
import { sitesIn } from './named.ts';

/** Rows of text the database reads in one batch, and things whose text is in the file store. */
const ROWS = 2_000;
const FILES = 40;

/** One batch: the ids it read, in order, and the text they hold. */
interface Batch {
  readonly ids: readonly string[];
  readonly text: string;
  readonly full: boolean;
}

type Read = (ctx: AppContext, orgId: string, after: string) => Promise<Batch>;

/** Rows whose text the database holds: only the rows with a web address come back. */
const rows = (sql: string): Read => async (ctx, orgId, after) => {
  const got = await ctx.dbRead.query<{ id: string; text: string | null }>(sql, [orgId, after, ROWS]);
  return { ids: got.map((r) => r.id), text: got.map((r) => r.text ?? '').join('\n'), full: got.length === ROWS };
};
const web = (text: string): string => `case when ${text} like '%https://%' then ${text} end as text`;

const READS: readonly Read[] = [
  rows(`select id, ${web("concat_ws(' ', context, decision, design, consequences, alternatives::text)")} from decisions where org_id = $1 and id > $2 order by id limit $3`),
  rows(`select b.id, ${web('b.text')} from item_bodies b join item_rows i on i.id = b.item_id where i.org_id = $1 and b.id > $2 order by b.id limit $3`),
  // The event log is read by its place in it alone, never by what a row holds (VAN-3122).
  rows(`select position::text as id, ${web('data::text')} from item_events where org_id = $1 and position > coalesce(nullif($2, ''), '0')::bigint order by position limit $3`),
  async (ctx, orgId, after) => {
    const days = await ctx.dbRead.query<{ id: string; hash: string }>('select v.id, v.hash from journal_versions v join journal_days d on d.head_version_id = v.id where d.org_id = $1 and v.id > $2 order by v.id limit $3', [orgId, after, FILES]);
    const texts = await Promise.all(days.map(async (d) => new TextDecoder().decode((await ctx.blob.get(assetKey(orgId, d.hash))) ?? new Uint8Array())));
    return { ids: days.map((d) => d.id), text: texts.join('\n'), full: days.length === FILES };
  },
  async (ctx, orgId, after) => {
    const docs = await ctx.dbRead.query<{ id: string }>('select id from documents where org_id = $1 and id > $2 order by id limit $3', [orgId, after, FILES]);
    const texts = await Promise.all(
      docs.map(async ({ id }) => {
        const doc = await documentById(ctx.dbRead, id);
        const head = doc && (await headVersion(ctx.dbRead, doc));
        if (!head) return '';
        const pages = await Promise.all(head.attachments.filter((a) => /\.md$/i.test(a.path)).map((a) => readPage(ctx, head, a.path)));
        return [head.yaml, ...pages].join('\n');
      }),
    );
    return { ids: docs.map((d) => d.id), text: texts.join('\n'), full: docs.length === FILES };
  },
];

/** Reads one batch of the links already saved, asks for their sites' icons, and queues the next. */
export async function readSaved(ctx: AppContext, orgId: string, at: { readonly read?: number; readonly after?: string }): Promise<void> {
  const n = at.read ?? 0;
  const read = READS[n];
  if (!read) return;
  const batch = await read(ctx, orgId, at.after ?? '');
  await askSites(ctx.db, orgId, sitesIn(batch.text, Infinity));
  const next = batch.full ? { read: n, after: batch.ids.at(-1)! } : { read: n + 1, after: '' };
  if (next.read < READS.length) await enqueue(ctx.db, { orgId, kind: 'site-icons', payload: { saved: next } });
}
