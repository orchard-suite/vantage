/**
 * The rows a deck's blocks read (VAN-3035). A data set names a source of
 * the deck's own workspace, as an `observe` block does, so whoever may read
 * the deck may read what its blocks show. An Orrery saved query or a
 * report's data set is read over the source's own sign-in each time the
 * deck is drawn, and kept; when the source does not answer, the deck shows
 * the rows kept last time, marked stale. Entities a source observed are
 * read from what its last run kept, stale when that run failed. A file
 * beside the document is read by the render itself.
 */
import type { DeckData } from '@vantage/model';
import type { DeckColumn, DeckRows } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { secretResolver } from '../secrets.ts';
import { loadStored } from './model.ts';
import { connectorIn, observedModel, type SourceRow } from '../sources/repo.ts';

/** The most rows one data set carries to a render: a slide shows at most a few dozen. */
export const DECK_ROWS_MAX = 200;
/** How long a render waits on a source before it draws the rows kept last time. */
const READ_TIMEOUT_MS = 10_000;

/** Whether the render reads Orrery now, or only what was kept: a save's check measures with the kept rows and never waits on a source. */
export type DeckDataRead = 'live' | 'kept';

/** Every deck data set of a version's text, read: `<view>/<set>` to its rows. */
export async function deckDataFor(ctx: AppContext, scope: { orgId: string; workspaceId: string }, yaml: string, read: DeckDataRead): Promise<Record<string, DeckRows>> {
  const out: Record<string, DeckRows> = {};
  const model = loadStored(yaml).model;
  for (const v of model?.views ?? []) {
    if (v.kind !== 'deck' || !v.data) continue;
    for (const [name, spec] of Object.entries(v.data)) {
      if ('file' in spec) continue;
      out[`${v.id}/${name}`] = await readSet(ctx, scope, spec, read);
    }
  }
  return out;
}

/** The sources a deck's data sets read, so a run of one redraws the deck. */
export function deckSources(views: readonly { readonly kind: string; readonly data?: Readonly<Record<string, DeckData>> | undefined }[]): string[] {
  return views.flatMap((v) => (v.kind === 'deck' ? Object.values(v.data ?? {}).flatMap((d) => ('source' in d ? [d.source] : [])) : []));
}

async function readSet(ctx: AppContext, scope: { orgId: string; workspaceId: string }, spec: Exclude<DeckData, { file: string }>, read: DeckDataRead): Promise<DeckRows> {
  const source = await connectorIn(ctx.db, scope.workspaceId, spec.source);
  if (!source) return { columns: [], rows: [], error: `this workspace has no source ${spec.source}`, from: spec.source };
  if ('type' in spec) return observedRows(ctx, source, spec);
  const what = 'query' in spec ? `query:${spec.query}` : `report:${spec.report}/${spec.set}`;
  const from = 'query' in spec ? `${source.name}, query ${spec.query}` : `${source.name}, report ${spec.report} (${spec.set})`;
  if (source.connector !== 'orrery') return { columns: [], rows: [], error: `${spec.source} is a ${source.connector} source; a query or a report is read from an Orrery source`, from };
  const kept = await maybe<{ rows: DeckRows; read_at: Date }>(ctx.db, 'select rows, read_at from deck_rows where source_id = $1 and what = $2', [source.id, what]);
  const last = kept ? { ...kept.rows, read: new Date(kept.read_at).toISOString(), from } : undefined;
  if (read === 'kept') return last ?? { columns: [], rows: [], error: 'not read yet; the hub reads it when it draws the deck', from };
  try {
    const rows = await orreryRows(ctx, scope.orgId, source, spec);
    const at = new Date();
    await ctx.db.query(
      `insert into deck_rows (source_id, what, rows, read_at) values ($1, $2, $3, $4)
         on conflict (source_id, what) do update set rows = excluded.rows, read_at = excluded.read_at`,
      [source.id, what, JSON.stringify(rows), at],
    );
    return { ...rows, read: at.toISOString(), from };
  } catch (e) {
    const why = (e as Error).message.slice(0, 200);
    ctx.log.warn('deck.data.unread', { source: source.slug, what, error: why });
    return last ? { ...last, stale: why } : { columns: [], rows: [], error: why, from };
  }
}

