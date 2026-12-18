/**
 * A mirror fills a label its items do not carry yet (VAN-3076). A label the
 * hub declares on a kind that already holds items, such as one of the
 * standard labels a mirror made before it never filled, is one no ticket
 * read before carried, and the mirror's incremental read reaches only the
 * tickets that change. So the label's fields are owed a fill (`fill` on the
 * mirror): the hub hands them to the mirror's connector, whose runs read
 * those fields alone across every ticket, a share each run, and the hub
 * writes only those labels, onto the items it holds. An item whose labels
 * already say what the ticket says gets no event; one that differs gets one
 * `mirrored` event that sets its labels and nothing else, so no title,
 * state, owner, body, note, or file moves, and the run counts no ticket as
 * new or changed. A ticket no item holds yet is left for the mirror's own
 * read. A run that says it reached the last ticket lets those fields go.
 */
import type { Batch } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { commit } from '../tracking/write.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { kindById, type KindRow } from '../tracking/kinds.ts';
import { inKindTerms } from '../tracking/import-kinds.ts';
import { fieldLabels, keepLabels, type Unmapped } from '../tracking/import-map.ts';
import type { LabelValue } from '../tracking/state.ts';
import type { SourceRow } from './repo.ts';
import { keptUnmapped, liveMirrorBySource, mirrorMapping, writerOf } from './mirror.ts';

/** What one fill push did: items whose labels it set, items that already carried them, and tickets no item holds yet. */
export interface FillResult {
  readonly filled: number;
  readonly unchanged: number;
  readonly unheld: number;
  /** The fields it let go, once the run reached the last ticket. */
  readonly done: readonly string[];
  readonly warnings: readonly string[];
}

/** Owes these fields a fill on the workspace's live mirror, when it already holds items and no full read is owed, which would carry them anyway. */
export async function oweFill(ctx: AppContext, workspaceId: string, fields: readonly string[]): Promise<void> {
  const rows = await ctx.db.query<{ fill: string[] }>(
    `update workspace_mirrors set fill = (select array_agg(distinct f order by f) from unnest(fill || $2::text[]) f)
      where workspace_id = $1 and live and not read_all and exists (select 1 from item_rows where workspace_id = $1 and ref is not null)
      returning fill`,
    [workspaceId, [...fields]],
  );
  if (rows[0]) ctx.log.info('mirror.fill.owed', { workspaceId, fields, fill: rows[0].fill });
}

/** The fields the source's live mirror owes a fill, for its connector to read; none when it writes no live mirror. */
export async function owedFill(db: Db, sourceId: string): Promise<string[]> {
  return (await liveMirrorBySource(db, sourceId))?.fill ?? [];
}

/** Writes a fill push's labels onto the items the mirror holds, and lets its fields go once the run reached the last ticket. */
export async function fillMirror(ctx: AppContext, source: SourceRow, filled: NonNullable<Batch['filled']>): Promise<FillResult> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  const home = m?.kind_id ? await kindById(ctx.db, m.kind_id) : undefined;
  if (!m || m.tracker !== 'jira' || !home) return { filled: 0, unchanged: 0, unheld: filled.tickets.length, done: [], warnings: [`${source.slug} sent a fill of ${filled.fields.join(', ')}, but it writes no live Jira mirror; nothing was written`] };
  const p = writerOf(source, m);
  const { mapping } = await inKindTerms(ctx.db, m.org_id, mirrorMapping(m), home.address.split('/')[0]);
  const asked = new Set(filled.fields);
  const u: Unmapped = {};
  const warnings: string[] = [];
  const out = { filled: 0, unchanged: 0, unheld: 0 };
  const rows = await ctx.db.query<{ id: string; ref: string; kind_id: string }>('select id, ref, kind_id from item_rows where workspace_id = $1 and ref = any($2::text[])', [m.workspace_id, filled.tickets.map((t) => t.key)]);
  const byRef = new Map(rows.map((r) => [r.ref, r]));
  const kinds = new Map<string, KindRow | undefined>();
  for (const t of filled.tickets) {
    const row = byRef.get(t.key);
    if (!row) {
      out.unheld++;
      continue;
    }
    if (!kinds.has(row.kind_id)) kinds.set(row.kind_id, await kindById(ctx.db, row.kind_id));
    const kind = kinds.get(row.kind_id);
    if (!kind) continue;
    const def = kind.definition;
    const wanted = keepLabels(def, fieldLabels(mapping, Object.fromEntries(Object.entries(t.fields).filter(([f]) => asked.has(f))), u), t.key, u);
    if (!Object.keys(wanted).length) {
      out.unchanged++;
      continue;
    }
    const members = await membersOf(ctx.db, m.org_id, def);
    try {
      let moved = false;
      await commit({ ctx, p, key: undefined, quiet: true }, row.id, async (_tx, before) => {
        if (!before) throw new Error('the item is gone');
        const changed = Object.entries(wanted).filter(([name, v]) => before.labels[name] !== v);
        moved = changed.length > 0;
        const labels: Record<string, LabelValue> = { ...before.labels, ...Object.fromEntries(changed) };
        return { events: moved ? [{ id: row.id, data: { type: 'mirrored' as const, at: new Date().toISOString(), labels } }] : [], line: `filled ${changed.map(([n]) => n).join(', ')} on ${before.key} from ${t.key}`, key: before.key, named: (s) => namedBy(def, s, members) };
      });
      if (moved) out.filled++;
      else out.unchanged++;
    } catch (err) {
      warnings.push(`${t.key}: ${(err as Error).message}`);
    }
  }
  const done = filled.done ? filled.fields : [];
  if (done.length) await ctx.db.query("update workspace_mirrors set fill = coalesce((select array_agg(f order by f) from unnest(fill) f where f <> all($2::text[])), '{}') where workspace_id = $1", [m.workspace_id, [...done]]);
  if (Object.keys(u).length) await ctx.db.query('update workspace_mirrors set unmapped = $2 where workspace_id = $1', [m.workspace_id, JSON.stringify(keptUnmapped(m.unmapped, u))]);
  ctx.log.info('mirror.filled', { workspaceId: m.workspace_id, sourceId: source.id, fields: filled.fields, tickets: filled.tickets.length, ...out, done: done.length > 0, failed: warnings.length });
  return { ...out, done, warnings };
}
