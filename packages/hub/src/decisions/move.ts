/**
 * Moving a record: a new number in its registry, a new category, or a new
 * registry. The record keeps its id; its old citation becomes an alias
 * that still resolves, and no other record ever takes the number. Every
 * citation the index knows of is rewritten to the new one, as a new
 * version of each document and a revision of each record, by the caller.
 * A source the caller cannot write keeps resolving through the alias and
 * is reported, never a reason to fail. A dry run reports the same and
 * writes nothing.
 *
 * A move to a registry in another scope is a promotion (VAN-3073): the
 * record takes that scope's owner. A proposed record moves at once; an
 * accepted one stands where it is until its new owner accepts the move.
 * Into a scope whose steward resolves to nobody, only an admin promotes
 * (VAN-3100).
 */
import { z } from 'zod';
import { formatNumber } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { accessibleWorkspaces, type WorkspaceRow } from '../authz.ts';
import { auditCrossing, inSession, mayGo, type AreaCrossing } from '../areas/area.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { stewardOf } from '../tracking/owner.ts';
import { isAgent } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { personNamed, recordPeople, scopeOwner, workspaceScope } from './owner.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument, type SaveResult } from '../documents/save.ts';
import { incomingFiles } from '../documents/pages.ts';
import { categoryName, categoryOf, nextNumber, numberProblem, schemeText } from './numbering.ts';
import { fieldsOf, aliasesOf, lockRegistry, moveRow, placedById, placedByIds, refOf, setPromotion, takenNumbers, updateDecisionRow, type PlacedRow, type RegistryRow } from './repo.ts';
import { present, recordUrl, requireDecision, requireRegistry } from './read.ts';
import type { Decision } from './types.ts';
import { remember, whoOf } from './write.ts';
import { documentUrl } from './backlinks.ts';
import { pageBytes } from './citations.ts';
import { fromRef, rewriteDocumentText, rewriteRecordText, toRef, type Move, type Writer } from './rewrite.ts';
import { PrefixSchema } from './types.ts';
import { overrides } from '../roles.ts';

export const MoveSchema = z
  .object({
    registry: PrefixSchema.optional().describe('The registry to move the record to; its own when absent'),
    number: z.number().int().min(1).max(9999).optional().describe('The exact new number; it must be free in the registry'),
    category: z.number().int().min(0).max(9).optional().describe('The new category; the record takes the next number there'),
    owner: z.string().trim().min(1).max(120).optional().describe("The person who owns it after the move, by email; on a move to another scope, that scope's steward when absent (VAN-3073)"),
    dryRun: z.boolean().optional(),
    message: z.string().max(500).optional(),
    as: z.string().trim().min(1).max(30).optional().describe("A move into an area of a space: what the record is, one of the kinds the area's definition holds (VAN-2040)"),
  })
  .strict()
  .refine((m) => m.registry !== undefined || m.number !== undefined || m.category !== undefined, 'name a registry, a number, or a category');
export type MoveInput = z.input<typeof MoveSchema>;

/** One source the move rewrites, or cannot. */
export interface MovePlace {
  readonly kind: 'document' | 'record';
  /** workspace/document, or the record's citation. */
  readonly source: string;
  readonly title: string;
  readonly url: string;
  /** The boxes and pages, or the parts of the record, that cite it. */
  readonly places: readonly string[];
  /** Why it was not rewritten; absent on a rewrite. */
  readonly reason?: string;
}

export interface MoveReport {
  readonly dryRun: boolean;
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly url: string;
  readonly rewritten: readonly MovePlace[];
  readonly cannot: readonly MovePlace[];
  /** Sources that cite the record in workspaces or registries the caller cannot open; the alias keeps them resolving. */
  readonly hidden: number;
  /** Sources that cite it only by id (Related, a box's governs link, adr:<ULID>); they follow on their own. */
  readonly followed: number;
  /** The owner it has after the move. */
  readonly owner: string | null;
  /** True when the move goes to another scope with an accepted record: it waits on the new owner, and nothing moved yet. */
  readonly waits: boolean;
}

