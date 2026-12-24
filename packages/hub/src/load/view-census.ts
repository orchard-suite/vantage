/**
 * What the hub holds, from the newest census (census.ts) beside the one a
 * week before it (VAN-3107): the database and its tables, data by workspace
 * and by source (native work and each mirror), the file store, and what
 * cleanup would free. Workspace names, mirrors, and purge dates are read
 * live, so they are as they are now.
 */
import type { AppContext } from '../context.ts';
import { DISK_PARTS, type DiskPart } from '../web/admin-data.ts';
import type { Spread } from './census.ts';

export interface TableLine {
  readonly name: string;
  readonly rows: number;
  readonly bytes: number;
  readonly dead: number;
  /** Its bytes a week before, when there was a census then. */
  readonly weekAgo: number | null;
}

export interface SpaceLine {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** Native, or the mirror connector that writes it. */
  readonly source: string;
  readonly mirror: 'live' | 'cut over' | null;
  readonly disabledAt: string | null;
  readonly purgeAfter: string | null;
  readonly items: number;
  readonly events: number;
  readonly eventBytes: number;
  readonly documents: number;
  readonly versions: number;
  readonly files: number;
  readonly fileBytes: number;
  readonly disk: number;
  readonly parts: Readonly<Partial<Record<DiskPart, number>>>;
  /** Items and events a week before, when there was a census then. */
  readonly weekAgo: { readonly items: number; readonly events: number } | null;
}

export interface SourceLine {
  readonly source: string;
  readonly workspaces: number;
  readonly items: number;
  readonly events: number;
  readonly files: number;
  readonly disk: number;
}

export interface CleanupLine {
  readonly what: string;
  readonly count: number;
  /** What it would free, where the hub can say. */
  readonly bytes: number | null;
  readonly seen: string;
  readonly fix: string;
}

export interface CensusView {
  readonly day: string;
  readonly weekAgoDay: string | null;
  readonly database: number;
  readonly databaseWeekAgo: number | null;
  readonly tables: readonly TableLine[];
  readonly spaces: readonly SpaceLine[];
  readonly sources: readonly SourceLine[];
  readonly eventTypes: readonly { readonly type: string; readonly count: number; readonly bytes: number; readonly mirrored: number; readonly mirroredBytes: number }[];
  readonly eventsPerDay: readonly { readonly day: string; readonly count: number }[];
  readonly itemsPerDay: readonly { readonly day: string; readonly count: number }[];
  readonly jobs: readonly { readonly state: string; readonly count: number; readonly bytes: number; readonly oldestDays: number }[];
  /** What the file store's disk says it uses and holds, when it is a disk. */
  readonly store: { readonly used: number; readonly size: number } | null;
  /** What the hub names on the file store, over every workspace. */
  readonly named: number;
  readonly cleanup: readonly CleanupLine[];
  /** How uneven the hub is, by measure (census.ts SPREADS); a census from before spreads has none. */
  readonly spreads: Readonly<Record<string, Spread>>;
}

interface Row {
  kind: string;
  name: string;
  count: number;
  bytes: number;
  extra: number;
}

const NATIVE = 'Native';

