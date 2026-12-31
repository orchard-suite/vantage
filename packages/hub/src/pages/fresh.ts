/**
 * Whether a page is fresh (VAN-3047), worked out when something changed
 * and kept on its row, never on a read. A page is out of date for a reason
 * it can name: the code under its evidence moved, a record it cites was
 * superseded, an item its words name shipped or was dropped, or a thing it
 * embeds is gone. A change counts only when it came after the page first
 * said so and after a person last read the page whole; what an embed lost
 * counts until the page stops embedding it. A page nobody read within its
 * window is out of date too, which its row's day says by itself.
 */
import { MapAssetSource } from '@vantage/render';
import { staleTies } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { pageBytes } from '../decisions/citations.ts';
import type { Attachment } from '../documents/assets.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { targetOf } from '../embeds/target.ts';
import { pageFactsOf } from '../render/save-facts.ts';
import { readHistory, type History } from '../sources/history.ts';
import { namedThings } from './links.ts';
import { DUE, WINDOW_DAYS, type KeepRow, type PageContext, type Reason } from './kept.ts';

/** The most commits one reason names: the newest are what a reader checks first. */
const COMMITS = 5;
/** How many pages one run reads for the first time; the rest wait for the next. */
const FIRST_READS = 40;

/** The reasons code gives: each tie of a page that a later commit moved past. */
export function movedReasons(ties: KeepRow['ties'], history: Pick<History, 'commits' | 'observed'>): Reason[] {
  return staleTies(ties, history.commits).map((s) => ({
    kind: 'code',
    what: s.tie.to,
    at: s.commits.reduce((a, c) => ((c.at ?? '') > a ? c.at! : a), '') || history.observed,
    commits: s.commits.slice(-COMMITS).map((c) => ({ sha: c.sha, ...(c.title !== undefined ? { title: c.title } : {}) })),
  }));
}

/** Reads the evidence of the pages that rest on one repository against its history, after a connector read it again. */
export async function refreshCode(ctx: PageContext, orgId: string, repository: string, documentIds?: readonly string[]): Promise<void> {
  const pages = await ctx.db.query<Pick<KeepRow, 'document_id' | 'ties' | 'moved'>>('select document_id, ties, moved from page_keep where org_id = $1 and repository = $2 and ($3::text[] is null or document_id = any($3::text[]))', [orgId, repository, documentIds ?? null]);
  if (!pages.length) return;
  const history = await readHistory(ctx, orgId, repository);
  const now = history ? pages.map((p) => ({ id: p.document_id, was: p.moved, moved: movedReasons(p.ties, history) })) : pages.map((p) => ({ id: p.document_id, was: p.moved, moved: [] as Reason[] }));
  const changed = now.filter((x) => JSON.stringify(x.was) !== JSON.stringify(x.moved)).map(({ id, moved }) => ({ id, moved }));
  if (changed.length) await ctx.db.query('update page_keep k set moved = x.moved from jsonb_to_recordset($1::jsonb) as x(id text, moved jsonb) where k.document_id = x.id', [JSON.stringify(changed)]);
}

const AFTER = "greatest(l.since, coalesce(k.confirmed_at, '-infinity'))";
const AMONG = '($2::text[] is null or k.document_id = any($2::text[]))';

interface Found {
  readonly document_id: string;
  readonly what: string;
  readonly at: Date;
  readonly now: string | null;
}