export interface Plan {
  readonly docs: { id: string; place: MovePlace }[];
  readonly records: { row: PlacedRow; place: MovePlace }[];
  readonly cannot: MovePlace[];
  readonly hidden: number;
  readonly followed: number;
}

/** The number the record takes, checked against everything the registry ever handed out but the record's own old numbers, and the numbers `reserved` by other moves of the same plan. */
export async function targetNumber(db: Db, row: PlacedRow, to: RegistryRow, input: { readonly number?: number | undefined; readonly category?: number | undefined }, reserved: ReadonlySet<number> = new Set()): Promise<number> {
  const own = new Set((await aliasesOf(db, [row.id])).filter((a) => a.registry_id === to.id).map((a) => a.number));
  if (to.id === row.registry_id) own.add(row.number);
  const taken = [...(await takenNumbers(db, to.id)).filter((n) => !own.has(n)), ...reserved];
  if (input.number !== undefined) {
    if (input.category !== undefined && categoryOf(input.number) !== input.category) throw badRequest(`${formatNumber(input.number)} is not in category ${input.category}; send the number or the category`);
    const problem = numberProblem(to.categories, input.number, taken);
    if (problem) throw badRequest(`${problem}; a number a record holds or held is never reused`);
    return input.number;
  }
  const category = input.category ?? row.category;
  if (categoryName(to.categories, category) === undefined) throw badRequest(`category ${category} is not in ${to.prefix}'s scheme (${schemeText(to.categories)}); name a category`);
  try {
    return nextNumber(to.categories, category, taken);
  } catch (err) {
    throw badRequest((err as Error).message);
  }
}

/** Every source that cites the record: the documents and records the caller may rewrite, those they cannot, and a count of the rest. */
export async function citingSources(ctx: AppContext, p: Principal, row: PlacedRow): Promise<Plan> {
  const rows = await ctx.db.query<{ document_id: string | null; source_decision_id: string | null; place_kind: string; place_id: string; cited_as: string }>(
    `select document_id, source_decision_id, place_kind, place_id, cited_as from (select case when source_kind = 'document' then source_id end as document_id, case when source_kind = 'record' then source_id end as source_decision_id, version_id, place_kind, place_id, written_as as cited_as, target_id as decision_id, org_id from links where rel = 'cites' and source_kind <> 'item') c where decision_id = $1 and (source_decision_id is null or source_decision_id <> $1)`,
    [row.id],
  );
  const machine = (r: { cited_as: string }): boolean => r.cited_as.toLowerCase().startsWith('adr:');
  const workspaces = new Map((await accessibleWorkspaces(ctx.db, p)).map((w) => [w.id, w]));
  const docs: Plan['docs'] = [];
  const records: Plan['records'] = [];
  const cannot: MovePlace[] = [];
  let hidden = 0;
  // Each document a link governs follows the record by id.
  let followed = Number((await ctx.db.query<{ n: string }>('select count(distinct document_id)::text as n from decision_links where decision_id = $1', [row.id]))[0]?.n ?? 0);
  const bySource = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.document_id ? `d:${r.document_id}` : `r:${r.source_decision_id}`;
    bySource.set(key, [...(bySource.get(key) ?? []), r]);
  }
  const sources = await placedByIds(ctx.db, p.orgId, [...new Set(rows.map((r) => r.source_decision_id).filter((x): x is string => !!x))]);
  for (const [key, mine] of bySource) {
    const texts = mine.filter((r) => !machine(r) && r.place_kind !== 'related');
    if (!texts.length) {
      followed++;
      continue;
    }
    const places = [...new Set(texts.map((r) => (r.place_kind === 'body' ? r.place_id : `${r.place_kind} ${r.place_id}`)))];
    if (key.startsWith('d:')) {
      const doc = await documentById(ctx.db, key.slice(2));
      const ws = doc ? workspaces.get(doc.workspace_id) : undefined;
      if (!doc || !ws) {
        hidden++;
        continue;
      }
      const place: MovePlace = { kind: 'document', source: `${ws.slug}/${doc.slug}`, title: doc.name, url: documentUrl(ws.slug, doc.slug), places };
      if (ws.role === 'author') docs.push({ id: doc.id, place });
      else cannot.push({ ...place, reason: `you can read ${ws.slug} but not write it` });
      continue;
    }
    const src = sources.find((s) => s.id === key.slice(2));
    const ws = src ? workspaces.get(src.workspace_id) : undefined;
    if (!src || !ws) {
      hidden++;
      continue;
    }
    const place: MovePlace = { kind: 'record', source: refOf(src), title: src.title, url: recordUrl(ws.slug, refOf(src)), places };
    if (ws.role === 'author') records.push({ row: src, place });
    else cannot.push({ ...place, reason: `you can read ${src.prefix} but not write it` });
  }
  return { docs, records, cannot, hidden, followed };
}

