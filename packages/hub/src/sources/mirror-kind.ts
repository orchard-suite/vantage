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
 * fills the label itself. The issue type is a choice of the types the
 * mirror's tickets have, in the tracker's own words: a kind takes the types
 * of the tickets placed in it, and one more each time a ticket brings one,
 * so it never lists a type nobody uses. The components are a choice that
 * holds several (VAN-3219), of the tracker's own list, one with no ticket
 * too, on each kind. The kinds a Jira mirror fills take
 * each other's items as parts, and their own, since a tracker puts any issue
 * under any other. A ~ on one, written before the mapping knew the
 * hub carries it (`standard` on the mirror), is no word against it: the
 * mirror's next run takes it out of the mapping. Every batch a run writes declares what a kind
 * still lacks, so a label new to the mirror reaches the kinds of a mirror
 * made before it on its next run. A declared label the mirror's items are
 * not known to carry is owed a fill (`mirror-fill.ts`), which reads it from
 * what is declared, never from this. A label the kind already declares stays as it is,
 * and nothing else of the kind changes: its lifecycle and roles stay its
 * owner's. A label only the kind's base names, as another type than
 * the mapping fills, is declared on the kind in its place, as a kind may
 * name a base's label again: so a shipped base's priority choice gives way
 * to the tracker's priority as text.
 */
import { isMap, isSeq, parseDocument, type Document as YamlDocument, type YAMLMap } from 'yaml';
import { JIRA_FIELDS, type Ticket, type TicketValue } from '@vantage/connectors';
import type { KindLabel } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { kindNamed, kindSlug, shippedDef, takesPart, type KindRow } from '../tracking/kinds.ts';
import { showsProof } from '../tracking/proof-shows.ts';
import type { Mapping } from '../tracking/import-map.ts';

/** What each field holds, by the name the mapping knows it by. */
export type FieldShapes = Readonly<Record<string, TicketValue['type']>>;

/** The shape of each field a mirror's tracker always reads. */
const SHAPES: FieldShapes = JIRA_FIELDS;

/** The field that says what a ticket is, and the label that says what a piece of work is. */
export const TYPE_FIELD = 'Issue Type';
const TYPE_LABEL = 'type';

/** The field that says which parts of the product a ticket is about. */
export const COMPONENTS_FIELD = 'Components';

/**
 * The tracker's own fields every Jira mirror carries as labels, each to the
 * label it fills, unless the mapping names the field or fills the
 * label from another.
 */
export const STANDARD_LABELS: Readonly<Record<string, string>> = { Priority: 'priority', [TYPE_FIELD]: TYPE_LABEL, [COMPONENTS_FIELD]: 'component' };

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

/** Whether the mapping keeps the tracker's issue types as they are in the type label, whose choices grow with the tickets. */
export function keepsTypes(m: Mapping): boolean {
  const map = m.labels[TYPE_FIELD];
  return !!map && 'label' in map && map.label === TYPE_LABEL && !map.values;
}

/** The issue types these tickets have that the mapping places in the kind, each once. */
function typesFor(m: Mapping, kind: KindRow, home: KindRow, tickets: readonly Pick<Ticket, 'fields'>[]): string[] {
  const types = tickets.flatMap((t) => {
    const v = t.fields[TYPE_FIELD];
    return v?.type === 'choice' && v.values[0] ? [v.values[0]] : [];
  });
  return [...new Set(types)].filter((t) => ((m.type === TYPE_FIELD ? m.kinds[t] : undefined) ?? home.address) === kind.address);
}

/** The label a mapping keeps the tracker's components in, in its own words, whose choices are the tracker's list; undefined when it maps their values itself, leaves them out, fills the label from another field too, or fills one the hub gives its own meaning. */
export function keptComponents(m: Mapping): string | undefined {
  const map = m.labels[COMPONENTS_FIELD];
  if (!map || !('label' in map) || map.values) return undefined;
  const shared = Object.entries(m.labels).some(([field, x]) => field !== COMPONENTS_FIELD && !!x && 'label' in x && x.label === map.label);
  return shared || shippedDef('work-item').labels.some((l) => l.name === map.label) ? undefined : map.label;
}

/** The components these tickets are in, each once. */
const componentsIn = (tickets: readonly Pick<Ticket, 'fields'>[]): string[] => [...new Set(tickets.flatMap((t) => { const v = t.fields[COMPONENTS_FIELD]; return v?.type === 'choice' ? v.values : []; }))];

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
export function shapesOf(tickets: readonly Pick<Ticket, 'fields'>[]): Record<string, TicketValue['type']> {
  const out: Record<string, TicketValue['type']> = {};
  for (const t of tickets) for (const [field, v] of Object.entries(t.fields)) out[field] ??= v.type;
  return out;
}

