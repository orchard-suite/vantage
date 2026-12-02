/**
 * Reorganizing a library at any size, in one act (VAN-3045). A plan names
 * many things, each to a new place: a record to a new number, category,
 * or registry; a document to a new workspace, slug, or both. A dry run
 * reports every move, every source it rewrites, and every source the
 * mover cannot write. Applied, it moves every thing, rewrites every link
 * the index knows once per source (a document that cites ten moved
 * records saves one version), keeps each old address as an alias, writes
 * one audit entry for the act, and keeps the inverse plan, so the act
 * undoes by applying its inverse. Each thing it rewrote keeps its own new
 * version or revision. An agent may draft and dry-run a plan; a person
 * applies it and undoes it.
 *
 * The move of one record and the move of one document are plans of one
 * and share these moves: decisions/move.ts and documents/move.ts.
 */
import { z } from 'zod';
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { accessibleWorkspaces, requireDelete, requireWorkspace, requireWorkspaceById, type AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden, notFound } from '../http.ts';
import { documentById, documentBySlug, type DocumentRow } from '../documents/repo.ts';
import { moveDocument } from '../documents/move.ts';
import { inSession } from '../areas/area.ts';
import { workspaceScope } from '../decisions/owner.ts';
import { requireDecision, requireRegistry, recordUrl } from '../decisions/read.ts';
import { refOf, type PlacedRow } from '../decisions/repo.ts';
import { PrefixSchema } from '../decisions/types.ts';
import { whoOf } from '../decisions/write.ts';
import { citingSources, moveRecords, rewriteSource, targetNumber, type MovePlace } from '../decisions/move.ts';
import { fromRef, toRef, type Move } from '../decisions/rewrite.ts';
import { documentUrl } from '../decisions/backlinks.ts';
import { JOURNAL } from '../journal/store.ts';
import { addressHeld } from './things.ts';
import { resolve } from './resolve.ts';

export const StepSchema = z
  .object({
    thing: z.string().trim().min(1).max(300).describe('The thing, by any address it has had: a record (SHOP-2001) or a document (workspace/document), or x/<id>'),
    workspace: z.string().trim().min(1).max(64).optional().describe('For a document: the slug of the workspace it goes to'),
    slug: z.string().trim().min(1).max(80).optional().describe('For a document: the slug it takes'),
    registry: PrefixSchema.optional().describe('For a record: the registry it goes to'),
    number: z.number().int().min(1).max(9999).optional().describe('For a record: its exact new number'),
    category: z.number().int().min(0).max(9).optional().describe('For a record: its new category; it takes the next number there'),
  })
  .strict();
export type Step = z.output<typeof StepSchema>;

export const PlanSchema = z
  .object({
    steps: z.array(StepSchema).min(1).max(500),
    message: z.string().max(500).optional(),
    dryRun: z.boolean().optional(),
  })
  .strict();
export type PlanInput = z.input<typeof PlanSchema>;

/** One thing the plan moves. */
export interface PlannedMove {
  readonly id: string;
  readonly kind: 'record' | 'document';
  readonly from: string;
  readonly to: string;
  readonly url: string;
}

export interface ReorganizeReport {
  /** The act, to read or undo it; null on a dry run. */
  readonly id: string | null;
  readonly dryRun: boolean;
  readonly moves: readonly PlannedMove[];
  readonly rewritten: readonly MovePlace[];
  readonly cannot: readonly MovePlace[];
  /** Sources in workspaces the caller cannot open; each old address keeps them resolving. */
  readonly hidden: number;
  /** The plan that undoes this one. */
  readonly inverse: { readonly steps: readonly Step[] };
}

type RecordStep = { readonly kind: 'record'; readonly row: PlacedRow; readonly m: Move; readonly workspace: string };
type DocumentStep = { readonly kind: 'document'; readonly doc: DocumentRow; readonly from: AccessibleWorkspace; readonly to: AccessibleWorkspace; readonly slug: string };
type Planned = RecordStep | DocumentStep;

/** A document source and every text change it takes: record citations, and the slugs of documents its pages name. */
interface Source {
  place: MovePlace;
  readonly kind: 'document' | 'record';
  readonly id: string;
}