function rewriteFields(row: PlacedRow, m: Move, w: Writer): ReturnType<typeof fieldsOf> {
  const r = (t: string): string => rewriteRecordText(t, m, w);
  return { ...fieldsOf(row), title: r(row.title), context: r(row.context), decision: r(row.decision), design: r(row.design), consequences: r(row.consequences), alternatives: row.alternatives.map((a) => ({ option: r(a.option), rejected: r(a.rejected) })) };
}

const changed = (a: ReturnType<typeof fieldsOf>, b: ReturnType<typeof fieldsOf>): boolean => JSON.stringify(a) !== JSON.stringify(b);

/** A document a plan renames in its own workspace, which pages there name by slug (`[[map>box]]`). */
export interface Rename {
  readonly from: string;
  readonly to: string;
}

/** A source's text with every move and rename of a plan applied: each record's citation, and each renamed document's slug where a page names it. */
function rewriteText(text: string, moves: readonly Move[], renames: readonly Rename[]): string {
  let out = moves.reduce((t, m) => rewriteDocumentText(t, m), text);
  for (const r of renames) out = out.replace(new RegExp(`(?<![A-Za-z0-9-])${r.from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}>`, 'g'), `${r.to}>`);
  return out;
}

/** Rewrites one document's head for every move and rename of a plan, as one version; answers why not when it cannot. */
export async function rewriteSource(ctx: AppContext, p: Principal, documentId: string, moves: readonly Move[], renames: readonly Rename[], message: string): Promise<string | undefined> {
  const r = await rewriteDocument(ctx, p, documentId, (t) => rewriteText(t, moves, renames), message);
  return typeof r === 'string' ? r : undefined;
}

/** Rewrites one document's head, its YAML, imports, and pages, through `rewrite`, as one version: true when it saved one, false when nothing changed, or why it could not. */
export async function rewriteDocument(ctx: AppContext, p: Principal, documentId: string, rewrite: (text: string) => string, message: string): Promise<string | boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const doc = await documentById(ctx.db, documentId);
    const head = doc ? await headVersion(ctx.db, doc) : undefined;
    if (!doc || !head) return 'the document has no version';
    const yaml = rewrite(head.yaml);
    const imports = Object.fromEntries(Object.entries(head.imports).map(([k, v]) => [k, rewrite(v)]));
    const files: Record<string, Uint8Array> = {};
    for (const [path, bytes] of Object.entries(await pageBytes(ctx, p.orgId, head.attachments))) {
      const text = new TextDecoder().decode(bytes);
      const next = rewrite(text);
      if (next !== text) files[path] = new TextEncoder().encode(next);
    }
    if (yaml === head.yaml && JSON.stringify(imports) === JSON.stringify(head.imports) && !Object.keys(files).length) return false;
    let r: SaveResult;
    try {
      r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: doc.workspace_id, documentId: doc.id, yaml, imports, files: incomingFiles(ctx, p.orgId, files), message, expectedVersionId: head.id, authorUserId: p.userId, credit: 'carry', writer: p, who: whoOf(p), surface: p.surface });
    } catch (err) {
      // A document that already had errors cannot save until someone fixes it.
      if (err instanceof HttpError && err.status === 422) return 'the document has errors, so it cannot save until they are fixed';
      throw err;
    }
    if (r.status !== 'conflict') return true;
  }
  return 'someone saved it while the rewrite ran';
}

