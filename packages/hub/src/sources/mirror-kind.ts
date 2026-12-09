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
 * writes that batch. A label the kind already declares stays as it is,
 * and nothing else of the kind changes: its lifecycle, roles, and parts
 * stay its owner's.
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
import type { Mapping } from '../tracking/import-map.ts';

/** What each field holds, by the name the mapping knows it by. */
export type FieldShapes = Readonly<Record<string, TicketValue['type']>>;

/** The shape of each field a mirror's tracker always reads. */
const SHAPES: FieldShapes = JIRA_FIELDS;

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

/** Adds the labels to the kind's own document, keeping the rest of its text as it was. */
async function declare(ctx: AppContext, p: Principal, kind: KindRow, labels: readonly KindLabel[]): Promise<void> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!doc || !head) throw new HttpError(409, `kind ${kind.address}'s document is gone`);
  const text = parseDocument(head.yaml);
  const block = text.get('kind');
  if (!isMap(block)) throw new HttpError(409, `kind ${kind.address}'s document has no kind block`);
  const have = block.get('labels');
  if (!isSeq(have)) block.set('labels', text.createNode([]));
  for (const l of labels) text.addIn(['kind', 'labels'], text.createNode(l, { flow: true }));
  const r = await saveDocument(ctx, {
    orgId: kind.org_id,
    workspaceId: kind.workspace_id,
    documentId: doc.id,
    yaml: text.toString(),
    expectedVersionId: head.id,
    message: `labels the mirror's mapping fills: ${labels.map((l) => l.name).join(', ')}`,
    authorUserId: p.userId.startsWith('connector:') ? null : p.userId,
    writer: p,
    who: p.userId,
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, `kind ${kind.address} changed while the mirror declared its labels; put the mirror again`);
}

/**
 * Declares on each kind the mapping places tickets into the labels it fills
 * and the kind lacks; answers what it declared, as `SHOP: tags (text)`.
 * `seen` types the fields only a run's tickets show the shape of.
 */
export async function declareMirrorLabels(ctx: AppContext, p: Principal, workspaceId: string, home: KindRow, m: Mapping, seen: FieldShapes = {}): Promise<string[]> {
  const wanted = mappedLabels(m, seen);
  const lines: string[] = [];
  for (const kind of await placedKinds(ctx, workspaceId, home, m)) {
    const missing = wanted.filter((l) => !kind.definition.labels.some((x) => x.name === l.name));
    if (!missing.length) continue;
    await declare(ctx, p, kind, missing);
    lines.push(`${kind.address}: ${missing.map((l) => `${l.name} (${l.type})`).join(', ')}`);
  }
  return lines;
}

/**
 * Declares the labels of fields whose shape only these tickets show (a
 * custom field), as a mirror writes them; nothing, and no read, when the
 * mapping names no such field these tickets carry.
 */
export async function declareSeenLabels(ctx: AppContext, p: Principal, workspaceId: string, home: KindRow, m: Mapping, tickets: readonly Ticket[]): Promise<string[]> {
  const seen = shapesOf(tickets);
  const late = Object.entries(m.labels).some(([field, map]) => map && !('scope' in map) && !('section' in map) && !(field in SHAPES) && field in seen);
  return late ? declareMirrorLabels(ctx, p, workspaceId, home, m, seen) : [];
}
