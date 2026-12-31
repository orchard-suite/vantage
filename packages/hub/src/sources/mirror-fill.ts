/**
 * A mirror fills a label its items do not carry yet (VAN-3076). The mirror
 * keeps the labels its items are known to carry (`carried`): each one a run
 * read across every ticket, by a full read or by a fill that reached the
 * last ticket. Every other label its kinds declare from a tracker field is
 * owed a fill, worked out afresh each time it is asked (`owedFill`), so a
 * label owes its fill however it came onto the kind, whichever run or
 * release declared it, and a mirror made before the hub kept `carried` owes
 * every such label once. The hub hands the fields that fill them to the
 * mirror's connector, whose runs read those fields alone across every
 * ticket, a share each run, and the hub writes only those labels, onto the
 * items it holds. An item whose labels already say what the ticket says
 * gets no event; one that differs gets one `mirrored` event that sets its
 * labels and nothing else, taking off one whose fields the ticket no longer
 * fills, so no title, state, owner, body, note, or file
 * moves, and the run counts no ticket as new or changed. A ticket no item
 * holds yet is left for the mirror's own read. A run that says it reached
 * the last ticket adds the labels it filled to `carried`.
 */
import { FIELDS_MAX, type Batch } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { commit } from '../tracking/write.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { kindById, type KindRow } from '../tracking/kinds.ts';
import { inKindTerms } from '../tracking/import-kinds.ts';
import { fieldLabels, keepLabels, type Unmapped } from '../tracking/import-map.ts';
import type { LabelValue } from '../tracking/state.ts';
import type { SourceRow } from './repo.ts';
import { keptUnmapped, liveMirrorBySource, mirrorMapping, writerOf, type MirrorRow } from './mirror.ts';
import { isWiki } from '../tracking/mirrored.ts';
import { splitContacts } from './mirror-contacts.ts';
import { COMPONENTS_FIELD, declareMissingLabels, keepsTypes, keptComponents, mappedLabels, placedKinds, STANDARD_LABELS, TYPE_FIELD } from './mirror-kind.ts';

/** What one fill push did: items whose labels it set, items that already carried them, and tickets no item holds yet. */
export interface FillResult {
  readonly filled: number;
  readonly unchanged: number;
  readonly unheld: number;
  /** The fields it read across every ticket, once the run reached the last; their labels are carried from then. */
  readonly done: readonly string[];
  readonly warnings: readonly string[];
}

/**
 * Each label a live mirror's kinds declare that its mapping fills from
 * a tracker field, with the fields that fill it. A label counts as declared
 * where a kind the mapping places tickets into has it as the mapping fills
 * it: one only a base has as another type is declared on the next run, and
 * is owed from then.
 */
async function fillable(ctx: AppContext, m: MirrorRow | undefined): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  const home = m?.live && !isWiki(m.tracker) && m.kind_id ? await kindById(ctx.db, m.kind_id) : undefined;
  if (!m || !home) return out;
  const { mapping } = await inKindTerms(ctx.db, m.org_id, mirrorMapping(m), home.address.split('/')[0]);
  const typed = new Map(mappedLabels(mapping).map((l) => [l.name, l.type]));
  const kinds = await placedKinds(ctx, m.workspace_id, home, mapping);
  for (const [field, map] of Object.entries(mapping.labels)) {
    if (!map || !('label' in map)) continue;
    const name = map.label;
    // A kind offers the types and components its tickets have, so the fill itself brings the first ones.
    const grows = (keepsTypes(mapping) && field === TYPE_FIELD && name === STANDARD_LABELS[field]) || (field === COMPONENTS_FIELD && keptComponents(mapping) === name);
    if (grows || kinds.some((k) => k.definition.labels.some((l) => l.name === name && (typed.get(name) ?? l.type) === l.type))) out.set(name, [...(out.get(name) ?? []), field]);
  }
  return out;
}

/** The fields the mirror owes a fill, for its connector to read: those that fill a declared label its items are not known to carry. */
export async function owedFill(ctx: AppContext, m: MirrorRow | undefined): Promise<string[]> {
  if (!m) return [];
  const owed = [...(await fillable(ctx, m))].filter(([label]) => !m.carried.includes(label)).flatMap(([, fields]) => fields);
  return [...new Set(owed)].sort().slice(0, FIELDS_MAX);
}

/** The fields the source's live mirror owes a fill; none when it writes no live mirror. */
export const owedFillOf = async (ctx: AppContext, sourceId: string): Promise<string[]> => owedFill(ctx, await liveMirrorBySource(ctx.db, sourceId));