/** The cited records that were superseded, and the named items that ended, since each page was last right. */
async function changedUnder(db: Db, orgId: string, ids: readonly string[] | null): Promise<(Found & { kind: 'record' | 'item' })[]> {
  const records = await db.query<Found>(
    `select distinct on (k.document_id, t.id) k.document_id, tr.prefix || '-' || lpad(t.number::text, 4, '0') as what, s.at, nr.prefix || '-' || lpad(n.number::text, 4, '0') as now
       from page_keep k join links l on l.source_id = k.document_id and l.rel in ('cites', 'names')
       join decisions t on t.id = l.target_id and t.status = 'superseded' join decision_registries tr on tr.id = t.registry_id
       left join decisions n on n.id = t.superseded_by_id left join decision_registries nr on nr.id = n.registry_id
       cross join lateral (select coalesce((select min(r.created_at) from decision_revisions r where r.decision_id = t.id and r.snapshot ->> 'status' = 'superseded'), t.updated_at) as at) s
      where k.org_id = $1 and ${AMONG} and s.at > ${AFTER} order by k.document_id, t.id`,
    [orgId, ids],
  );
  const items = await db.query<Found>(
    `select distinct on (k.document_id, i.id) k.document_id, i.key as what, case when i.discarded is null then i.state_since else (i.discarded ->> 'at')::timestamptz end as at,
            case when i.discarded is null then i.class else 'discarded' end as now
       from page_keep k join links l on l.source_id = k.document_id and l.rel = 'names'
       join item_rows i on i.id = l.target_id
      where k.org_id = $1 and ${AMONG} and (i.discarded is not null or i.class in ('done', 'parked'))
        and case when i.discarded is null then i.state_since else (i.discarded ->> 'at')::timestamptz end > ${AFTER} order by k.document_id, i.id`,
    [orgId, ids],
  );
  return [...records.map((r) => ({ ...r, kind: 'record' as const })), ...items.map((r) => ({ ...r, kind: 'item' as const }))];
}

/** The embeds whose thing is gone. One that names nothing with an id of its own (a line, a query, a thing written before it was here) is looked for by its address. */
async function lostEmbeds(db: Db, orgId: string, ids: readonly string[] | null): Promise<{ document_id: string; what: string; at: Date | null }[]> {
  const rows = await db.query<{ document_id: string; target_id: string | null; what: string; gone: Date | null; known: boolean }>(
    `select distinct k.document_id, l.target_id, l.target_ref as what, coalesce(t.deleted_at, (i.discarded ->> 'at')::timestamptz) as gone, t.id is not null as known
       from page_keep k join links l on l.source_id = k.document_id and l.rel = 'embed'
       left join things t on t.id = l.target_id left join item_rows i on i.id = l.target_id
      where k.org_id = $1 and ${AMONG} and l.target_ref not like '?%' and (t.id is null or t.deleted_at is not null or i.discarded is not null)`,
    [orgId, ids],
  );
  const out: { document_id: string; what: string; at: Date | null }[] = [];
  for (const r of rows) {
    if (r.known) out.push({ document_id: r.document_id, what: r.what, at: r.gone });
    else if (!(await targetOf(db, orgId, r.what, r.target_id))) out.push({ document_id: r.document_id, what: r.what, at: null });
  }
  return out;
}

/** Works out every page's reasons, or those of the pages named, and keeps what changed. Set by set, never a page at a time. */
export async function refreshReasons(db: Db, orgId: string, documentIds?: readonly string[], now = new Date()): Promise<void> {
  const ids = documentIds ? [...documentIds] : null;
  const pages = await db.query<Pick<KeepRow, 'document_id' | 'confirmed_at' | 'moved' | 'reasons' | 'stale_since' | 'due_at'> & { due: Date | null; archived: boolean }>(
    `select k.document_id, k.confirmed_at, k.moved, k.reasons, k.stale_since, k.due_at, case when d.archived then null else ${DUE('$3')} end as due, d.archived
       from page_keep k join documents d on d.id = k.document_id join workspaces w on w.id = d.workspace_id where k.org_id = $1 and ${AMONG}`,
    [orgId, ids, WINDOW_DAYS],
  );
  if (!pages.length) return;
  const found = new Map<string, Reason[]>(pages.map((p) => [p.document_id, [...p.moved]]));
  for (const c of await changedUnder(db, orgId, ids)) found.get(c.document_id)?.push({ kind: c.kind, what: c.what, at: c.at.toISOString(), ...(c.now ? { now: c.now } : {}) });
  const held = new Map(pages.map((p) => [p.document_id, p.reasons]));
  for (const e of await lostEmbeds(db, orgId, ids)) {
    const before = held.get(e.document_id)?.find((r) => r.kind === 'embed' && r.what === e.what);
    found.get(e.document_id)?.push({ kind: 'embed', what: e.what, at: e.at?.toISOString() ?? before?.at ?? now.toISOString() });
  }
  const changed = pages.flatMap((p) => {
    // Nobody keeps an archived page right (VAN-3046).
    const reasons = (p.archived ? [] : found.get(p.document_id)!).sort((a, b) => a.at.localeCompare(b.at) || a.what.localeCompare(b.what));
    const since = reasons[0]?.at ?? null;
    const same = JSON.stringify(reasons.map(canon)) === JSON.stringify(p.reasons.map(canon)) && (since && new Date(since).getTime()) === (p.stale_since?.getTime() ?? null) && (p.due?.getTime() ?? null) === (p.due_at?.getTime() ?? null);
    return same ? [] : [{ id: p.document_id, reasons, since, due: p.due }];
  });
  if (!changed.length) return;
  await db.query('update page_keep k set reasons = x.reasons, stale_since = x.since, due_at = x.due from jsonb_to_recordset($1::jsonb) as x(id text, reasons jsonb, since timestamptz, due timestamptz) where k.document_id = x.id', [JSON.stringify(changed)]);
}

