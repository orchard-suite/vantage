/**
 * The labels a mirror's mapping fills, declared on the kinds its tickets
 * become (VAN-3076). A live mirror locks its workspace, so nobody adds a
 * label to its kinds by hand. When the mirror is set up, the hub adds to
 * each kind the mapping places tickets into every label the mapping fills
 * and the kind lacks, typed by what the field holds: a number for a time
 * field, a choice for a field whose values map to choices or sizes, a date
 * for a date, and text for the rest, a field with several values or people
 * joined in one. A field whose shape only Jira knows (a custom field) is
 * declared by the first value a run brings: the hub declares it as it
 * writes that batch. A Jira mirror also fills the labels of the tracker's
 * own fields in `STANDARD_LABELS` unless its mapping names the field or
 * fills the label itself. A ~ on one, written before the mapping knew the
 * hub carries it (`standard` on the mirror), is no word against it: the
 * mirror's next run takes it out of the mapping. Every batch a run writes declares what a kind
 * still lacks, so a label new to the mirror reaches the kinds of a mirror
 * made before it on its next run. A declared label the mirror's items are
 * not known to carry is owed a fill (`mirror-fill.ts`), which reads it from
 * what is declared, never from this. A label the kind already declares stays as it is,
 * and nothing else of the kind changes: its lifecycle, roles, and parts
 * stay its owner's. A label only the kind's base names, as another type than
 * the mapping fills, is declared on the kind in its place, as a kind may
 * name a base's label again: so a shipped base's priority choice gives way
 * to the tracker's priority as text.
 */
import { isMap, isSeq, parseDocument } from 'yaml';
import { JIRA_FIELDS, type Ticket, type TicketValue } from '@vantage/connectors';
import type { KindLabel } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { kindNamed, type KindRow } from '../tracking/kinds.ts';
import { showsProof } from '../tracking/proof-shows.ts';
import type { Mapping } from '../tracking/import-map.ts';

/** What each field holds, by the name the mapping knows it by. */
export type FieldShapes = Readonly<Record<string, TicketValue['type']>>;

/** The shape of each field a mirror's tracker always reads. */
const SHAPES: FieldShapes = JIRA_FIELDS;

/**
 * The tracker's own fields every Jira mirror carries as labels, each to the
 * text label it fills, unless the mapping names the field or fills the
 * label from another.
 */
export const STANDARD_LABELS: Readonly<Record<string, string>> = { Priority: 'priority' };

/**
 * The standard fields a mapping leaves out with ~ before it knew the hub
 * carries them: a ~ written then said nothing against the label. `known`
 * names the standard fields the mapping was written knowing of.
 */
export function staleLeftOut(m: Mapping, known: readonly string[]): string[] {
  return Object.keys(STANDARD_LABELS).filter((field) => m.labels[field] === null && !known.includes(field));
}

/** A Jira mirror's mapping with the standard labels its own words leave out; a ~ written before it knew of one (`staleLeftOut`) is no word. */
export function withStandardLabels(given: Mapping, known: readonly string[]): Mapping {
  const stale = staleLeftOut(given, known);
  const m = stale.length ? { ...given, labels: Object.fromEntries(Object.entries(given.labels).filter(([field]) => !stale.includes(field))) } : given;
  const filled = new Set(Object.values(m.labels).flatMap((map) => (map && 'label' in map ? [map.label] : [])));
  const added = Object.entries(STANDARD_LABELS).filter(([field, label]) => !(field in m.labels) && !filled.has(label));
  return added.length ? { ...m, labels: { ...m.labels, ...Object.fromEntries(added.map(([field, label]) => [field, { label }])) } } : m;
}

/** The label one mapped field fills, typed by what the field holds; undefined while no ticket has shown what it holds. */
function labelOf(map: { readonly label: string; readonly values?: Readonly<Record<string, string>> | undefined; readonly sizes?: Readonly<Record<string, string>> | undefined }, shape: TicketValue['type'] | undefined): KindLabel | undefined {
  if (map.sizes) return { name: map.label, type: 'choice', choices: Object.keys(map.sizes) };
  if (map.values) return { name: map.label, type: 'choice', choices: [...new Set(Object.values(map.values))] };
  if (shape === undefined) return undefined;
  if (shape === 'period' || shape === 'number') return { name: map.label, type: 'number' };
  if (shape === 'date') return { name: map.label, type: 'date' };
  return { name: map.label, type: 'text' };
}

/** What each field of these tickets holds, by the first ticket that carries it. */
export function shapesOf(tickets: readonly Ticket[]): Record<string, TicketValue['type']> {
  const out: Record<string, TicketValue['type']> = {};
  for (const t of tickets) for (const [field, v] of Object.entries(t.fields)) out[field] ??= v.type;
  return out;
}

/** Every label the mapping fills, once each, as the mirror would declare it; a field only `seen` shows the shape of is typed by it. */
export function mappedLabels(m: Mapping, seen: FieldShapes = {}): KindLabel[] {
  const out = new Map<string, KindLabel>();
  for (const [field, map] of Object.entries(m.labels)) {
    if (!map || 'scope' in map || 'section' in map) continue;
    const l = labelOf(map, SHAPES[field] ?? seen[field]);
    if (l && !out.has(l.name)) out.set(l.name, l);
  }
  for (const name of [m.dates.created, m.dates.closed]) if (name && !out.has(name)) out.set(name, { name, type: 'date' });
  return [...out.values()];
}

