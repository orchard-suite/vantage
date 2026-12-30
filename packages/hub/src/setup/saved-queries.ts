/**
 * Saved queries as setup (VAN-3042, VAN-5044, VAN-3179). A query breaks
 * when it reads the kind that is saved and names a state or a field the
 * save takes away: by `kind:`, or, with no kind named, as a view shared in
 * the kind's space when no other list there keeps what it names. A query
 * shared in a space is unused when nobody ran it in the window; the hub
 * keeps the last day each was run.
 */
import { dayOf } from '../day.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { MIRRORED_QUERY } from '../tracking/saved-mirrored.ts';
import { QUERIES } from '../tracking/saved-query.ts';
import { queryBreak, queryNames } from './query-names.ts';
import { takenFrom, type Broken, type SetupReader } from './readers.ts';

interface Row {
  readonly slug: string;
  readonly name: string;
  readonly text: string;
  readonly space: string | null;
  readonly workspace_id: string | null;
}

const href = (slug: string): string => `/${QUERIES}/${encodeURIComponent(slug)}`;

export const savedQueriesReader: SetupReader = {
  what: 'saved query',
  async breaks(db, save) {
    const taken = takenFrom(save.before, save.after);
    const words = [...taken.states, ...taken.labels];
    if (!words.length) return [];
    // Only a query whose text holds one of the words can name it. A live mirror writes its own again in the run that changes the kind.
    const rows = await db.query<Row>(`select q.slug, q.name, q.text, w.slug as space, q.workspace_id from saved_queries q left join workspaces w on w.id = q.workspace_id where q.org_id = $1 and q.text ilike any($2::text[]) and not ${MIRRORED_QUERY} order by q.slug`, [save.kind.org_id, words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`)]);
    if (!rows.length) return [];
    // What the space's other lists keep, for a query that names no kind.
    const others = await db.query<{ states: string[]; labels: string[] }>(
      "select coalesce((select array_agg(s ->> 'id') from jsonb_array_elements(definition -> 'states') s), '{}') as states, coalesce((select array_agg(l ->> 'name') from jsonb_array_elements(definition -> 'labels') l), '{}') as labels from item_kinds where workspace_id = $1 and id <> $2",
      [save.kind.workspace_id, save.kind.id],
    );
    const kept = { states: new Set(others.flatMap((o) => o.states)), labels: new Set(others.flatMap((o) => o.labels)) };
    const out: Broken[] = [];
    for (const r of rows) {
      const names = queryNames(r.text);
      let reads = false;
      let lost = taken;
      if (names.kinds.size) {
        for (const k of names.kinds) if ((await kindNamed(db, save.kind.org_id, k, r.space ?? undefined))?.id === save.kind.id) reads = true;
      } else if (r.workspace_id === save.kind.workspace_id) {
        reads = true;
        lost = { states: taken.states.filter((s) => !kept.states.has(s)), labels: taken.labels.filter((l) => !kept.labels.has(l)) };
      }
      const why = reads ? queryBreak(names, lost) : undefined;
      if (why) out.push({ what: 'saved query', name: r.name, href: href(r.slug), kind: save.kind.address, why });
    }
    return out;
  },
  async unused(db, orgId, space, since) {
    const rows = await db.query<{ slug: string; name: string; opened_at: Date | null }>('select slug, name, opened_at from saved_queries where org_id = $1 and workspace_id = $2 and coalesce(opened_at, created_at) < $3 order by lower(name), slug', [orgId, space.id, since]);
    return rows.map((r) => ({ what: 'saved query', name: r.name, href: href(r.slug), ...(r.opened_at ? { last: dayOf(r.opened_at) } : {}), remove: { savedQuery: r.slug } }));
  },
};