async function planStep(ctx: AppContext, p: Principal, s: Step, reserved: Map<string, Set<number>>, slugs: Set<string>): Promise<Planned> {
  const found = await resolve(ctx.db, p.orgId, s.thing);
  if (!found || found.thing.deleted_at) throw notFound(s.thing);
  if (found.thing.kind === 'record') {
    if (s.workspace !== undefined || s.slug !== undefined) throw badRequest(`${s.thing} is a record: move it with registry, number, or category`);
    if (s.registry === undefined && s.number === undefined && s.category === undefined) throw badRequest(`${s.thing}: name a registry, a number, or a category`);
    const { row, registry: from, workspace } = await requireDecision(ctx, p, found.address ?? s.thing, 'author');
    const { row: to, workspace: toWorkspace } = s.registry && s.registry !== from.prefix ? await requireRegistry(ctx, p, s.registry, 'author') : { row: from, workspace };
    // A move to another scope promotes the record (VAN-3073), and may wait on its new owner: it moves alone.
    if ((await workspaceScope(ctx.db, row.workspace_id)) !== (await workspaceScope(ctx.db, to.workspace_id))) throw badRequest(`${refOf(row)} would move to another scope, which promotes it; move it alone with vantage_decision_move`);
    const held = reserved.get(to.id) ?? new Set<number>();
    const number = await targetNumber(ctx.db, row, to, s, held);
    if (to.id === row.registry_id && number === row.number) throw badRequest(`${refOf(row)} is already there`);
    held.add(number);
    reserved.set(to.id, held);
    return { kind: 'record', row, workspace: toWorkspace, m: { fromRegistry: from.id, fromPrefix: from.prefix, fromNumber: row.number, toRegistry: to.id, toPrefix: to.prefix, toNumber: number } };
  }
  if (found.thing.kind === 'document') {
    if (s.registry !== undefined || s.number !== undefined || s.category !== undefined) throw badRequest(`${s.thing} is a document: move it with workspace, slug, or both`);
    if (s.workspace === undefined && s.slug === undefined) throw badRequest(`${s.thing}: name a workspace, a slug, or both`);
    const doc = await documentById(ctx.db, found.thing.id);
    if (!doc) throw notFound(s.thing);
    const from = await requireWorkspaceById(ctx.db, p, doc.workspace_id, 'author');
    requireDelete(p, from, doc.created_by);
    const to = s.workspace ? await requireWorkspace(ctx.db, p, s.workspace, 'author') : from;
    const slug = s.slug ?? doc.slug;
    if (slugOf(slug) !== slug || slug === JOURNAL) throw badRequest(`${slug} is not a slug a document can take`);
    if (to.id === doc.workspace_id && slug === doc.slug) throw badRequest(`${from.slug}/${doc.slug} is already there`);
    const key = `${to.id}/${slug}`;
    const there = await documentBySlug(ctx.db, to.id, slug);
    if (slugs.has(key) || (there && there.id !== doc.id)) throw new HttpError(409, `${to.slug}/${slug} is taken; pick another slug`);
    if (await addressHeld(ctx.db, p.orgId, 'document', to.id, slug, doc.id)) throw new HttpError(409, `${to.slug}/${slug} was another document's address, and an old address always finds the thing that had it; pick another slug`);
    slugs.add(key);
    return { kind: 'document', doc, from, to, slug };
  }
  throw badRequest(`${s.thing} is a ${found.thing.kind}; a plan moves records and documents`);
}

const fromOf = (s: Planned): string => (s.kind === 'record' ? fromRef(s.m) : `${s.from.slug}/${s.doc.slug}`);
const toOf = (s: Planned): string => (s.kind === 'record' ? toRef(s.m) : `${s.to.slug}/${s.slug}`);

/** The step that puts a moved thing back. */
function inverseOf(s: Planned): Step {
  if (s.kind === 'record') return { thing: toRef(s.m), registry: s.m.fromPrefix, number: s.m.fromNumber };
  return { thing: `${s.to.slug}/${s.slug}`, workspace: s.from.slug, slug: s.doc.slug };
}