export async function censusView(ctx: AppContext, orgId: string): Promise<CensusView | null> {
  const db = ctx.dbRead;
  const days = await db.query<{ day: string }>("select distinct to_char(day, 'YYYY-MM-DD') as day from load_census order by 1 desc limit 30");
  const day = days[0]?.day;
  if (!day) return null;
  const weekAgoDay = days.find((d) => Date.parse(d.day) <= Date.parse(day) - 7 * 86_400_000)?.day ?? null;
  const read = async (d: string): Promise<Row[]> =>
    (await db.query<Row>('select kind, name, count::float8 as count, bytes::float8 as bytes, extra::float8 as extra from load_census where day = $1', [d])).map((r) => ({ ...r, count: Number(r.count), bytes: Number(r.bytes), extra: Number(r.extra) }));
  const [now, before, spaces] = await Promise.all([
    read(day),
    weekAgoDay ? read(weekAgoDay) : Promise.resolve([] as Row[]),
    db.query<{ id: string; slug: string; name: string; disabled_at: Date | null; purge_after: Date | null; live: boolean | null; source: string | null }>(
      'select w.id, w.slug, w.name, w.disabled_at, w.purge_after, m.live, s.name as source from workspaces w left join workspace_mirrors m on m.workspace_id = w.id left join sources s on s.id = m.source_id where w.org_id = $1',
      [orgId],
    ),
  ]);
  const by = (rows: Row[], kind: string) => new Map(rows.filter((r) => r.kind === kind).map((r) => [r.name, r]));
  const at = (kind: string) => by(now, kind);
  const was = (kind: string) => by(before, kind);
  const [items, events, documents, versions, files] = ['items', 'events', 'documents', 'versions', 'files'].map(at);
  const [itemsWas, eventsWas] = ['items', 'events'].map(was);
  const disk = new Map<string, Partial<Record<DiskPart, number>>>();
  for (const r of now.filter((x) => x.kind === 'disk')) {
    const [ws = '', part] = r.name.split('\t');
    const parts = disk.get(ws) ?? {};
    if ((DISK_PARTS as readonly string[]).includes(part ?? '')) parts[part as DiskPart] = r.bytes;
    disk.set(ws, parts);
  }
  const sum = (p: Partial<Record<DiskPart, number>> | undefined) => Object.values(p ?? {}).reduce((s, v) => s + (v ?? 0), 0);
  const lines: SpaceLine[] = spaces
    .map((w) => ({
      id: w.id,
      slug: w.slug,
      name: w.name,
      source: w.live === null ? NATIVE : (w.source ?? 'A mirror whose connector is gone'),
      mirror: w.live === null ? null : w.live ? ('live' as const) : ('cut over' as const),
      disabledAt: w.disabled_at ? new Date(w.disabled_at).toISOString() : null,
      purgeAfter: w.purge_after ? new Date(w.purge_after).toISOString() : null,
      items: items!.get(w.id)?.count ?? 0,
      events: events!.get(w.id)?.count ?? 0,
      eventBytes: events!.get(w.id)?.bytes ?? 0,
      documents: documents!.get(w.id)?.count ?? 0,
      versions: versions!.get(w.id)?.count ?? 0,
      files: files!.get(w.id)?.count ?? 0,
      fileBytes: files!.get(w.id)?.bytes ?? 0,
      disk: sum(disk.get(w.id)),
      parts: disk.get(w.id) ?? {},
      weekAgo: weekAgoDay ? { items: itemsWas!.get(w.id)?.count ?? 0, events: eventsWas!.get(w.id)?.count ?? 0 } : null,
    }))
    .sort((a, b) => b.events - a.events || b.items - a.items || b.disk - a.disk);
  const sources = new Map<string, SourceLine & { workspaces: number }>();
  for (const s of lines) {
    const key = s.source;
    const o = sources.get(key) ?? { source: key, workspaces: 0, items: 0, events: 0, files: 0, disk: 0 };
    sources.set(key, { source: key, workspaces: o.workspaces + 1, items: o.items + s.items, events: o.events + s.events, files: o.files + s.files, disk: o.disk + s.disk });
  }
  const tablesWas = was('table');
  const tables = [...at('table').values()].map((t) => ({ name: t.name, rows: t.count, bytes: t.bytes, dead: t.extra, weekAgo: tablesWas.get(t.name)?.bytes ?? null })).sort((a, b) => b.bytes - a.bytes);
  const mirrorTypes = at('mirror-event-type');
  const store = at('file-store').get('disk');
  const named = lines.reduce((s, l) => s + l.disk, 0);
  const jobs = [...at('jobs').values()].map((j) => ({ state: j.name, count: j.count, bytes: j.bytes, oldestDays: j.extra }));
  return {
    day,
    weekAgoDay,
    database: at('database').get('size')?.bytes ?? 0,
    databaseWeekAgo: was('database').get('size')?.bytes ?? null,
    tables,
    spaces: lines,
    sources: [...sources.values()].sort((a, b) => b.events - a.events),
    eventTypes: [...at('event-type').values()].map((t) => ({ type: t.name, count: t.count, bytes: t.bytes, mirrored: mirrorTypes.get(t.name)?.count ?? 0, mirroredBytes: mirrorTypes.get(t.name)?.bytes ?? 0 })).sort((a, b) => b.bytes - a.bytes),
    eventsPerDay: [...at('events-day').values()].map((r) => ({ day: r.name, count: r.count })).sort((a, b) => a.day.localeCompare(b.day)),
    itemsPerDay: [...at('items-day').values()].map((r) => ({ day: r.name, count: r.count })).sort((a, b) => a.day.localeCompare(b.day)),
    jobs,
    store: store ? { used: store.bytes, size: store.extra } : null,
    named,
    cleanup: cleanupOf(ctx, lines, tables, jobs, store ? store.bytes : null, named, mirrorTypes),
    spreads: spreadsOf(now),
  };
}