/** Every label the mapping fills, once each, as the mirror would declare it, but the issue type and the components kept as they are, whose choices grow with what the tracker brings; a field only `seen` shows the shape of is typed by it. */
export function mappedLabels(m: Mapping, seen: FieldShapes = {}): KindLabel[] {
  const out = new Map<string, KindLabel>();
  const components = keptComponents(m);
  for (const [field, map] of Object.entries(m.labels)) {
    if (!map || 'scope' in map || 'section' in map || (field === TYPE_FIELD && keepsTypes(m)) || (field === COMPONENTS_FIELD && components !== undefined)) continue;
    const l = labelOf(map, SHAPES[field] ?? seen[field]);
    if (l && !out.has(l.name)) out.set(l.name, l);
  }
  for (const name of [m.dates.created, m.dates.closed]) if (name && !out.has(name)) out.set(name, { name, type: 'date' });
  return [...out.values()];
}

/** Adds labels to a kind's own document as the mirror's writer, for a kind no mapping places tickets into. */
export const declareLabels = async (ctx: AppContext, p: Principal, kind: KindRow, labels: readonly KindLabel[]): Promise<void> => void (await declare(ctx, p, kind, { labels, offers: [], parts: [], staleDays: undefined, shows: false }));

/** Makes every new item of a kind name these labels, or no longer (VAN-3175 point 5). */
export const requireLabels = async (ctx: AppContext, p: Principal, kind: KindRow, on: readonly string[], off: readonly string[]): Promise<void> =>
  void (await declare(ctx, p, kind, { labels: [], offers: [], parts: [], staleDays: undefined, shows: false, must: { on: kind.definition.labels.filter((l) => on.includes(l.name)).map((l) => ({ ...l, required: true })), off } }));

/** Takes labels off a kind that its own document names and no item holds any more. */
export async function dropLabels(ctx: AppContext, p: Principal, kind: KindRow, names: readonly string[]): Promise<void> {
  const { text, block, save } = await opened(ctx, p, kind);
  const labels = block.get('labels');
  if (!isSeq(labels)) return;
  const kept = labels.items.filter((l) => !(isMap(l) && names.includes(String(l.get('name')))));
  if (kept.length === labels.items.length) return;
  labels.items = kept;
  await save(text, `${names.join(', ')}: a customer's contact details are no label`);
}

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

/** Takes choices off a label a kind's own document names, but those kept; the last ones stay, as a choice offers something. */
export async function dropChoices(ctx: AppContext, p: Principal, kind: KindRow, label: string, keep: ReadonlySet<string>): Promise<void> {
  const { text, block, save } = await opened(ctx, p, kind);
  const choices = labelNodes(block).get(label)?.get('choices');
  if (!isSeq(choices)) return;
  const values = (choices.toJSON() as unknown[]).map(String);
  const gone = values.filter((v) => !keep.has(v));
  if (!gone.length || gone.length === values.length) return;
  choices.items = choices.items.filter((_, i) => keep.has(values[i]!));
  await save(text, `${label}: its tracker no longer has ${fewOf(gone)}`);
}

/** Values the tracker brings that a choice label is to offer. */
interface Offer {
  readonly label: string;
  /** Whether an item holds any of them, not one. */
  readonly several?: true;
  readonly values: readonly string[];
}

/** The most values a line names before it counts the rest. */
const FEW = 12;
const fewOf = (values: readonly string[]): string => `${values.slice(0, FEW).join(', ')}${values.length > FEW ? `, and ${values.length - FEW} more` : ''}`;

/** What a kind lacks of what its mirror needs. */
interface Lacks {
  readonly labels: readonly KindLabel[];
  /** The issue types and the components its labels do not offer. */
  readonly offers: readonly Offer[];
  /** The kinds whose items it does not take as parts, by their slugs in its space. */
  readonly parts: readonly string[];
  readonly staleDays: number | undefined;
  /** The labels every new item must name now, and those it no longer must. */
  readonly must?: { readonly on: readonly KindLabel[]; readonly off: readonly string[] };
  /** Whether it is to say its proof only shows beside its tickets (VAN-3170); what its owner wrote for its proof stands. */
  readonly shows: boolean;
}

/** The labels a kind's document names itself, by name. */
const labelNodes = (block: YAMLMap): Map<string, YAMLMap> => {
  const have = block.get('labels');
  return new Map(isSeq(have) ? have.items.flatMap((x) => (isMap(x) && typeof x.get('name') === 'string' ? [[x.get('name') as string, x] as const] : [])) : []);
};