export async function moveDecision(ctx: AppContext, p: Principal, ref: string, input: MoveInput): Promise<MoveReport> {
  const parsed = MoveSchema.safeParse(input);
  if (!parsed.success) throw badRequest('invalid move', { issues: parsed.error.issues.map((i) => `${i.path.join('.') || 'move'}: ${i.message}`) });
  const v = parsed.data;
  const dryRun = v.dryRun ?? false;
  const { row, registry: from, workspace } = await requireDecision(ctx, p, ref, 'author');
  const { row: to, workspace: toWorkspace } = v.registry && v.registry !== from.prefix ? await requireRegistry(ctx, p, v.registry, 'author') : { row: from, workspace };
  const number = await targetNumber(ctx.db, row, to, v);
  if (to.id === row.registry_id && number === row.number) throw badRequest(`${refOf(row)} is already there`);
  let exit: AreaCrossing | undefined;
  if (to.workspace_id !== row.workspace_id) {
    const [leaving, into] = await Promise.all([maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [row.workspace_id]), maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [to.workspace_id])]);
    const mover = { userId: p.userId, inSession: inSession(p), why: v.message, as: v.as };
    if (leaving && into) exit = await mayGo(ctx.db, p.orgId, mover, { label: refOf(row) }, leaving, into);
  }
  const fromScope = await workspaceScope(ctx.db, row.workspace_id);
  const toScope = to.workspace_id === row.workspace_id ? fromScope : await workspaceScope(ctx.db, to.workspace_id);
  const promotes = fromScope !== toScope;
  // Nobody answers for a scope with no steward, so nothing is promoted into it but by an admin.
  if (promotes && !overrides(p) && !(toScope && (await stewardOf(ctx.db, p.orgId, toScope)))) throw forbidden(`${toScope ?? 'the estate'} has no steward, so only an admin promotes a record into it; ask one, or name its steward in the scope tree first`);
  const owner = v.owner ? (await recordPeople(ctx.db, p.orgId, { owner: [v.owner] })).owner![0]! : (promotes ? await scopeOwner(ctx.db, p.orgId, toScope) : row.owner);
  // A scope whose steward is no person (an organization with nobody named) still needs someone to hold the record's authority.
  if (promotes && !owner) throw badRequest(`${toScope ?? 'the estate'} names no person who owns its records; name the owner the record moves to: owner: <email>`);
  // Its map was read for the scope it leaves; it marks the lines again against the new one.
  if (promotes && row.inherits.length) throw badRequest(`${refOf(row)} marks inherited lines read for ${fromScope ?? 'the estate'}; take them off (inherits: []), move it, and mark them again against standard/${toScope ?? 'estate'}`);
  // An accepted record carries its scope's authority: a new scope's owner says yes before it moves, unless they are the one moving it.
  const waits = promotes && row.status === 'accepted' && !(owner && !isAgent(p) && (await personNamed(ctx.db, p.orgId, owner)) === p.userId);
  // A record holds one pending change at a time (VAN-3087).
  if (waits && row.revision) throw new HttpError(409, `${refOf(row)} has a revision waiting on its rulers; it moves to another scope once that is ruled`);
  const m: Move = { fromRegistry: from.id, fromPrefix: from.prefix, fromNumber: row.number, toRegistry: to.id, toPrefix: to.prefix, toNumber: number };
  const planned = await citingSources(ctx, p, row);
  const base = { dryRun, id: row.id, from: fromRef(m), to: toRef(m), url: recordUrl(toWorkspace, toRef(m)), hidden: planned.hidden, followed: planned.followed, owner, waits };
  ctx.log.info('decision.move.start', { id: row.id, from: base.from, to: base.to, dryRun, waits, documents: planned.docs.length, records: planned.records.length, cannot: planned.cannot.length, hidden: planned.hidden });
  if (dryRun) return { ...base, rewritten: [...planned.docs, ...planned.records].map((x) => x.place), cannot: planned.cannot };
  if (waits) {
    const message = `${v.message ?? `promotion to ${to.prefix} waits on ${owner}`}${await forOwnerNote(ctx, p, owner)}`;
    await ctx.db.transaction(async (tx) => {
      await setPromotion(tx, row.id, { registry: to.id, ...(v.number !== undefined ? { number: v.number } : {}), ...(v.category !== undefined ? { category: v.category } : {}), owner: owner!, by: p.userId, at: new Date().toISOString(), message });
      await remember(ctx, tx, p, row.id, message, 'decision.promotion', { to: to.prefix, owner });
    });
    ctx.log.info('decision.promotion.asked', { id: row.id, ref: base.from, to: to.prefix });
    return { ...base, rewritten: [], cannot: [] };
  }
  const done = await applyMove(ctx, p, row, m, planned, `${v.message ?? `${base.from} moved to ${base.to}`}${await forOwnerNote(ctx, p, owner)}`, { owner });
  await auditCrossing(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), surface: p.surface }, exit, base.to);
  return { ...base, ...done };
}