/** A reason in one order of fields: a jsonb column keeps its keys in its own. */
const canon = (r: Reason): unknown[] => [r.kind, r.what, r.at, r.now ?? null, r.commits?.map((c) => [c.sha, c.title ?? null]) ?? null];

/** Reads the pages no save has read since they began to be kept: what they embed, name, and rest on, each as old as the version that says it. */
async function firstReads(ctx: PageContext, orgId: string): Promise<number> {
  const docs = await ctx.db.query<{ id: string; form: string | null; version_id: string; yaml: string; imports: ImportMap; attachments: Attachment[]; at: Date }>(
    `select d.id, d.form, v.id as version_id, v.yaml, v.imports, v.attachments, v.created_at as at from page_keep k join documents d on d.id = k.document_id join versions v on v.id = d.head_version_id
      where k.org_id = $1 and k.read_version_id is null order by d.updated_at desc limit ${FIRST_READS}`,
    [orgId],
  );
  for (const d of docs) {
    try {
      const loaded = loadStored(d.yaml, d.imports);
      const page = loaded.model && pageFactsOf(loaded.model, loaded.document, new MapAssetSource({ ...(await pageBytes(ctx, orgId, d.attachments)) }));
      await ctx.db.transaction(async (tx) => {
        const keys = page ? await namedThings(tx, orgId, [...new Set(page.names.map((n) => n.key))]) : new Map<string, string>();
        const rows = page?.names.flatMap((n) => (keys.has(n.key) ? [{ view: n.view, key: n.key, id: keys.get(n.key)! }] : [])) ?? [];
        const rests = d.form !== 'guide';
        // A save that came since has read it, and its rows stand.
        const [mine] = await tx.query('update page_keep set read_version_id = $2, repository = $3, ties = $4 where document_id = $1 and read_version_id is null returning 1', [d.id, d.version_id, (rests && page?.repository) || null, JSON.stringify((rests && page?.ties) || [])]);
        if (mine && rows.length)
          await tx.query("insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as, since) select distinct $1, 'document', $2, $3, 'view', r.view, 'names', r.id, r.key, r.key, $5::timestamptz from jsonb_to_recordset($4::jsonb) as r(view text, key text, id text)", [orgId, d.id, d.version_id, JSON.stringify(rows), d.at]);
      });
      if (page?.repository && d.form !== 'guide') await refreshCode(ctx, orgId, page.repository, [d.id]);
    } catch (err) {
      // A page whose text no longer reads is left to its next save, and never read again here.
      await ctx.db.query("update page_keep set read_version_id = $2 where document_id = $1 and read_version_id is null", [d.id, d.version_id]);
      ctx.log.warn('pages.first-read.failed', { documentId: d.id, error: (err as Error).message });
    }
  }
  return docs.length;
}

/** Brings every page's freshness up to now: the run of the detectors calls it before they look. */
export async function refreshPages(ctx: PageContext, orgId: string, now = new Date()): Promise<void> {
  const read = await firstReads(ctx, orgId);
  await refreshReasons(ctx.db, orgId, undefined, now);
  ctx.log.info('pages.refreshed', { orgId, read });
}