/**
 * Adds the values to the label the document names, or answers the label to
 * add. A type the label offers in another case is offered already, and a
 * type label that is no choice stays as it is; the field that holds several
 * becomes a choice of them where an earlier mirror declared it as text.
 */
function offerValues(text: YamlDocument, own: YAMLMap | undefined, { label, several, values }: Offer): { readonly added: readonly string[]; readonly label?: KindLabel } {
  if (!values.length) return { added: [] };
  if (!own) return { added: values, label: { name: label, type: 'choice', ...(several ? { several } : {}), choices: [...values] } };
  if (several && own.get('type') === 'text') {
    own.set('type', 'choice');
    own.set('choices', text.createNode([], { flow: true }));
  }
  const choices = own.get('choices');
  if (own.get('type') !== 'choice' || !isSeq(choices)) return { added: [] };
  if (several) own.set('several', true);
  const as = (v: string): string => (several ? v : v.toLowerCase());
  const offered = new Set((choices.toJSON() as unknown[]).map((c) => as(String(c))));
  const added = values.filter((v) => !offered.has(as(v)));
  for (const v of added) choices.add(text.createNode(v));
  return { added };
}

/** A kind's own document as the mirror edits it, and how it saves the text it made of it. */
async function opened(ctx: AppContext, p: Principal, kind: KindRow): Promise<{ readonly text: YamlDocument; readonly block: YAMLMap; readonly save: (text: YamlDocument, message: string) => Promise<void> }> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!doc || !head) throw new HttpError(409, `kind ${kind.address}'s document is gone`);
  const text = parseDocument(head.yaml);
  const block = text.get('kind');
  if (!isMap(block)) throw new HttpError(409, `kind ${kind.address}'s document has no kind block`);
  const save = async (next: YamlDocument, message: string): Promise<void> => {
    const r = await saveDocument(ctx, { orgId: kind.org_id, workspaceId: kind.workspace_id, documentId: doc.id, yaml: next.toString(), expectedVersionId: head.id, message, authorUserId: p.userId.startsWith('connector:') ? null : p.userId, writer: p, who: p.userId, surface: p.surface });
    if (r.status === 'conflict') throw new HttpError(409, `kind ${kind.address} changed while the mirror declared its labels; put the mirror again`);
  };
  return { text, block, save };
}

/**
 * Adds what the kind lacks to its own document, keeping the rest of its text
 * as it was; answers what it changed, as `tags (text)`. A label the document
 * names itself stays as it is but for the values it offers; one only its base
 * names, as another type, takes the base's place.
 */
async function declare(ctx: AppContext, p: Principal, kind: KindRow, lacks: Lacks): Promise<string[]> {
  const { text, block, save } = await opened(ctx, p, kind);
  const own = labelNodes(block);
  const offers = lacks.offers.map((o) => ({ ...offerValues(text, own.get(o.label), o), name: o.label })).filter((o) => o.added.length);
  const made = offers.flatMap((o) => o.label ?? []);
  const labels = [...[...lacks.labels, ...(lacks.must?.on ?? [])].filter((l) => !own.has(l.name)), ...made];
  const days = lacks.staleDays !== undefined && block.get('stale_days') !== lacks.staleDays ? lacks.staleDays : undefined;
  const off = (lacks.must?.off ?? []).filter((l) => own.get(l)?.has('required'));
  const on = lacks.must?.on ?? [];
  const shows = lacks.shows && !block.has('proof');
  if (!labels.length && !offers.length && !lacks.parts.length && days === undefined && !shows && !on.length && !off.length) return [];
  for (const l of off) own.get(l)!.delete('required');
  for (const l of on) own.get(l.name)?.set('required', true);
  if (labels.length && !isSeq(block.get('labels'))) block.set('labels', text.createNode([]));
  for (const l of labels) text.addIn(['kind', 'labels'], text.createNode(l, { flow: true }));
  if (lacks.parts.length && !isSeq(block.get('parts'))) block.set('parts', text.createNode([], { flow: true }));
  for (const k of lacks.parts) text.addIn(['kind', 'parts'], k);
  if (days !== undefined) block.set('stale_days', days);
  if (shows) block.set('proof', 'shows');
  await save(
    text,
    [
      ...(labels.length ? [`labels the mirror fills: ${labels.map((l) => l.name).join(', ')}`] : []),
      ...offers.map((o) => `${o.name} its tracker has: ${fewOf(o.added)}`),
      ...(lacks.parts.length ? [`takes ${lacks.parts.join(', ')} as parts, as its tracker does`] : []),
      ...(days !== undefined ? [`stale_days ${days}, as the mirror's mapping says`] : []),
      ...(on.length ? [`a new item needs ${on.map((l) => l.name).join(', ')}, as its tracker asks`] : []),
      ...(off.length ? [`a new item no longer needs ${off.join(', ')}, as its tracker stopped asking`] : []),
      ...(shows ? ['code that lands shows beside its cards, and its people move them'] : []),
    ].join('; '),
  );
  return [
    ...labels.filter((l) => !made.includes(l)).map((l) => `${l.name} (${l.type})`),
    ...offers.map((o) => `${o.name} (${fewOf(o.added)})`),
    ...(lacks.parts.length ? [`parts (${lacks.parts.join(', ')})`] : []),
    ...(days !== undefined ? [`stale_days ${days}`] : []),
    ...(shows ? ['proof shows'] : []),
  ];
}