/** Adds labels to a kind's own document as the mirror's writer, for a kind no mapping places tickets into. */
export const declareLabels = async (ctx: AppContext, p: Principal, kind: KindRow, labels: readonly KindLabel[]): Promise<void> => void (await declare(ctx, p, kind, labels, undefined, false));

/** The kinds of the mirror's workspace the mapping places tickets into: its own kind and each its type field names there. */
export async function placedKinds(ctx: AppContext, workspaceId: string, home: KindRow, m: Mapping): Promise<KindRow[]> {
  const out = new Map([[home.address, home]]);
  for (const name of new Set(Object.values(m.kinds))) {
    if (out.has(name)) continue;
    const k = await kindNamed(ctx.db, home.org_id, name, home.address.split('/')[0]);
    if (k && k.workspace_id === workspaceId) out.set(k.address, k);
  }
  return [...out.values()];
}

/**
 * Adds the labels to the kind's own document, has the proof of one that holds
 * tickets only show beside its cards, and sets its `stale_days` where the mapping names one for it, keeping the rest of its text as it was;
 * answers what it changed. A label the document names itself stays as it is;
 * one only its base names, as another type, takes the base's place.
 */
async function declare(ctx: AppContext, p: Principal, kind: KindRow, wanted: readonly KindLabel[], staleDays: number | undefined, ticketed: boolean): Promise<{ labels: KindLabel[]; staleDays?: number; proof?: 'shows' }> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!doc || !head) throw new HttpError(409, `kind ${kind.address}'s document is gone`);
  const text = parseDocument(head.yaml);
  const block = text.get('kind');
  if (!isMap(block)) throw new HttpError(409, `kind ${kind.address}'s document has no kind block`);
  const have = block.get('labels');
  const own = new Set(isSeq(have) ? have.items.flatMap((x) => (isMap(x) && typeof x.get('name') === 'string' ? [x.get('name') as string] : [])) : []);
  const labels = wanted.filter((l) => !own.has(l.name));
  const days = staleDays !== undefined && block.get('stale_days') !== staleDays ? staleDays : undefined;
  // What its owner wrote for its proof stands.
  const shows = ticketed && !showsProof(kind.definition) && !block.has('proof');
  if (!labels.length && days === undefined && !shows) return { labels: [] };
  if (labels.length && !isSeq(have)) block.set('labels', text.createNode([]));
  for (const l of labels) text.addIn(['kind', 'labels'], text.createNode(l, { flow: true }));
  if (days !== undefined) block.set('stale_days', days);
  if (shows) block.set('proof', 'shows');
  const said = [...(labels.length ? [`labels the mirror fills: ${labels.map((l) => l.name).join(', ')}`] : []), ...(days !== undefined ? [`stale_days ${days}, as the mirror's mapping says`] : []), ...(shows ? ['code that lands shows beside its cards, and its people move them'] : [])];
  const r = await saveDocument(ctx, {
    orgId: kind.org_id,
    workspaceId: kind.workspace_id,
    documentId: doc.id,
    yaml: text.toString(),
    expectedVersionId: head.id,
    message: said.join('; '),
    authorUserId: p.userId.startsWith('connector:') ? null : p.userId,
    writer: p,
    who: p.userId,
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, `kind ${kind.address} changed while the mirror declared its labels; put the mirror again`);
  return { labels, ...(days !== undefined ? { staleDays: days } : {}), ...(shows ? { proof: 'shows' as const } : {}) };
}

/**
 * Declares on each kind the mapping places tickets into the labels it fills
 * and the kind lacks, and the `stale_days` the mapping names for it, since the
 * lock keeps the space's owner from writing either; answers what it declared,
 * as `SHOP: tags (text), stale_days 5`. `seen` types the fields only a run's
 * tickets show the shape of. A kind the mapping names no days for keeps its own.
 */
export async function declareMirrorLabels(ctx: AppContext, p: Principal, workspaceId: string, home: KindRow, m: Mapping, seen: FieldShapes = {}): Promise<string[]> {
  const wanted = mappedLabels(m, seen);
  const lines: string[] = [];
  for (const kind of await placedKinds(ctx, workspaceId, home, m)) {
    // A label the kind has as the mapping fills it stays; one it lacks, or has from its base as another type, is declared.
    const short = wanted.filter((l) => kind.definition.labels.find((x) => x.name === l.name)?.type !== l.type);
    const days = m.stale_days[kind.address];
    // A tracker's kind shows its proof and is moved by its people, while it is mirrored and after its cutover (VAN-3170).
    if (!short.length && (days === undefined || days === kind.definition.staleDays) && showsProof(kind.definition)) continue;
    const got = await declare(ctx, p, kind, short, days, true);
    const parts = [...got.labels.map((l) => `${l.name} (${l.type})`), ...(got.staleDays !== undefined ? [`stale_days ${got.staleDays}`] : []), ...(got.proof ? ['proof shows'] : [])];
    if (parts.length) lines.push(`${kind.address}: ${parts.join(', ')}`);
  }
  return lines;
}

/**
 * Declares, as a mirror writes a batch, every label the mapping fills that a
 * kind still lacks: one the mirror carries now and did not when its kinds
 * were set up, and one whose field's shape only these tickets show (a
 * custom field).
 */
export const declareMissingLabels = (ctx: AppContext, p: Principal, workspaceId: string, home: KindRow, m: Mapping, tickets: readonly Ticket[]): Promise<string[]> => declareMirrorLabels(ctx, p, workspaceId, home, m, shapesOf(tickets));