/** The documents whose pages and decks name a document a plan renames in its own workspace, and those it moves away from, which cannot follow. */
async function namingSources(ctx: AppContext, p: Principal, steps: readonly DocumentStep[], into: Map<string, Source>, cannot: MovePlace[]): Promise<number> {
  let hidden = 0;
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w]));
  for (const s of steps) {
    const rows = await ctx.db.query<{ source_id: string; places: string[] }>("select source_id, array_agg(distinct place_id) as places from links where target_id = $1 and rel in ('box', 'link', 'figure') group by source_id", [s.doc.id]);
    for (const r of rows) {
      if (into.has(`d:${r.source_id}`) || steps.some((x) => x.doc.id === r.source_id)) continue;
      const src = await documentById(ctx.db, r.source_id);
      const ws = src ? open.get(src.workspace_id) : undefined;
      if (!src || !ws) {
        hidden++;
        continue;
      }
      const place: MovePlace = { kind: 'document', source: `${ws.slug}/${src.slug}`, title: src.name, url: documentUrl(ws.slug, src.slug), places: r.places };
      // A page names documents of its own workspace by slug: one that leaves the workspace cannot be named there.
      if (s.to.id !== s.from.id) cannot.push({ ...place, reason: `names ${s.from.slug}/${s.doc.slug}, which moves to ${s.to.slug}; a page names only documents of its own workspace` });
      else if (ws.role !== 'author') cannot.push({ ...place, reason: `you can read ${ws.slug} but not write it` });
      else into.set(`d:${src.id}`, { kind: 'document', id: src.id, place });
    }
  }
  return hidden;
}