/** What a run's tickets show of what the kinds need, and whether the tracker nests its tickets in each other. */
export interface Seen {
  readonly tickets?: readonly Pick<Ticket, 'fields'>[];
  readonly nests?: boolean;
  /** Every component the tracker lists, as the field keeps each. */
  readonly components?: readonly string[];
}

/**
 * Declares on each kind the mapping places tickets into the labels it fills
 * and the kind lacks, the issue types of the tickets it takes, the tracker's
 * components, the kinds
 * whose items may be its parts, and the `stale_days` the mapping names for
 * it, since the lock keeps the space's owner from writing any of them;
 * answers what it declared, as `SHOP: tags (text), stale_days 5`. The
 * tickets type the fields only they show the shape of. A kind the mapping
 * names no days for keeps its own.
 */
export async function declareMirrorLabels(ctx: AppContext, p: Principal, workspaceId: string, home: KindRow, m: Mapping, { tickets = [], nests = false, components = [] }: Seen = {}): Promise<string[]> {
  const wanted = mappedLabels(m, shapesOf(tickets));
  const field = keptComponents(m);
  const parted = [...new Set([...components, ...componentsIn(tickets)])];
  const lines: string[] = [];
  const placed = await placedKinds(ctx, workspaceId, home, m);
  for (const kind of placed) {
    const has = (name: string): KindLabel | undefined => kind.definition.labels.find((x) => x.name === name);
    const days = m.stale_days[kind.address];
    const lacks: Lacks = {
      // A label the kind has as the mapping fills it stays; one it lacks, or has from its base as another type, is declared.
      labels: wanted.filter((l) => has(l.name)?.type !== l.type),
      // A kind that lists types of request takes them from its service desk's setup (mirror-desk.ts).
      offers: [
        { label: TYPE_LABEL, values: keepsTypes(m) && !kind.definition.types ? typesFor(m, kind, home, tickets).filter((t) => !has(TYPE_LABEL)?.choices?.includes(t)) : [] },
        ...(field ? [{ label: field, several: true as const, values: has(field)?.several ? parted.filter((v) => !has(field)!.choices?.includes(v)) : parted }] : []),
      ].filter((o) => o.values.length),
      parts: nests ? placed.filter((k) => !takesPart(kind, k)).map(kindSlug) : [],
      staleDays: days === kind.definition.staleDays ? undefined : days,
      // A tracker's kind is moved by its people, while it is mirrored and after its cutover.
      shows: !showsProof(kind.definition),
    };
    if (!lacks.labels.length && !lacks.offers.length && !lacks.parts.length && lacks.staleDays === undefined && !lacks.shows) continue;
    const got = await declare(ctx, p, kind, lacks);
    if (got.length) lines.push(`${kind.address}: ${got.join(', ')}`);
    // Its items hold what the field kept as text, so each is read again for the values it offers now.
    if (field && has(field) && !has(field)!.several && lacks.offers.some((o) => o.several)) await ctx.db.query('update workspace_mirrors set carried = array_remove(carried, $2) where workspace_id = $1', [workspaceId, field]);
  }
  return lines;
}

/**
 * Declares, as a Jira mirror writes a batch, what its kinds still lack: a
 * label the mirror carries now and did not when its kinds were set up, one
 * whose field's shape only these tickets show (a custom field), a type a
 * ticket is the first to have, and the kinds they take parts of.
 */
export const declareMissingLabels = (ctx: AppContext, p: Principal, workspaceId: string, home: KindRow, m: Mapping, tickets: readonly Pick<Ticket, 'fields'>[], nests = true): Promise<string[]> => declareMirrorLabels(ctx, p, workspaceId, home, m, { tickets, nests });