/** One row an entity of the type the source observed: its name, then its facts. */
async function observedRows(ctx: AppContext, source: SourceRow, spec: { type: string; columns?: string[] | undefined }): Promise<DeckRows> {
  const { model } = await observedModel(ctx.db, source.id);
  const entities = Object.values(model.entities).filter((e) => e.type === spec.type && e.missingSince === undefined).sort((a, b) => a.name.localeCompare(b.name));
  const facts = spec.columns ?? [...new Set(entities.flatMap((e) => Object.keys(e.facts)))].sort();
  const run = source.last_run;
  return {
    columns: [{ id: 'name', title: 'Name' }, ...facts.map((id) => ({ id }))],
    rows: entities.slice(0, DECK_ROWS_MAX).map((e) => [e.name, ...facts.map((f) => e.facts[f] ?? null)]),
    ...(run ? { read: run.at } : {}),
    ...(run?.status === 'failed' ? { stale: run.error ?? 'its last run failed' } : {}),
    from: `${source.name}, ${spec.type}`,
  };
}

interface QueryAnswer {
  readonly columns: readonly { readonly id: string; readonly title: string }[];
  readonly rows: readonly { readonly values: readonly unknown[] }[];
  readonly groups?: readonly { readonly column: string; readonly value: string | null; readonly count: number; readonly totals: Readonly<Record<string, number | string | null>> }[];
}

interface EditionRead {
  readonly data: Readonly<Record<string, { readonly columns: readonly DeckColumn[]; readonly rows: readonly (readonly unknown[])[]; readonly error?: string }>>;
}

/** A GET of an Orrery source's hub, signed in as the source is; a non-2xx answer throws with its status. */
export async function orreryReader(ctx: AppContext, orgId: string, source: SourceRow): Promise<<T>(path: string) => Promise<T>> {
  const config = source.config as { url?: string; token?: string };
  if (!config.url || !config.token) throw new Error(`${source.slug} names no url or token`);
  const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, orgId, ctx.log)(config.token);
  return async <T>(path: string): Promise<T> => {
    const res = await ctx.fetch(`${config.url!.replace(/\/$/, '')}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`${res.status} from ${source.slug} ${path}: ${(await res.text()).slice(0, 120)}`);
    return (await res.json()) as T;
  };
}

/** A saved query as its view shapes it (a grouped one gives a row a group), or a report's data set as its newest edition kept it. */
async function orreryRows(ctx: AppContext, orgId: string, source: SourceRow, spec: { query: string } | { report: string; set: string }): Promise<Omit<DeckRows, 'read' | 'from'>> {
  const get = await orreryReader(ctx, orgId, source);
  if ('query' in spec) {
    const a = await get<QueryAnswer>(`/v1/queries/${encodeURIComponent(spec.query)}/run?shaped=true&limit=${DECK_ROWS_MAX}`);
    if (a.groups?.length) {
      const totals = [...new Set(a.groups.flatMap((g) => Object.keys(g.totals)))];
      const by = a.columns.find((c) => c.id === a.groups![0]!.column);
      return {
        columns: [{ id: a.groups[0]!.column, title: by?.title ?? a.groups[0]!.column }, { id: 'rows', title: 'Rows' }, ...totals.map((id) => ({ id }))],
        rows: a.groups.slice(0, DECK_ROWS_MAX).map((g) => [g.value, g.count, ...totals.map((t) => g.totals[t] ?? null)]),
      };
    }
    return { columns: a.columns.map((c) => ({ id: c.id, title: c.title })), rows: a.rows.slice(0, DECK_ROWS_MAX).map((r) => r.values) };
  }
  const report = await get<{ editions: readonly { number: number }[] }>(`/v1/reports/${encodeURIComponent(spec.report)}`);
  const newest = report.editions[0];
  if (!newest) throw new Error(`report ${spec.report} has no edition yet`);
  const edition = await get<EditionRead>(`/v1/reports/${encodeURIComponent(spec.report)}/editions/${newest.number}`);
  const set = edition.data[spec.set];
  if (!set) throw new Error(`edition ${newest.number} of report ${spec.report} kept no data set ${spec.set}; it kept ${Object.keys(edition.data).join(', ') || 'none'}`);
  if (set.error) throw new Error(`edition ${newest.number} could not read ${spec.set}: ${set.error}`);
  return { columns: set.columns, rows: set.rows.slice(0, DECK_ROWS_MAX) };
}