export async function reorganize(ctx: AppContext, p: Principal, input: PlanInput): Promise<ReorganizeReport> {
  const parsed = PlanSchema.safeParse(input);
  if (!parsed.success) throw badRequest('invalid plan', { issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'plan'}: ${i.message}`) });
  const v = parsed.data;
  const dryRun = v.dryRun ?? false;
  if (!dryRun && isAgent(p)) throw forbidden('an agent drafts a reorganization and runs it with dryRun: true; a person applies it');
  const reserved = new Map<string, Set<number>>();
  const slugs = new Set<string>();
  const planned: Planned[] = [];
  const seen = new Set<string>();
  for (const s of v.steps) {
    const step = await planStep(ctx, p, s, reserved, slugs);
    const id = step.kind === 'record' ? step.row.id : step.doc.id;
    if (seen.has(id)) throw badRequest(`${s.thing} is in the plan twice; one step moves it once`);
    seen.add(id);
    planned.push(step);
  }
  const records = planned.filter((s): s is RecordStep => s.kind === 'record');
  const documents = planned.filter((s): s is DocumentStep => s.kind === 'document');
  // Every source the plan rewrites, once each, with every move it takes.
  const sources = new Map<string, Source>();
  const cannot: MovePlace[] = [];
  let hidden = 0;
  for (const r of records) {
    const c = await citingSources(ctx, p, r.row);
    hidden += c.hidden;
    cannot.push(...c.cannot.filter((x) => !cannot.some((y) => y.source === x.source)));
    for (const d of c.docs) sources.set(`d:${d.id}`, { kind: 'document', id: d.id, place: mergePlaces(sources.get(`d:${d.id}`)?.place, d.place) });
    for (const x of c.records) if (!seen.has(x.row.id)) sources.set(`r:${x.row.id}`, { kind: 'record', id: x.row.id, place: mergePlaces(sources.get(`r:${x.row.id}`)?.place, x.place) });
  }
  hidden += await namingSources(ctx, p, documents, sources, cannot);
  const moves = planned.map((s): PlannedMove => ({ id: s.kind === 'record' ? s.row.id : s.doc.id, kind: s.kind, from: fromOf(s), to: toOf(s), url: s.kind === 'record' ? recordUrl(s.workspace, toRef(s.m)) : documentUrl(s.to.slug, s.slug) }));
  const inverse = { steps: [...planned].reverse().map(inverseOf) };
  ctx.log.info('reorganize.plan', { steps: planned.length, records: records.length, documents: documents.length, sources: sources.size, cannot: cannot.length, hidden, dryRun });
  if (dryRun) return { id: null, dryRun, moves, rewritten: [...sources.values()].map((s) => s.place), cannot, hidden, inverse };

  const message = v.message ?? `reorganized ${planned.length} thing${planned.length === 1 ? '' : 's'}`;
  const who = whoOf(p);
  for (const d of documents) await moveDocument(ctx, { orgId: p.orgId, userId: p.userId, who, surface: p.surface, inSession: inSession(p), quiet: true }, d.doc, { workspace: d.to, slug: d.slug });
  const renames = documents.filter((d) => d.to.id === d.from.id && d.slug !== d.doc.slug).map((d) => ({ from: d.doc.slug, to: d.slug }));
  const rewritten: MovePlace[] = [];
  const recordSources = [...sources.values()].filter((s) => s.kind === 'record');
  rewritten.push(...(await moveRecords(ctx, p, records.map((r) => ({ row: r.row, m: r.m })), recordSources.map((s) => s.id), message)).map((id) => recordSources.find((s) => s.id === id)!.place));
  for (const s of sources.values()) {
    if (s.kind !== 'document') continue;
    try {
      const why = await rewriteSource(ctx, p, s.id, records.map((r) => r.m), renames, message);
      if (why) cannot.push({ ...s.place, reason: why });
      else rewritten.push(s.place);
    } catch (err) {
      cannot.push({ ...s.place, reason: (err as Error).message });
    }
  }
  const id = randomId();
  const report = { id, dryRun, moves, rewritten, cannot, hidden, inverse };
  await ctx.db.transaction(async (tx) => {
    await tx.query('insert into reorganizations (id, org_id, by_user_id, message, plan, inverse, report) values ($1, $2, $3, $4, $5, $6, $7)', [id, p.orgId, p.userId, message, JSON.stringify({ steps: v.steps }), JSON.stringify(inverse), JSON.stringify(report)]);
    await audit(tx, ctx.log, { orgId: p.orgId, who, what: 'reorganize', surface: p.surface, target: `reorganization:${id}`, details: { message, moves: moves.map((m) => `${m.from} -> ${m.to}`), rewritten: rewritten.map((x) => x.source), cannot: cannot.map((x) => x.source), hidden } });
  });
  ctx.log.info('reorganize.applied', { id, moves: moves.length, rewritten: rewritten.length, cannot: cannot.length, hidden });
  return report;
}

/** A report as the lines a tool answers: each move, each rewrite, each source it could not write, and how to undo it. */
export function reorganizeText(r: ReorganizeReport): string {
  const head = r.dryRun ? `would move ${r.moves.length} thing${r.moves.length === 1 ? '' : 's'}; nothing changed (dryRun)` : `reorganization ${r.id} moved ${r.moves.length} thing${r.moves.length === 1 ? '' : 's'}; undo: vantage_move with undo: ${r.id}`;
  return [
    head,
    ...r.moves.map((m) => `  ${m.from} -> ${m.to}`),
    `${r.dryRun ? 'would rewrite' : 'rewrote'} ${r.rewritten.length} source${r.rewritten.length === 1 ? '' : 's'}${r.rewritten.length ? ':' : ''}`,
    ...r.rewritten.map((x) => `  ${x.source}: ${x.places.join(', ')}`),
    ...(r.cannot.length ? [`cannot rewrite ${r.cannot.length}; each old address still resolves:`, ...r.cannot.map((x) => `  ${x.source}: ${x.reason ?? ''}`)] : []),
    ...(r.hidden ? [`${r.hidden} source${r.hidden === 1 ? '' : 's'} where you cannot open; each old address keeps them resolving`] : []),
  ].join('\n');
}

function mergePlaces(a: MovePlace | undefined, b: MovePlace): MovePlace {
  return a ? { ...a, places: [...new Set([...a.places, ...b.places])] } : b;
}

export interface Reorganization {
  readonly id: string;
  readonly message: string;
  readonly by: string | null;
  readonly at: Date;
  readonly undone_by: string | null;
  readonly report: ReorganizeReport;
}

export async function readReorganization(ctx: AppContext, p: Principal, id: string): Promise<Reorganization> {
  const r = await maybe<Reorganization>(ctx.db, 'select r.id, r.message, coalesce(u.email, u.display_name) as by, r.created_at as at, r.undone_by, r.report from reorganizations r left join users u on u.id = r.by_user_id where r.org_id = $1 and r.id = $2', [p.orgId, id]);
  if (!r) throw notFound(`reorganization ${id}`);
  return r;
}

/** Undoes an act by applying its inverse, as a new act; the first one names it. A dry run says what the undo would do. */
export async function undoReorganization(ctx: AppContext, p: Principal, id: string, dryRun = false): Promise<ReorganizeReport> {
  const r = await readReorganization(ctx, p, id);
  if (r.undone_by) throw new HttpError(409, `reorganization ${id} was undone by ${r.undone_by}`);
  const out = await reorganize(ctx, p, { steps: [...r.report.inverse.steps], message: `undo ${id}: ${r.message}`.slice(0, 500), dryRun });
  if (out.id) await ctx.db.query('update reorganizations set undone_by = $3 where org_id = $1 and id = $2', [p.orgId, id, out.id]);
  return out;
}