const n = (v: number) => Math.round(v).toLocaleString('en-US');

/** The census's spreads, by measure: its rows name each `<measure>\t<quantile>`. */
function spreadsOf(rows: readonly Row[]): Record<string, Spread> {
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows.filter((x) => x.kind === 'spread')) {
    const [measure, q] = r.name.split('\t');
    if (measure && q) (out[measure] ??= {})[q] = r.count;
  }
  return Object.fromEntries(Object.entries(out).map(([m, q]) => [m, { p10: q['p10'] ?? 0, p50: q['p50'] ?? 0, p90: q['p90'] ?? 0, p99: q['p99'] ?? 0, max: q['max'] ?? 0 }]));
}

/** What could be let go, each with what it would free and how. */
function cleanupOf(ctx: AppContext, spaces: readonly SpaceLine[], tables: readonly TableLine[], jobs: CensusView['jobs'], used: number | null, named: number, mirrorTypes: Map<string, Row>): CleanupLine[] {
  const out: CleanupLine[] = [];
  const off = spaces.filter((s) => s.disabledAt);
  if (off.length) {
    const due = off.filter((s) => s.purgeAfter && Date.parse(s.purgeAfter) <= Date.now());
    const kept = off.filter((s) => !s.purgeAfter);
    out.push({
      what: 'Disabled spaces',
      count: off.length,
      bytes: off.reduce((s, w) => s + w.disk + w.eventBytes, 0),
      seen: `${n(off.length)} spaces are disabled and hold ${n(off.reduce((s, w) => s + w.items, 0))} items and ${n(off.reduce((s, w) => s + w.events, 0))} events. ${due.length ? `${n(due.length)} are past their purge date and wait for the nightly purge.` : ''} ${kept.length ? `${n(kept.length)} have no purge date, so they are kept until someone purges them.` : ''}`.trim(),
      fix: 'Purge the ones nobody will restore from the admin console; the nightly purge then lets go of their items, events, and files.',
    });
  }
  const finished = jobs.filter((j) => j.state === 'done' || j.state === 'failed');
  const kept = finished.reduce((s, j) => s + j.count, 0);
  if (kept)
    out.push({
      what: 'Finished jobs kept',
      count: kept,
      bytes: finished.reduce((s, j) => s + j.bytes, 0),
      seen: `${n(kept)} finished jobs are kept, the oldest ${n(Math.max(...finished.map((j) => j.oldestDays)))} days old. The nightly cleanup keeps ${ctx.config.HISTORY_DAYS} days of them.`,
      fix: 'Lower HISTORY_DAYS to keep fewer days of job history.',
    });
  const restated = ['tracked', 'mirrored', 'noted'].map((t) => mirrorTypes.get(t)).filter((r): r is Row => !!r);
  const restatedCount = restated.reduce((s, r) => s + r.count, 0);
  if (restatedCount)
    out.push({
      what: 'Mirror event history',
      count: restatedCount,
      bytes: restated.reduce((s, r) => s + r.bytes, 0),
      seen: `Mirrored spaces hold ${n(restatedCount)} ${restated.map((r) => `${r.name} (${n(r.count)})`).join(', ')} events: the tracker's own history, copied and folded into each item.`,
      fix: 'Mirror only the projects people work in, and cut over or archive the rest; their history stays in the tracker.',
    });
  if (used !== null && used > named)
    out.push({
      what: 'Files the hub does not name',
      count: 0,
      bytes: used - named,
      seen: `The file store's disk uses ${gb(used)}, and the hub names ${gb(named)} of it. The rest is files nothing the hub keeps points at (left by a crash between a write and its record, or by an older release), or other things on the same disk.`,
      fix: 'Run the nightly cleanup; if the gap stays, it is on the disk outside what the hub writes.',
    });
  const dead = tables.filter((t) => t.dead > 10_000 && t.dead > t.rows * 0.2);
  if (dead.length)
    out.push({
      what: 'Dead rows',
      count: dead.reduce((s, t) => s + t.dead, 0),
      bytes: null,
      seen: `${dead.map((t) => `${t.name} (${n(t.dead)} dead of ${n(t.rows)})`).join(', ')}: rows changed or deleted that the database has not reclaimed.`,
      fix: 'Check that autovacuum keeps up on these tables; a manual VACUUM reclaims them now.',
    });
  return out;
}

const gb = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${(b / 1024 ** 2).toFixed(1)} MB`);