/** Writes a fill push's labels onto the items the mirror holds, and keeps their labels as carried once the run reached the last ticket. */
export async function fillMirror(ctx: AppContext, source: SourceRow, filled: NonNullable<Batch['filled']>): Promise<FillResult> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  const home = m?.kind_id ? await kindById(ctx.db, m.kind_id) : undefined;
  if (!m || isWiki(m.tracker) || !home) return { filled: 0, unchanged: 0, unheld: filled.tickets.length, done: [], warnings: [`${source.slug} sent a fill of ${filled.fields.join(', ')}, but it writes no live mirror of tickets; nothing was written`] };
  const p = writerOf(source, m);
  const { mapping } = await inKindTerms(ctx.db, m.org_id, mirrorMapping(m), home.address.split('/')[0]);
  const asked = new Set(filled.fields);
  const u: Unmapped = {};
  const warnings: string[] = [];
  const out = { filled: 0, unchanged: 0, unheld: 0 };
  const rows = await ctx.db.query<{ id: string; ref: string; kind_id: string }>('select id, ref, kind_id from item_rows where workspace_id = $1 and ref = any($2::text[])', [m.workspace_id, filled.tickets.map((t) => t.key)]);
  const byRef = new Map(rows.map((r) => [r.ref, r]));
  // The types these tickets have are offered before an item is written with one.
  const declared = await declareMissingLabels(ctx, p, m.workspace_id, home, mapping, filled.tickets.filter((t) => byRef.has(t.key))).catch((err: unknown) => (warnings.push(`labels not declared: ${(err as Error).message}`), []));
  if (declared.length) ctx.log.info('mirror.labels.declared', { workspaceId: m.workspace_id, declared });
  const kinds = new Map<string, KindRow | undefined>();
  // The labels this push read every field of, so a ticket that fills none of them holds none.
  const whole = [...(await fillable(ctx, m))].filter(([, fields]) => fields.every((x) => asked.has(x)));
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
    const fields = Object.fromEntries(Object.entries(splitContacts(mapping, m.setup?.desk?.names ?? {}, t, m.setup?.desk !== undefined).ticket.fields).filter(([f]) => asked.has(f)));
    const { type, ...rest } = fieldLabels(mapping, fields, u);
    // A kind that lists types of request takes a ticket's from the mirror's own read, which knows its request type.
    const wanted = keepLabels(def, def.types || type === undefined ? rest : { ...rest, type }, t.key, u);
    const empty = whole.filter(([label, from]) => !from.some((x) => x in t.fields) && !def.labels.find((l) => l.name === label)?.required).map(([label]) => label);
    if (!Object.keys(wanted).length && !empty.length) {
      out.unchanged++;
      continue;
    }
    const members = await membersOf(ctx.db, m.org_id, def);
    try {
      let moved = false;
      await commit({ ctx, p, key: undefined, quiet: true }, row.id, async (_tx, before) => {
        if (!before) throw new Error('the item is gone');
        const changed = Object.entries(wanted).filter(([name, v]) => before.labels[name] !== v);
        const gone = empty.filter((name) => name in before.labels);
        moved = changed.length + gone.length > 0;
        const labels: Record<string, LabelValue> = { ...before.labels, ...Object.fromEntries(changed) };
        for (const name of gone) delete labels[name];
        return { events: moved ? [{ id: row.id, data: { type: 'mirrored' as const, at: new Date().toISOString(), labels } }] : [], line: `filled ${[...changed.map(([n]) => n), ...gone].join(', ')} on ${before.key} from ${t.key}`, key: before.key, named: (s) => namedBy(def, s, members) };
      });
      if (moved) out.filled++;
      else out.unchanged++;
    } catch (err) {
      warnings.push(`${t.key}: ${(err as Error).message}`);
    }
  }
  const done = filled.done ? filled.fields : [];
  // A label is carried once every field that fills it was read across every ticket.
  const carried = done.length ? [...(await fillable(ctx, m))].filter(([, fields]) => fields.every((x) => done.includes(x))).map(([label]) => label) : [];
  if (carried.length) await ctx.db.query('update workspace_mirrors set carried = (select array_agg(distinct l order by l) from unnest(carried || $2::text[]) l) where workspace_id = $1', [m.workspace_id, carried]);
  if (Object.keys(u).length) await ctx.db.query('update workspace_mirrors set unmapped = $2 where workspace_id = $1', [m.workspace_id, JSON.stringify(keptUnmapped(m.unmapped, u))]);
  ctx.log.info('mirror.filled', { workspaceId: m.workspace_id, sourceId: source.id, fields: filled.fields, tickets: filled.tickets.length, ...out, done: done.length > 0, carried, failed: warnings.length });
  return { ...out, done, warnings };
}
