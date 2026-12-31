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
 * applies it and undoes it, or an agent of a person who granted their
 * agents that act once (VAN-2041).
 *
 * The move of one record and the move of one document are plans of one
 * and share these moves: decisions/move.ts and documents/move.ts.
 *
 * A plan also files documents into folders, and makes, renames, moves, and
 * drops folders (documents/folder-moves.ts). Those change no address and
 * rewrite no link, so a plan of only those is an author's edit an agent
 * applies too. Folder moves and makes run first, then documents and
 * records, then drops, so a document's folder is named as the plan leaves
 * the folders, and a folder the plan empties can go in the same act.
 */
import { z } from 'zod';
import { slug as slugOf } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { accessibleWorkspaces, requireDelete, requireWorkspace, requireWorkspaceById, type AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { agentAct, usedGrant } from '../grants/write.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden, notFound } from '../http.ts';
import { documentById, documentBySlug, type DocumentRow } from '../documents/repo.ts';
import { moveDocument } from '../documents/move.ts';
import { auditCrossing, crossing, inSession, type AreaCrossing } from '../areas/area.ts';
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
import { documentHidden } from '../access/narrowing.ts';
import { FolderModel, folderLabel, folderNames } from '../documents/folder-moves.ts';
import { folderTemplateNamed } from '../documents/folder-template.ts';
import { FOLDER_SEP, fileDocument } from '../documents/folders.ts';
import { documentKey, folderKey, idOf, isFolder, type TreeKey } from '../documents/tree-model.ts';
import { placesBefore, planOrder, writeOrder, type Filed, type Ordering, type PlacedOrdering, type PutBack } from './reorganize-order.ts';
import { resolve } from './resolve.ts';

export const StepSchema = z
  .object({
    thing: z.string().trim().min(1).max(300).describe('The thing, by any address it has had: a record (SHOP-2001) or a document (workspace/document), or x/<id>; for a folder step, the space'),
    workspace: z.string().trim().min(1).max(64).optional().describe('For a document: the slug of the space it goes to'),
    slug: z.string().trim().min(1).max(80).optional().describe('For a document: the slug it takes'),
    registry: PrefixSchema.optional().describe('For a record: the registry it goes to'),
    number: z.number().int().min(1).max(9999).optional().describe('For a record: its exact new number'),
    category: z.number().int().min(0).max(9).optional().describe('For a record: its new category; it takes the next number there'),
    folder: z.string().trim().max(800).optional().describe('For a document: the folder it goes in, by its names from the top split by /, made when missing; empty for the top. For a folder step: where the folder goes, its own name last'),
    from: z.string().trim().min(1).max(800).optional().describe('A folder step: the folder that moves, by its path or x/<id>, in the space thing names'),
    template: z.string().trim().max(200).optional().describe('A folder step: the page template its pages take their fields from and a new page starts from (meeting-notes, shop/release-note); empty for none of its own'),
    drop: z.boolean().optional().describe('With from: remove the folder, which must be empty as the plan leaves it'),
    before: z.string().trim().max(200).optional().describe('What it goes just before, among what sits beside it: the slug of a document, the name of a folder, or x/<id>; empty for last. Alone, it only sets the order'),
    as: z.string().trim().min(1).max(30).optional().describe("Into an area of a space: what the thing is, one of the kinds the area's definition holds (VAN-2040)"),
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
  readonly kind: 'record' | 'document' | 'folder';
  readonly from: string;
  readonly to: string;
  readonly url: string;
}

export interface ReorganizeReport {
  /** The act, to read or undo it; null on a dry run, and when every thing was already in place. */
  readonly id: string | null;
  readonly dryRun: boolean;
  readonly moves: readonly PlannedMove[];
  readonly rewritten: readonly MovePlace[];
  readonly cannot: readonly MovePlace[];
  /** Sources in workspaces the caller cannot open; each old address keeps them resolving. */
  readonly hidden: number;
  /** The plan that undoes this one. */
  readonly inverse: { readonly steps: readonly Step[] };
  /** Things the plan named that were already where it puts them: left as they are, and no fault. */
  readonly already?: readonly string[];
}

type RecordStep = { readonly kind: 'record'; readonly row: PlacedRow; readonly m: Move; readonly workspace: string; readonly exit: AreaCrossing | undefined };
/** Where a document's folder goes: by model id in the target workspace's model, with the names before and after. */
type Filing = { readonly model: FolderModel; readonly at: string | null; readonly before: readonly string[]; readonly after: readonly string[] };
type DocumentStep = { readonly kind: 'document'; readonly doc: DocumentRow; readonly from: AccessibleWorkspace; readonly to: AccessibleWorkspace; readonly slug: string; readonly filing: Filing | null; readonly as: string | undefined };
/** A folder made, moved, or dropped: `before` and `after` its names, empty for none. */
type FolderStep = { readonly kind: 'folder'; readonly act: 'make' | 'move' | 'drop'; readonly model: FolderModel; readonly ws: AccessibleWorkspace; readonly id: string; readonly before: readonly string[]; readonly after: readonly string[]; readonly back: readonly string[]; /** The page template the step gives it, and the one it had. */ readonly template?: { readonly to: string | null; readonly was: string | null } };
type Planned = RecordStep | DocumentStep | FolderStep;
/** A step whose thing is already where the plan puts it: nothing to do, and the rest of the plan goes on. */
type Already = { readonly kind: 'already'; readonly name: string };

/** The folder models of the workspaces a plan touches, each loaded once. */
type Models = Map<string, FolderModel>;
async function modelOf(ctx: AppContext, p: Principal, models: Models, ws: { readonly id: string; readonly slug: string }): Promise<FolderModel> {
  const had = models.get(ws.id);
  if (had) return had;
  const m = await FolderModel.load(ctx.db, p, ws);
  models.set(ws.id, m);
  return m;
}

/** A folder step: make (no from), move (from and folder), or drop (from and drop). */
async function planFolder(ctx: AppContext, p: Principal, s: Step, models: Models): Promise<FolderStep> {
  if (s.workspace !== undefined || s.slug !== undefined || s.registry !== undefined || s.number !== undefined || s.category !== undefined) throw badRequest(`a folder step names its space (thing), the folder (from), and where it goes (folder) or drop`);
  const ws = await requireWorkspace(ctx.db, p, s.thing, 'author');
  const model = await modelOf(ctx, p, models, ws);
  const ref = s.template === undefined ? undefined : await folderTemplateNamed(ctx, p.orgId, ws, s.template);
  const given = (id: string): Pick<FolderStep, 'template'> => (ref === undefined ? {} : { template: { to: ref, was: model.setTemplate(id, ref) } });
  if (s.from === undefined) {
    const after = folderNames(s.folder ?? '');
    const id = model.make(after);
    return { kind: 'folder', act: 'make', model, ws, id, before: [], after: model.namesOf(id), back: [], ...given(id) };
  }
  const id = model.locate(s.from);
  const before = model.namesOf(id);
  const back = model.namesBefore(id);
  if (s.drop) {
    if (s.folder !== undefined || ref !== undefined) throw badRequest(`${s.from}: a folder is dropped or changed, not both`);
    model.drop(id);
    const was = model.templateOf(id);
    return { kind: 'folder', act: 'drop', model, ws, id, before, after: [], back, ...(was ? { template: { to: null, was } } : {}) };
  }
  if (s.folder === undefined && ref === undefined) throw badRequest(`${s.from}: name where it goes (folder), its page template (template), or drop it (drop: true)`);
  if (s.folder !== undefined) model.move(id, folderNames(s.folder));
  return { kind: 'folder', act: 'move', model, ws, id, before, after: model.namesOf(id), back, ...given(id) };
}

/** A step whose thing is a workspace, not a record or a document, works on its folders. */
const folderStep = (s: Step): boolean => s.from !== undefined || (!s.thing.includes('/') && !/^[A-Z][A-Z0-9]*-\d+$/.test(s.thing));

/** The phase a step runs in: folders made and moved, then documents and records, then folders dropped. */
const phaseOf = (s: Step): number => (!folderStep(s) ? 1 : s.drop ? 2 : 0);

/** Whether a step only sets an order: it names no new place, only what its thing goes before. */
const onlyOrders = (s: Step): boolean => s.before !== undefined && s.folder === undefined && s.workspace === undefined && s.slug === undefined && s.template === undefined && !s.drop;

/** The thing a step puts in order, and its space: the one its move planned, or for a step that only orders, the one it names. */
async function orderingOf(ctx: AppContext, p: Principal, s: Step, step: Planned | undefined, models: Models): Promise<Ordering> {
  const before = s.before!;
  if (step?.kind === 'folder') return { workspace: step.ws, thing: folderKey(step.id), name: folderLabel(step.after), before };
  if (step?.kind === 'document') return { workspace: step.to, thing: documentKey(step.doc.id), name: `${step.to.slug}/${step.slug}`, before };
  if (folderStep(s)) {
    if (s.from === undefined) throw badRequest(`${s.thing}: name the folder to put in order (from)`);
    const ws = await requireWorkspace(ctx.db, p, s.thing, 'author');
    const model = await modelOf(ctx, p, models, ws);
    const id = model.locate(s.from);
    return { workspace: ws, thing: folderKey(id), name: folderLabel(model.namesOf(id)), before };
  }
  const found = await resolve(ctx.db, p.orgId, s.thing);
  const doc = found?.thing.kind === 'document' && !found.thing.deleted_at ? await documentById(ctx.db, found.thing.id) : undefined;
  if (!doc || (await documentHidden(ctx.db, p, doc.id))) throw found && found.thing.kind !== 'document' ? badRequest(`${s.thing} is a ${found.thing.kind}; before orders documents and folders`) : notFound(s.thing);
  const ws = await requireWorkspaceById(ctx.db, p, doc.workspace_id, 'author');
  return { workspace: ws, thing: documentKey(doc.id), name: `${ws.slug}/${doc.slug}`, before };
}

/** Where the plan files each document it moves, for the order of what sits beside it. */
const filedBy = (documents: readonly DocumentStep[]): Filed => new Map(documents.map((d) => [documentKey(d.doc.id), { workspaceId: d.to.id, parent: d.filing ? d.filing.at : d.to.id === d.from.id ? d.doc.folder_id : null, slug: d.slug }]));

/** The step that puts a thing back in its old order. */
const putBack = (b: PutBack): Step => (isFolder(b.thing) ? { thing: b.workspace, from: `x/${idOf(b.thing)}`, before: b.before } : { thing: `x/${idOf(b.thing)}`, before: b.before });

/** A document source and every text change it takes: record citations, and the slugs of documents its pages name. */
interface Source {
  place: MovePlace;
  readonly kind: 'document' | 'record';
  readonly id: string;
}

async function planStep(ctx: AppContext, p: Principal, s: Step, reserved: Map<string, Set<number>>, slugs: Set<string>, models: Models, why: string | undefined): Promise<Planned | Already> {
  if (phaseOf(s) !== 1) return planFolder(ctx, p, s, models);
  if (s.from !== undefined || s.drop !== undefined || s.template !== undefined) throw badRequest(`${s.thing}: from, template, and drop name a folder step, whose thing is a space`);
  const found = await resolve(ctx.db, p.orgId, s.thing);
  if (!found || found.thing.deleted_at) throw notFound(s.thing);
  if (found.thing.kind === 'record') {
    if (s.workspace !== undefined || s.slug !== undefined || s.folder !== undefined) throw badRequest(`${s.thing} is a record: move it with registry, number, or category`);
    if (s.registry === undefined && s.number === undefined && s.category === undefined) throw badRequest(`${s.thing}: name a registry, a number, or a category`);
    const { row, registry: from, workspace } = await requireDecision(ctx, p, found.address ?? s.thing, 'author');
    const { row: to, workspace: toWorkspace } = s.registry && s.registry !== from.prefix ? await requireRegistry(ctx, p, s.registry, 'author') : { row: from, workspace };
    // A move to another scope promotes the record (VAN-3073), and may wait on its new owner: it moves alone.
    if ((await workspaceScope(ctx.db, row.workspace_id)) !== (await workspaceScope(ctx.db, to.workspace_id))) throw badRequest(`${refOf(row)} would move to another scope, which promotes it; move it alone with vantage_decision_move`);
    const held = reserved.get(to.id) ?? new Set<number>();
    const number = await targetNumber(ctx.db, row, to, s, held);
    if (to.id === row.registry_id && number === row.number) return { kind: 'already', name: refOf(row) };
    held.add(number);
    reserved.set(to.id, held);
    // A record that crosses into or out of an area passes the same check a move of it alone does (VAN-2033).
    const exit = await crossing(ctx.db, p.orgId, { userId: p.userId, inSession: inSession(p), why, as: s.as }, { label: refOf(row) }, row.workspace_id, to.workspace_id);
    return { kind: 'record', row, workspace: toWorkspace, exit, m: { fromRegistry: from.id, fromPrefix: from.prefix, fromNumber: row.number, toRegistry: to.id, toPrefix: to.prefix, toNumber: number } };
  }
  if (found.thing.kind === 'document') {
    if (s.registry !== undefined || s.number !== undefined || s.category !== undefined) throw badRequest(`${s.thing} is a document: move it with space, slug, or both`);
    if (s.workspace === undefined && s.slug === undefined && s.folder === undefined) throw badRequest(`${s.thing}: name a space, a slug, a folder, or more than one`);
    const doc = await documentById(ctx.db, found.thing.id);
    if (!doc || (await documentHidden(ctx.db, p, doc.id))) throw notFound(s.thing);
    const from = await requireWorkspaceById(ctx.db, p, doc.workspace_id, 'author');
    requireDelete(p, from, doc.created_by);
    const to = s.workspace ? await requireWorkspace(ctx.db, p, s.workspace, 'author') : from;
    // Judged before anything moves, so a refused document stops the whole plan; the move itself keeps the audit.
    await crossing(ctx.db, p.orgId, { userId: p.userId, inSession: inSession(p), why, as: s.as }, { label: `${from.slug}/${doc.slug}`, document: doc.id }, from.id, to.id);
    const slug = s.slug ?? doc.slug;
    if (slugOf(slug) !== slug || slug === JOURNAL) throw badRequest(`${slug} is not a slug a document can take`);
    // A document that changes workspace lands at its top, unless the step names a folder there.
    const across = to.id !== doc.workspace_id;
    const source = await modelOf(ctx, p, models, from);
    if (!source.shows(doc.folder_id)) throw notFound(s.thing);
    let filing: Filing | null = null;
    // A document that leaves a folder for another workspace is filed too, so undo puts it back in that folder.
    if (s.folder !== undefined || (across && doc.folder_id !== null)) {
      const model = await modelOf(ctx, p, models, to);
      const names = folderNames(s.folder ?? '');
      const now = across ? null : doc.folder_id;
      const same = !across && model.find(names) === now;
      if (!same) {
        const before = across ? source.namesOf(doc.folder_id) : model.namesOf(now);
        const at = model.file(now, names);
        if (across && doc.folder_id !== null) source.file(doc.folder_id, []);
        filing = { model, at, before, after: model.namesOf(at) };
      }
    }
    if (!across && slug === doc.slug && !filing) return { kind: 'already', name: `${from.slug}/${doc.slug}` };
    if (!across && slug === doc.slug) {
      slugs.add(`${to.id}/${slug}`);
      return { kind: 'document', doc, from, to, slug, filing, as: s.as };
    }
    const key = `${to.id}/${slug}`;
    const there = await documentBySlug(ctx.db, to.id, slug);
    if (slugs.has(key) || (there && there.id !== doc.id)) throw new HttpError(409, `${to.slug}/${slug} is taken; pick another slug`);
    if (await addressHeld(ctx.db, p.orgId, 'document', to.id, slug, doc.id)) throw new HttpError(409, `${to.slug}/${slug} was another document's address, and an old address always finds the thing that had it; pick another slug`);
    slugs.add(key);
    return { kind: 'document', doc, from, to, slug, filing, as: s.as };
  }
  throw badRequest(`${s.thing} is a ${found.thing.kind}; a plan moves records and documents`);
}

const inFolder = (names: readonly string[]): string => ` in ${folderLabel(names)}`;
const pathOf = (names: readonly string[]): string => names.join(FOLDER_SEP);
const changesAddress = (s: Planned): boolean => s.kind === 'record' || (s.kind === 'document' && (s.to.id !== s.from.id || s.slug !== s.doc.slug));

function fromOf(s: Planned): string {
  if (s.kind === 'record') return fromRef(s.m);
  if (s.kind === 'folder') return s.act === 'make' ? `${s.ws.slug} new folder` : `${s.ws.slug} folder ${folderLabel(s.before)}`;
  return `${s.from.slug}/${s.doc.slug}${s.filing ? inFolder(s.filing.before) : ''}`;
}

function toOf(s: Planned): string {
  if (s.kind === 'record') return toRef(s.m);
  if (s.kind === 'folder') return s.act === 'drop' ? 'dropped' : `${s.ws.slug} folder ${folderLabel(s.after)}${s.template ? (s.template.to ? `, its pages from ${s.template.to}` : ', with no page template of its own') : ''}`;
  return `${s.to.slug}/${s.slug}${s.filing ? inFolder(s.filing.after) : ''}`;
}

/** The steps that put a moved thing back; a folder the plan made is dropped by the steps every model adds at the end. */
function inverseOf(s: Planned, real: (id: string) => string, models: Models): Step[] {
  if (s.kind === 'record') return [{ thing: toRef(s.m), registry: s.m.fromPrefix, number: s.m.fromNumber }];
  if (s.kind === 'folder') {
    if (s.act === 'make') return [];
    const template = s.template ? { template: s.template.was ?? '' } : {};
    if (s.act === 'drop') return [{ thing: s.ws.slug, folder: pathOf(s.before), ...template }];
    return [{ thing: s.ws.slug, from: `x/${real(s.id)}`, ...(pathOf(s.before) !== pathOf(s.after) || !s.template ? { folder: pathOf(s.before) } : {}), ...template }];
  }
  const moved = s.to.id !== s.from.id || s.slug !== s.doc.slug;
  const back = s.filing ? { folder: pathOf(models.get(s.from.id)!.namesBefore(s.doc.folder_id)) } : {};
  return [{ thing: `${s.to.slug}/${s.slug}`, ...(moved ? { workspace: s.from.slug, slug: s.doc.slug } : {}), ...back }];
}

/** The plan that undoes one: its steps backwards, then a drop of each folder it made, the deepest first. */
function inverseSteps(planned: readonly Planned[], models: Models, ids: ReadonlyMap<string, string>, back: readonly PutBack[]): Step[] {
  const real = (id: string): string => ids.get(id) ?? id;
  const drops = [...models.values()].flatMap((m) => m.freshIds().map((id): Step => ({ thing: m.workspaceSlug, from: `x/${real(id)}`, drop: true })));
  return [...[...planned].reverse().flatMap((s) => inverseOf(s, real, models)), ...back.map(putBack), ...drops];
}

/** The documents whose pages and decks name a document a plan renames in its own workspace, and those it moves away from, which cannot follow. */
async function namingSources(ctx: AppContext, p: Principal, steps: readonly DocumentStep[], into: Map<string, Source>, cannot: MovePlace[]): Promise<number> {
  let hidden = 0;
  const open = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w]));
  for (const s of steps) {
    const rows = await ctx.db.query<{ source_id: string; places: string[] }>("select source_id, array_agg(distinct place_id) as places from links where target_id = $1 and rel in ('box', 'link', 'figure') and ($2 or written_as not like 'path:%') group by source_id", [s.doc.id, s.to.id !== s.from.id]);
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
      if (s.to.id !== s.from.id) cannot.push({ ...place, reason: `names ${s.from.slug}/${s.doc.slug}, which moves to ${s.to.slug}; a page names only documents of its own space` });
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
  const reserved = new Map<string, Set<number>>();
  const slugs = new Set<string>();
  const models: Models = new Map();
  const planned: Planned[] = [];
  const seen = new Set<string>();
  const already: string[] = [];
  // Folders made and moved first, then documents and records, then folders dropped; each phase keeps the plan's order.
  const ordered = v.steps.map((s, i) => ({ s, i })).sort((a, b) => phaseOf(a.s) - phaseOf(b.s) || a.i - b.i);
  // What a step that only orders names is found as it stands, before a folder of the plan moves.
  const orderings = new Map<number, Ordering>();
  for (const { s, i } of ordered) if (onlyOrders(s)) orderings.set(i, await orderingOf(ctx, p, s, undefined, models));
  for (const { s: whole, i } of ordered) {
    if (orderings.has(i)) continue;
    const { before, ...s } = whole;
    if (before !== undefined && s.drop) throw badRequest(`${s.from}: a folder that is dropped has no place`);
    const step = await planStep(ctx, p, s, reserved, slugs, models, v.message);
    if (before !== undefined) orderings.set(i, await orderingOf(ctx, p, whole, step.kind === 'already' ? undefined : step, models));
    if (step.kind === 'already') {
      if (before === undefined) already.push(step.name);
      continue;
    }
    const id = step.kind === 'record' ? step.row.id : step.kind === 'folder' ? step.id : step.doc.id;
    if (seen.has(id)) throw badRequest(`${s.from ?? s.thing} is in the plan twice; one step moves it once`);
    seen.add(id);
    planned.push(step);
  }
  const there = already.length ? { already } : {};
  // Nothing left to move: every thing the plan named is where it puts it. That is an answer, never a fault.
  if (!planned.length && !orderings.size) return { id: null, dryRun, moves: [], rewritten: [], cannot: [], hidden: 0, inverse: { steps: [] }, ...there };
  // A plan that changes an address waits for a person, or their grant (VAN-3045); one that only files and moves folders is an author's edit.
  const grant = !dryRun && isAgent(p) && planned.some(changesAddress)
    ? await agentAct(ctx, p, 'reorganize', 'an agent drafts a reorganization that changes an address and runs it with dryRun: true; a person applies it. A plan that only files documents and moves folders an agent applies')
    : null;
  const records = planned.filter((s): s is RecordStep => s.kind === 'record');
  const documents = planned.filter((s): s is DocumentStep => s.kind === 'document');
  const orders: readonly PlacedOrdering[] = await planOrder(ctx, [...orderings].sort((a, b) => a[0] - b[0]).map(([, o]) => o), (ws) => modelOf(ctx, p, models, ws), filedBy(documents));
  const back = await placesBefore(
    ctx,
    [
      ...planned.flatMap((s) => (s.kind === 'document' && (s.filing || s.to.id !== s.from.id) ? [{ workspace: s.from, thing: documentKey(s.doc.id), ordered: false }] : s.kind === 'folder' && s.act !== 'make' ? [{ workspace: s.ws, thing: folderKey(s.id), ordered: false }] : [])),
      ...orders.map((o) => ({ workspace: o.workspace, thing: o.thing, ordered: true })),
    ],
    new Set<TreeKey>(planned.flatMap((s) => (s.kind === 'folder' && s.act === 'drop' ? [folderKey(s.id)] : []))),
  );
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
  const placed = (o: PlacedOrdering, ids: ReadonlyMap<string, string>): PlannedMove => {
    const id = ids.get(idOf(o.thing)) ?? idOf(o.thing);
    return { id, kind: isFolder(o.thing) ? 'folder' : 'document', from: o.name, to: o.next === null ? 'last beside its neighbours' : `just before ${o.before}`, url: isFolder(o.thing) ? `/library?space=${encodeURIComponent(o.workspace.slug)}&folder=${encodeURIComponent(id)}` : `/x/${encodeURIComponent(id)}` };
  };
  const movesOf = (ids: ReadonlyMap<string, string>): PlannedMove[] => [
    ...planned.map((s): PlannedMove => {
      if (s.kind === 'folder') return { id: ids.get(s.id) ?? s.id, kind: 'folder', from: fromOf(s), to: toOf(s), url: `/library?space=${encodeURIComponent(s.ws.slug)}${s.act === 'drop' ? '' : `&folder=${encodeURIComponent(ids.get(s.id) ?? s.id)}`}` };
      return { id: s.kind === 'record' ? s.row.id : s.doc.id, kind: s.kind, from: fromOf(s), to: toOf(s), url: s.kind === 'record' ? recordUrl(s.workspace, toRef(s.m)) : documentUrl(s.to.slug, s.slug) };
    }),
    ...orders.map((o) => placed(o, ids)),
  ];
  const folders = planned.filter((s): s is FolderStep => s.kind === 'folder');
  ctx.log.info('reorganize.plan', { steps: planned.length, orders: orders.length, records: records.length, documents: documents.length, folders: folders.length, filed: documents.filter((d) => d.filing).length, sources: sources.size, cannot: cannot.length, hidden, dryRun });
  if (dryRun) return { id: null, dryRun, moves: movesOf(new Map()), rewritten: [...sources.values()].map((s) => s.place), cannot, hidden, inverse: { steps: inverseSteps(planned, models, new Map(), back) }, ...there };

  const message = v.message ?? `reorganized ${v.steps.length} thing${v.steps.length === 1 ? '' : 's'}`;
  const who = whoOf(p);
  // Folders first, in one transaction per workspace, so a document filed into a new one finds it.
  const ids = new Map<string, string>();
  for (const m of models.values()) for (const [k, id] of await ctx.db.transaction((tx) => m.write(tx, { orgId: p.orgId, who, surface: p.surface }, ctx.log))) ids.set(k, id);
  for (const d of documents) if (d.to.id !== d.from.id || d.slug !== d.doc.slug) await moveDocument(ctx, { orgId: p.orgId, userId: p.userId, who, surface: p.surface, inSession: inSession(p), quiet: true, why: v.message, as: d.as }, d.doc, { workspace: d.to, slug: d.slug });
  for (const d of documents) if (d.filing) await fileDocument(ctx.db, d.doc.id, d.filing.at === null ? null : (ids.get(d.filing.at) ?? d.filing.at));
  await writeOrder(ctx, orders, (id) => ids.get(id) ?? id);
  const moves = movesOf(ids);
  const inverse = { steps: inverseSteps(planned, models, ids, back) };
  const renames = documents.filter((d) => d.to.id === d.from.id && d.slug !== d.doc.slug).map((d) => ({ from: d.doc.slug, to: d.slug }));
  const rewritten: MovePlace[] = [];
  const recordSources = [...sources.values()].filter((s) => s.kind === 'record');
  rewritten.push(...(await moveRecords(ctx, p, records.map((r) => ({ row: r.row, m: r.m })), recordSources.map((s) => s.id), message)).map((id) => recordSources.find((s) => s.id === id)!.place));
  for (const r of records) {
    await auditCrossing(ctx.db, ctx.log, { orgId: p.orgId, who, surface: p.surface }, r.exit, r.workspace);
  }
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
  const report = { id, dryRun, moves, rewritten, cannot, hidden, inverse, ...there };
  await ctx.db.transaction(async (tx) => {
    await tx.query('insert into reorganizations (id, org_id, by_user_id, message, plan, inverse, report) values ($1, $2, $3, $4, $5, $6, $7)', [id, p.orgId, p.userId, message, JSON.stringify({ steps: v.steps }), JSON.stringify(inverse), JSON.stringify(report)]);
    await audit(tx, ctx.log, { orgId: p.orgId, who, what: 'reorganize', surface: p.surface, target: `reorganization:${id}`, details: { message, moves: moves.map((m) => `${m.from} -> ${m.to}`), rewritten: rewritten.map((x) => x.source), cannot: cannot.map((x) => x.source), hidden } });
  });
  await usedGrant(ctx, p, grant, `applied reorganization ${id}: ${message}`);
  ctx.log.info('reorganize.applied', { id, moves: moves.length, rewritten: rewritten.length, cannot: cannot.length, hidden });
  return report;
}

/** A report as the lines a tool answers: each move, each rewrite, each source it could not write, and how to undo it. */
export function reorganizeText(r: ReorganizeReport): string {
  const there = r.already?.length ? [`already in place, left as ${r.already.length === 1 ? 'it is' : 'they are'}:`, ...r.already.map((a) => `  ${a}`)] : [];
  if (!r.moves.length && there.length) return ['nothing to move: every thing named is already where the plan puts it', ...there].join('\n');
  const head = r.dryRun ? `would move ${r.moves.length} thing${r.moves.length === 1 ? '' : 's'}; nothing changed (dryRun)` : `reorganization ${r.id} moved ${r.moves.length} thing${r.moves.length === 1 ? '' : 's'}; undo: vantage_move with undo: ${r.id}`;
  return [
    head,
    ...r.moves.map((m) => `  ${m.from} -> ${m.to}`),
    ...there,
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