/** On a move an admin makes for someone else's record, the words that say so in its history (VAN-3073). */
async function forOwnerNote(ctx: AppContext, p: Principal, owner: string | null): Promise<string> {
  if (!overrides(p) || !owner || (await personNamed(ctx.db, p.orgId, owner)) === p.userId) return '';
  return ` (by an admin, for ${owner})`;
}

/** One record a plan moves, and what it sets on it: its owner, and with `acceptedBy`, the person whose approval it now carries. */
export interface RecordMove {
  readonly row: PlacedRow;
  readonly m: Move;
  readonly set?: { readonly owner: string | null; readonly acceptedBy?: string };
}

/**
 * Moves records in one transaction, each under its registries' locks, and rewrites the records that
 * cite any of them once each; answers the ids of the citing records it rewrote. A number taken while
 * the plan was read refuses the whole move.
 */
export async function moveRecords(ctx: AppContext, p: Principal, moves: readonly RecordMove[], citing: readonly string[], message: string): Promise<string[]> {
  const all = moves.map((x) => x.m);
  const rewritten: string[] = [];
  await ctx.db.transaction(async (tx) => {
    for (const id of [...new Set(all.flatMap((m) => [m.fromRegistry, m.toRegistry]))].sort()) await lockRegistry(tx, id);
    for (const { row, m, set } of moves) {
      const to = (await maybe<RegistryRow>(tx, 'select * from decision_registries where id = $1', [m.toRegistry]))!;
      // The lock is held now; a number taken since the plan was read refuses the move.
      if ((await targetNumber(tx, row, to, { number: m.toNumber })) !== m.toNumber) throw badRequest(`${toRef(m)} was taken while the move ran; try again`);
      await moveRow(tx, row, { registryId: m.toRegistry, number: m.toNumber });
      const self = (await placedById(tx, p.orgId, row.id))!;
      let fields = rewriteFields(self, m, { registry: m.fromRegistry, self: true });
      for (const other of all) if (other !== m) fields = rewriteFields({ ...self, ...fields }, other, { registry: m.toRegistry, self: false });
      await updateDecisionRow(tx, row.id, { ...fields, owner: set ? set.owner : self.owner }, true);
      await setPromotion(tx, row.id, null);
      if (set?.acceptedBy) await tx.query('update decisions set accepted_by = $2, accepted_via = null, accepted_at = now() where id = $1', [row.id, set.acceptedBy]);
      await remember(ctx, tx, p, row.id, message, 'decision.move', { from: fromRef(m), to: toRef(m) });
    }
    for (const id of citing) {
      const fresh = (await placedById(tx, p.orgId, id))!;
      let next = fieldsOf(fresh);
      for (const m of all) next = rewriteFields({ ...fresh, ...next }, m, { registry: fresh.registry_id, self: false });
      if (!changed(fieldsOf(fresh), next)) continue;
      // A rewritten citation is wording: what the record decides is the same.
      await updateDecisionRow(tx, id, next, true);
      await remember(ctx, tx, p, id, `cites ${all.map(toRef).join(', ')}, which ${all.length === 1 ? 'was' : 'were'} ${all.map(fromRef).join(', ')}`, 'decision.update');
      rewritten.push(id);
    }
  });
  return rewritten;
}

/** Moves the record, rewrites what cites it, and sets its owner; with `acceptedBy`, the person whose approval it now carries. */
async function applyMove(ctx: AppContext, p: Principal, row: PlacedRow, m: Move, planned: Plan, message: string, set: { readonly owner: string | null; readonly acceptedBy?: string }): Promise<{ rewritten: MovePlace[]; cannot: MovePlace[] }> {
  const from = fromRef(m);
  const toCitation = toRef(m);
  const done = new Set(await moveRecords(ctx, p, [{ row, m, set }], planned.records.map((x) => x.row.id), message));
  const rewritten: MovePlace[] = planned.records.filter((x) => done.has(x.row.id)).map((x) => x.place);
  const cannot = [...planned.cannot];
  for (const { id, place } of planned.docs) {
    try {
      const why = await rewriteSource(ctx, p, id, [m], [], message);
      if (why) cannot.push({ ...place, reason: why });
      else rewritten.push(place);
    } catch (err) {
      cannot.push({ ...place, reason: (err as Error).message });
    }
  }
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'decision.move.citations', surface: p.surface, target: `decision:${row.id}`, details: { from, to: toCitation, rewritten: rewritten.map((x) => x.source), cannot: cannot.map((x) => x.source), hidden: planned.hidden } });
  ctx.log.info('decision.move.end', { id: row.id, from, to: toCitation, rewritten: rewritten.length, cannot: cannot.length, hidden: planned.hidden });
  return { rewritten, cannot };
}

/**
 * The new owner rules on a pending promotion (VAN-3073), as rule.ts has
 * checked they may: accept moves the record into the new registry under
 * their authority and makes them its accepter; decline leaves it where it
 * stands, with the note as its revision's message.
 */
export async function rulePromotion(ctx: AppContext, p: Principal, row: PlacedRow, ruling: { readonly accept: true; readonly note?: string } | { readonly decline: string }, helped = ''): Promise<Decision> {
  const promo = row.promotion!;
  const to = await maybe<RegistryRow>(ctx.db, 'select * from decision_registries where id = $1', [promo.registry]);
  if (!to) throw new HttpError(409, `${refOf(row)} was to move to a registry that is gone; decline the promotion`);
  if ('decline' in ruling) {
    await ctx.db.transaction(async (tx) => {
      await setPromotion(tx, row.id, null);
      await remember(ctx, tx, p, row.id, `promotion to ${to.prefix} declined: ${ruling.decline}${helped}`, 'decision.promotion.decline', { to: to.prefix });
    });
  } else {
    if (row.inherits.length) throw new HttpError(409, `${refOf(row)} marks inherited lines read for the scope it would leave; its writer takes them off (inherits: []) before the move`);
    const number = await targetNumber(ctx.db, row, to, promo);
    const m: Move = { fromRegistry: row.registry_id, fromPrefix: row.prefix, fromNumber: row.number, toRegistry: to.id, toPrefix: to.prefix, toNumber: number };
    const planned = await citingSources(ctx, p, row);
    await applyMove(ctx, p, row, m, planned, `promoted to ${toRef(m)}, accepted by its owner${ruling.note ? `: ${ruling.note}` : ''}${helped}`, { owner: promo.owner, acceptedBy: p.userId });
    ctx.log.info('decision.promoted', { id: row.id, to: toRef(m), forOwner: helped !== '' });
  }
  return (await present(ctx, p, [(await placedById(ctx.db, p.orgId, row.id))!]))[0]!;
}
