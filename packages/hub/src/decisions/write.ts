/**
 * Writing decision records. A change is an edit in place that moves Last
 * updated; only a decision whose direction is abandoned outright, a 180,
 * gets a new record that supersedes the old one, which keeps its body under
 * the Superseded status (VAN-3087). Every write keeps a revision
 * and an audit entry. Numbers come from numbering.ts under a per-registry lock.
 */
import { boxNames } from '@vantage/model';
import { keepTitles } from '../writing/title.ts';
import { RECORD_TITLE_MAX } from './types.ts';
import { overrides } from '../roles.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import { type Db, maybe } from '../db/db.ts';
import { noteMade } from '../sprout/made.ts';
import { recordLink } from '../text/links.ts';
import { listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { grantsOf, topicHomes, type Holder } from '../scopes/topics.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { auditCrossing, mayPlace, type Placer } from '../areas/area.ts';
import { badRequest, HttpError } from '../http.ts';
import { ASK_SHAPE, type RecordAsk } from './ask.ts';
import { refuseHardAsk } from './ask-words.ts';
import { randomId } from '../crypto.ts';
import { documentBySlug, headVersion } from '../documents/repo.ts';
import { loadStored } from '../documents/model.ts';
import { categoryName, categoryOf, nextNumber, schemeText } from './numbering.ts';
import { addRevision, stampAcceptance, insertDecision, linksOf, insertRegistry, lockRegistry, patchRegistry, placedById, placedByRef, refOf, registryByPrefix, reindex, setLinks, setPromotion, setRevision, takenNumbers, updateDecisionRow, type DecisionFields, type LinkRow, type NewDecisionRow, type PlacedRow, type RegistryRow } from './repo.ts';
import { present, readsSaid, recordUrl, requireDecision, requireRegistry, toRegistry } from './read.ts';
import { wordsFor } from './said-words.ts';
import { buildsOn, checkCopied, checkDesignReason, checkLine, checkSaid, ownWords, unbackedSaid, shownOf } from './parts.ts';
import { carriedBy } from './carries.ts';
import { ulid } from './ulid.ts';
import { recordPeople, scopeOwner, workspaceScope, writerName } from './owner.ts';
import { indexRecord, recordFields, resolvePending } from './citations.ts';
import { rebuildFor, rebuildNow } from '../standards/publish.ts';
import { standardSetting } from '../standards/setting.ts';
import { checkStanding, inheritInputs, resolveInherits, bindingOf } from '../standards/inherit.ts';
import { dayOf } from '../day.ts';
import { mustRule, type RulingAct } from './authority.ts';
import { refuseRewritten } from './seen.ts';
import { markClash, proposeRevision } from './revision.ts';
import { tellSeams } from '../conflicts/seams.ts';
import { checkReversal, refuseAmends } from './reversal.ts';
import { applyMarks, markedStanding, shakenWork, type Tell } from '../tracking/shaken.ts';
import { heldBy, settleHeld } from '../tracking/held.ts';
import type { Marks } from '../tracking/footing.ts';
import { changeText, recordGrounds } from './shakes.ts';
import { queueDetectors } from '../insights/queue.ts';
import { wakeSteps } from '../tracking/step-wake.ts';
import { queueLift } from '../steering/lift-queue.ts';
import { queueStalePass } from '../jobs/stale-queue.ts';
import { closeReplaced } from '../conflicts/replaced.ts';
import { codeTaken } from '../tracking/codes.ts';
import { conversationOfRun, tellProposer } from '../sprout/answer-back.ts';
import { recordRuled } from '../tracking/record-waits.ts';
import { followRecord } from '../page-comments/places.ts';
import { wakePass } from '../tracking/wake.ts';
import {
  DecisionCreateSchema,
  DecisionPatchSchema,
  DEFAULT_CATEGORIES,
  RegistryInputSchema,
  RegistryPatchSchema,
  type Decision,
  type DecisionCreate,
  type DecisionPatch,
  type GovernsInput,
  type Position,
  type Registry,
  type RegistryInput,
  type RegistryPatch,
} from './types.ts';

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input);
  if (!r.success) throw badRequest('invalid decision', { issues: r.error.issues.map((i) => `${i.path.join('.') || 'record'}: ${i.message}`) });
  return r.data;
}

export const whoOf = (p: Principal): string => (p.token ? `${p.userId} via token ${p.token.id}` : p.userId);

export async function createRegistry(ctx: AppContext, p: Principal, workspace: string, input: RegistryInput): Promise<Registry> {
  const ws = await requireWorkspace(ctx.db, p, workspace, 'author');
  const v = parse(RegistryInputSchema, input);
  if (await registryByPrefix(ctx.db, p.orgId, v.prefix)) throw new HttpError(409, `the prefix ${v.prefix} is taken in this organization; a prefix never changes, so pick another`);
  // Records and items share one namespace of keys: a code a space's work holds, or once held, names items.
  if (await codeTaken(ctx.db, p.orgId, v.prefix)) throw new HttpError(409, `the prefix ${v.prefix} is a space's key code in this organization, now or once; pick another`);
  if (await kindNamed(ctx.db, p.orgId, v.prefix)) throw new HttpError(409, `the prefix ${v.prefix} is a kind of tracked item in this organization; registries and kinds share one namespace, so pick another`);
  const row = await insertRegistry(ctx.db, { id: randomId(), org_id: p.orgId, workspace_id: ws.id, prefix: v.prefix, name: v.name, description: v.description ?? '', categories: [...(v.categories ?? DEFAULT_CATEGORIES)].sort((a, b) => a.digit - b.digit), created_by: p.userId });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'registry.create', surface: p.surface, target: `workspace:${ws.id}`, details: { prefix: row.prefix, name: row.name } });
  return toRegistry(row, ws.slug);
}

export async function updateRegistry(ctx: AppContext, p: Principal, prefix: string, patch: RegistryPatch): Promise<Registry> {
  const { row, workspace } = await requireRegistry(ctx, p, prefix, 'author');
  const v = parse(RegistryPatchSchema, patch);
  const categories = v.categories ? [...v.categories].sort((a, b) => a.digit - b.digit) : row.categories;
  const used = new Set((await takenNumbers(ctx.db, row.id)).map(categoryOf));
  const dropped = [...used].filter((d) => !categories.some((c) => c.digit === d));
  if (dropped.length) throw badRequest(`records already use categor${dropped.length === 1 ? 'y' : 'ies'} ${dropped.join(', ')}; keep ${dropped.length === 1 ? 'it' : 'them'} in the scheme`);
  const next = await patchRegistry(ctx.db, row.id, { name: v.name ?? row.name, description: v.description ?? row.description, categories });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'registry.update', surface: p.surface, target: `workspace:${row.workspace_id}`, details: { prefix: row.prefix } });
  // A category is an area of the standard: a renamed one regroups its lines.
  if (v.categories) await rebuildNow(ctx, p.orgId, whoOf(p));
  return toRegistry(next, workspace);
}

export async function peekNextNumber(ctx: AppContext, p: Principal, prefix: string, category: number): Promise<{ number: number; ref: string; categoryName: string }> {
  const { row } = await requireRegistry(ctx, p, prefix, 'viewer');
  try {
    const number = nextNumber(row.categories, category, await takenNumbers(ctx.db, row.id));
    return { number, ref: refOf({ prefix: row.prefix, number }), categoryName: categoryName(row.categories, category)! };
  } catch (err) {
    throw badRequest((err as Error).message);
  }
}

/** Box and view links as rows, each checked against the head of its document. */
export async function resolveGoverns(ctx: AppContext, p: Principal, registryWorkspace: string, governs: readonly GovernsInput[]): Promise<Omit<LinkRow, 'decision_id'>[]> {
  const out: Omit<LinkRow, 'decision_id'>[] = [];
  const models = new Map<string, { nodes: Set<string>; views: Set<string>; id: string }>();
  for (const g of governs) {
    const [ws, doc] = g.document.includes('/') ? (g.document.split('/', 2) as [string, string]) : [registryWorkspace, g.document];
    const key = `${ws}/${doc}`;
    let m = models.get(key);
    if (!m) {
      const w = await requireWorkspace(ctx.db, p, ws, 'viewer');
      const d = await documentBySlug(ctx.db, w.id, doc);
      if (!d) throw badRequest(`document ${key} not found`);
      const head = await headVersion(ctx.db, d);
      const model = head ? loadStored(head.yaml, head.imports).model : undefined;
      m = { id: d.id, nodes: new Set(model ? boxNames(model).keys() : []), views: new Set(model?.views.map((v) => v.id) ?? []) };
      models.set(key, m);
    }
    if (g.box !== undefined && !m.nodes.has(g.box)) throw badRequest(`${key} has no box ${g.box}; link a box by its id`);
    if (g.view !== undefined && !m.views.has(g.view)) throw badRequest(`${key} has no view ${g.view}`);
    out.push({ document_id: m.id, target_kind: g.box !== undefined ? 'box' : 'view', target_id: (g.box ?? g.view)! });
  }
  return out;
}

async function relatedIds(db: Db, orgId: string, home: RegistryRow, refs: readonly string[], what = 'related'): Promise<string[]> {
  const ids: string[] = [];
  for (const ref of refs) {
    const row = await placedByRef(db, orgId, ref, home.id);
    if (!row) throw badRequest(`${what} record ${ref} not found`);
    if (!ids.includes(row.id)) ids.push(row.id);
  }
  return ids;
}

/** After every write to a record: its search vector, its citations, who accepted it, the citations that waited for its number, a revision, and an audit entry. */
export async function remember(ctx: AppContext, tx: Db, p: Principal, rowId: string, message: string, what: string, details: Record<string, unknown> = {}): Promise<void> {
  await reindex(tx, rowId);
  await indexRecord(tx, p.orgId, rowId);
  await stampAcceptance(tx, rowId, { userId: p.userId, via: p.agent?.label ?? null });
  const row = (await placedById(tx, p.orgId, rowId))!;
  await resolvePending(tx, p.orgId, refOf(row), rowId);
  const snapshot = (await present({ ...ctx, db: tx }, p, [row], undefined, true))[0]!;
  await followRecord(tx, ctx.log, rowId);
  const conversation = p.conversation ?? (p.agent && p.run ? (await conversationOfRun(tx, p.orgId, p.run))?.id : undefined);
  await addRevision(tx, { orgId: p.orgId, decisionId: rowId, snapshot, message, authorUserId: p.userId, surface: p.surface, agent: p.agent?.label ?? null, conversation });
  await noteMade(tx, p, { verb: what === 'decision.create' ? 'created' : 'saved', address: snapshot.ref, title: snapshot.title, link: recordLink(ctx, snapshot.workspace, snapshot.ref) });
  await audit(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), what, surface: p.surface, target: `decision:${rowId}`, details: { ref: refOf(row), message, ...details } });
  // An acceptance and the edition it changes land together (VAN-3018).
  await rebuildFor(ctx, tx, p.orgId, whoOf(p), [rowId]);
}

/** Refuses a position whose binding word or binds are not on the estate's lists, or that claims a topic the tree hands its workspace nowhere (VAN-3075). */
async function checkPosition(ctx: AppContext, p: Principal, position: Position | null | undefined, workspaceId: string): Promise<void> {
  if (!position) return;
  const s = await standardSetting(ctx.db, p.orgId);
  if (!s.bindings.includes(position.binding)) throw badRequest(`position.binding "${position.binding}" is not on the estate's list: ${s.bindings.join(', ')} (standard#bindings)`);
  const strangers = position.binds.filter((b) => !s.binds.includes(b));
  if (strangers.length) throw badRequest(`position.binds ${strangers.join(', ')} not on the estate's list: ${s.binds.join(', ')} (standard#binds)`);
  if (position.topic === undefined) return;
  const w = await maybe<Holder>(ctx.db, 'select slug, scope from workspaces where id = $1', [workspaceId]);
  const tree = await listScopes(ctx.db, p.orgId, (await scopeSetting(ctx.db, p.orgId)).source);
  if (w && topicHomes(position.topic, w, tree).length) return;
  const grants = grantsOf(position.topic, tree);
  throw badRequest(`position.topic ${position.topic}: space ${w?.slug ?? workspaceId} holds that topic at no scope, so its line cannot reach by it. ${grants.length ? `The tree hands it out here: ${grants.join('; ')}.` : 'No scope hands it out.'} Leave topic out to keep the line on its own scope, or have an admin hand the topic to this space under topics: in scopes (guide#topics)`);
}

/** A record's prose, whose citations find the seams it touches. */
const proseOf = (r: { title: string; context: string; decision: string; consequences: string; alternatives: readonly { option: string; rejected: string }[] }): string =>
  recordFields({ ...r, alternatives: [...r.alternatives] }).map(([, text]) => text).join('\n');

interface Prepared {
  /** What the history adds when an admin wrote it ruled for its rulers. */
  readonly note: string;
  readonly row: Omit<NewDecisionRow, 'id' | 'number'>;
  readonly links: Omit<LinkRow, 'decision_id'>[];
}

async function prepare(ctx: AppContext, p: Principal, registry: RegistryRow, workspace: string, input: unknown, supersedes: string | null, tell: Tell): Promise<Prepared> {
  const given = parse(DecisionCreateSchema, input);
  // An agent's title a newcomer would not follow is reworded by the hub, and the history keeps what it said (VAN-0023).
  const titled = await keepTitles(ctx, p, [given.title], 'record', given.context, RECORD_TITLE_MAX);
  const v = { ...given, title: titled.titles[0] ?? given.title };
  await checkPosition(ctx, p, v.position, registry.workspace_id);
  if (categoryName(registry.categories, v.category) === undefined) throw badRequest(`category ${v.category} is not in ${registry.prefix}'s scheme (${schemeText(registry.categories)})`);
  const scope = await bindingOf(ctx.db, p.orgId, registry.workspace_id);
  const inherits = await resolveInherits(ctx.db, p.orgId, { registryId: registry.id, scope, position: v.position ?? null }, v.inherits);
  await checkStanding(ctx.db, p.orgId, { ref: `the new ${registry.prefix} record`, status: v.status, scope, inherits });
  const people = await recordPeople(ctx.db, p.orgId, { deciders: v.deciders, authors: v.authors, owner: v.owner === undefined ? undefined : [v.owner] });
  const deciders = people.deciders ?? [];
  const owner = people.owner?.[0] ?? (await scopeOwner(ctx.db, p.orgId, await workspaceScope(ctx.db, registry.workspace_id)));
  const note = await gateNew(ctx.db, p, registry, { status: v.status, owner, deciders, position: v.position ?? null, named: v.owner !== undefined });
  const related = await relatedIds(ctx.db, p.orgId, registry, v.related);
  refuseAmends(v.amends ?? []);
  // Its writer reads each record on its seams of the spine that it does not name (VAN-3072).
  await tellSeams(ctx, p.orgId, registry.workspace_id, { ref: `the new ${registry.prefix} record`, names: [...related, ...(supersedes ? [supersedes] : [])], prose: proseOf(v) }, v.changes, tell);
  // Its Decision holds only what its person decided, and its line only what its Decision says (VAN-0015).
  const ref = `the new ${registry.prefix} record`;
  checkSaid(p, { ref, was: null, status: v.status, decision: v.decision, said: v.said, minor: false });
  checkCopied(p, ref, v.said, shownOf(v));
  checkAsk(p, ref, v.status, v.ask ?? null);
  await refuseHardAsk(ctx, p, ref, v.ask);
  checkLine(ref, v.position?.line, v.title, v.decision);
  const built = await buildsOn(ctx.db, p, { ref, registry, accepted: v.status === 'accepted', related, prose: `${proseOf(v)}\n${v.design}` }, v.builds, tell);
  return {
    note: `${note}${built}${titled.said}`,
    row: {
      org_id: p.orgId,
      registry_id: registry.id,
      category: v.category,
      title: v.title,
      status: v.status,
      decided_on: v.decidedOn,
      updated_on: v.updatedOn ?? dayOf(),
      deciders,
      // The writer drafted it, and its scope's authority owns it, unless the write names others (VAN-3073).
      authors: people.authors ?? [(await writerName(ctx.db, p.userId)) ?? p.userId],
      owner,
      context: v.context,
      decision: v.decision,
      design: v.design,
      said: v.said,
      // Every other reader reads only what its person decided, as the hub wrote it from what they said (VAN-0030).
      ...(await wordsFor(ctx, {}, v.said, v)),
      batch: v.batch ?? null,
      ask: v.ask ?? null,
      consequences: v.consequences,
      alternatives: v.alternatives,
      related,
      position: v.position ?? null,
      supersedes_id: supersedes,
      inherits,
      retires: v.retires,
      created_by: p.userId,
    },
    links: await resolveGoverns(ctx, p, workspace, v.governs),
  };
}

async function insertNext(tx: Db, registry: RegistryRow, prepared: Prepared): Promise<string> {
  await lockRegistry(tx, registry.id);
  const number = nextNumber(registry.categories, prepared.row.category, await takenNumbers(tx, registry.id));
  const id = ulid();
  await insertDecision(tx, { ...prepared.row, id, number });
  await setLinks(tx, prepared.row.org_id, id, prepared.links);
  return id;
}

export async function createDecision(ctx: AppContext, p: Principal, prefix: string, input: DecisionCreate, placed: Placer = {}, tell: Tell = () => {}): Promise<Decision> {
  const { row: registry, workspace } = await requireRegistry(ctx, p, prefix, 'author');
  const prepared = await prepare(ctx, p, registry, workspace, input, null, tell);
  const shaken = input.touches ? await shakenWork(ctx, p, `the new ${registry.prefix} record`, [], input.touches, tell) : [];
  const id = await ctx.db.transaction(async (tx) => {
    // A record written into a registry in an area of a space names what it is, as one moved in does (VAN-2040).
    const entered = await mayPlace(tx, p.orgId, placed, `a new record in ${registry.prefix}`, registry.workspace_id);
    const id = await insertNext(tx, registry, prepared);
    await remember(ctx, tx, p, id, `created${prepared.note}`, 'decision.create');
    await auditCrossing(tx, ctx.log, { orgId: p.orgId, who: whoOf(p), surface: p.surface }, entered, workspace);
    return id;
  });
  if (shaken.length) await applyMarks(ctx, p, shaken, input.touches, [], `${prepared.row.title} was decided, and it changes what this rests on`);
  ctx.log.info('decision.created', { registry: registry.prefix, id });
  // A record write can leave or end a stale reference (VAN-3072).
  await queueDetectors(ctx, p.orgId);
  await wakeSteps(ctx, p.orgId);
  await queueStalePass(ctx.db, p.orgId);
  await queueLift(ctx.db, p.orgId);
  return (await present(ctx, p, [(await placedById(ctx.db, p.orgId, id))!]))[0]!;
}

/**
 * A refinement: the record changes in place and Last updated moves, unless `minor` says it is a date or wording fix; a date sent wins either way.
 * `role` is what the writer needs on the registry's workspace: a ruling (rule.ts) has checked its own right and needs only to read it.
 */
export async function updateDecision(ctx: AppContext, p: Principal, ref: string, patch: DecisionPatch, role: 'author' | 'viewer' = 'author', opts: UpdateOptions = {}): Promise<Decision> {
  const { row, registry, workspace } = await requireDecision(ctx, p, ref, role), tell = opts.tell ?? (() => {});
  const parsed = parse(DecisionPatchSchema, patch);
  const titled = parsed.title !== undefined && parsed.title !== row.title ? await keepTitles(ctx, p, [parsed.title], 'record', parsed.context ?? row.context, RECORD_TITLE_MAX) : undefined;
  const v = titled ? { ...parsed, title: titled.titles[0] ?? parsed.title } : parsed;
  await checkPosition(ctx, p, v.position, row.workspace_id);
  // A record whose successor never replaced it comes off that link: deprecated when nothing took its place, accepted again when it still holds (VAN-3087).
  if (v.status && v.status !== row.status && row.status === 'superseded' && row.superseded_by_id && v.status !== 'deprecated' && v.status !== 'accepted') throw badRequest(`${refOf(row)} is superseded; its status stays as it is, deprecated when nothing took its place, or accepted when it still holds`);
  const unlinks = row.status === 'superseded' && (v.status === 'deprecated' || v.status === 'accepted') ? row.superseded_by_id : null;
  const link = await successionOf(ctx.db, p.orgId, row, v);
  const old = link?.old.id === row.id;
  // A successor reverses the record it replaces; anything less changes that record in place (VAN-3087). A conflict its person settled was ruled already.
  if (link && !opts.ruled) checkReversal(link.old, old ? link.next.decision : (v.decision ?? row.decision), v.reverses);
  refuseAmends(v.amends ?? []);
  const position = v.position === undefined ? row.position : v.position;
  const scope = await bindingOf(ctx.db, p.orgId, row.workspace_id);
  // A changed position is checked again against the lines it refines.
  const map = v.inherits ?? (v.position !== undefined && row.inherits.some((i) => i.stance === 'refines') ? await inheritInputs(ctx.db, p.orgId, row.inherits) : undefined);
  const inherits = map ? await resolveInherits(ctx.db, p.orgId, { id: row.id, registryId: registry.id, scope, position }, map) : row.inherits;
  const status = old ? 'superseded' : (v.status ?? row.status);
  if (status !== row.status || v.inherits) await checkStanding(ctx.db, p.orgId, { id: row.id, ref: refOf(row), status, scope, inherits });
  const people = await recordPeople(ctx.db, p.orgId, { deciders: v.deciders, authors: v.authors, owner: v.owner ? [v.owner] : undefined });
  const owner = v.owner === undefined ? row.owner : (people.owner?.[0] ?? null);
  const next = { status, owner, deciders: people.deciders, decision: v.decision, consequences: v.consequences, position: v.position, said: v.said };
  let ruledNote = '';
  // A change to an accepted record its writer may not make alone waits as a revision its rulers accept in place (VAN-3087).
  let refusal: HttpError | undefined;
  if (!opts.ruled) {
    try {
      ruledNote = await gateChange(ctx.db, p, row, next);
    } catch (err) {
      const acts = rulingActs(row, next);
      if (!(err instanceof HttpError) || err.status !== 403 || acts.length !== 1 || acts[0] !== 'amend') throw err;
      refusal = err;
    }
  }
  const replaces = link ? undefined : await pendingSuperseded(ctx.db, p.orgId, row, status);
  // A writer who does not read its person's words adds to them, and never drops what it cannot see (VAN-0030).
  const said = v.said === undefined ? row.said : row.said.length && !(await readsSaid(ctx.db, p, row)) ? [...row.said, ...v.said.filter((s) => !row.said.includes(s))] : v.said;
  const fields: DecisionFields = {
    title: v.title ?? row.title,
    status,
    decided_on: v.decidedOn ?? row.decided_on,
    updated_on: v.updatedOn ?? (v.minor ? row.updated_on : dayOf()),
    deciders: people.deciders ?? row.deciders,
    authors: people.authors ?? row.authors,
    owner,
    context: v.context ?? row.context,
    decision: v.decision ?? row.decision,
    design: v.design ?? row.design,
    said,
    ...(said === row.said ? { words: row.words, words_of: row.words_of } : await wordsFor(ctx, row, said, { title: v.title ?? row.title })),
    batch: v.batch === undefined ? row.batch : v.batch,
    ask: v.ask === undefined ? row.ask : v.ask,
    consequences: v.consequences ?? row.consequences,
    alternatives: v.alternatives ?? row.alternatives,
    related: v.related ? await relatedIds(ctx.db, p.orgId, registry, v.related) : row.related,
    position,
    supersedes_id: link && !old ? link.old.id : row.supersedes_id,
    superseded_by_id: link && old ? link.next.id : unlinks ? null : row.superseded_by_id,
    inherits,
    retires: v.retires ?? row.retires,
  };

  const links = v.governs ? await resolveGoverns(ctx, p, workspace, v.governs) : undefined;
  // Who changes what a record decides reads the records on its seams it does not name (VAN-3072).
  if (!v.minor && (fields.decision !== row.decision || fields.context !== row.context)) {
    await tellSeams(ctx, p.orgId, row.workspace_id, { id: row.id, ref: refOf(row), names: [...fields.related, ...(fields.supersedes_id ? [fields.supersedes_id] : [])], prose: proseOf(fields) }, v.changes, tell);
  }
  // A proposal asks its person a question; a write that makes one, or changes what it decides, brings its ask (VAN-0024).
  if (!opts.ruled && status === 'proposed' && (row.status !== 'proposed' || v.ask === null || fields.decision !== row.decision)) checkAsk(p, refOf(row), status, fields.ask);
  if (v.ask && JSON.stringify(v.ask) !== JSON.stringify(row.ask)) await refuseHardAsk(ctx, p, refOf(row), v.ask);
  if (v.position !== undefined && position?.line !== row.position?.line) checkLine(refOf(row), position?.line, fields.title, fields.decision);
  checkCopied(p, refOf(row), fields.said, shownOf(fields), shownOf(row));
  if (refusal) return proposeRevision(ctx, p, row, { patch: v, fields, links, refusal }, (tx, message, what, details) => remember(ctx, tx, p, row.id, message, what, details));
  // What an agent brings into force is its person's own, and what it changes of a Design says why (VAN-0015).
  const own = isAgent(p) && status === 'accepted' && row.status !== 'accepted' && fields.decision === row.decision && (await ownWords(ctx.db, row));
  const carried = fields.decision !== row.decision ? await carriedBy(ctx.db, p.orgId, row, v.carries) : undefined;
  // A change to an accepted record's Decision with no words of its person behind it waits as a revision its rulers accept, as a change its writer may not make alone does (VAN-3087): their acceptance is their word (VAN-0015).
  const unbacked = unbackedSaid(p, { ref: refOf(row), url: `${ctx.config.PUBLIC_URL}${recordUrl(workspace, refOf(row))}`, was: row, status, decision: fields.decision, said: fields.said, minor: !!v.minor, own, ruled: !!opts.ruled, carried: carried?.decisions });
  if (unbacked && row.status === 'accepted' && status === 'accepted' && !opts.ruled && !opts.accepting) return proposeRevision(ctx, p, row, { patch: v, fields, links, refusal: unbacked }, (tx, message, what, details) => remember(ctx, tx, p, row.id, message, what, details));
  if (unbacked) throw unbacked;
  checkDesignReason(p, row, fields.design, v.message);
  const stood = row.status === 'accepted';
  const built = await buildsOn(ctx.db, p, { ref: refOf(row), registry, accepted: status === 'accepted', related: stood ? fields.related.filter((id) => !row.related.includes(id)) : fields.related, prose: stood ? '' : `${proseOf(fields)}\n${fields.design}`, self: row.id }, v.builds, tell);
  const why = v.message && stood && fields.design !== row.design && fields.decision === row.decision ? `Design changed: ${v.message}` : v.message;
  // A write that moves what approved work rests on marks each item it shakes (VAN-3111); a ruling asks its ruler for no mark, and an accepted revision keeps the marks its proposer made.
  const grounds = v.minor || (opts.ruled && !opts.accepting) ? [] : recordGrounds(row, fields, [...(replaces ? [replaces] : []), ...(link && !old && !link.old.superseded_by_id ? [link.old] : [])]);
  const shaken = opts.accepting ? await markedStanding(ctx, p, grounds, v.touches) : grounds.length || v.touches ? await shakenWork(ctx, p, refOf(row), grounds, v.touches, tell) : [];
  // The work a waiting record holds hears its ruling: read before the ruling, while the hold still stands (VAN-0025).
  const ruling = status !== 'proposed' && (row.status === 'proposed' || (!!opts.accepting && !!row.revision));
  const held = ruling ? await heldBy(ctx, ctx.db, p.orgId, `record:${row.id}`) : [];
  let closed: number[] = [];
  await ctx.db.transaction(async (tx) => {
    if (opts.ruled) await refuseRewritten(tx, p, row);
    await updateDecisionRow(tx, row.id, fields, !!v.minor);
    if (links) await setLinks(tx, p.orgId, row.id, links);
    // A promotion or a revision waits only while the record stands accepted (VAN-3073, VAN-3087).
    if (row.promotion && status !== 'accepted') await setPromotion(tx, row.id, null);
    if (row.revision && status !== 'accepted') await setRevision(tx, row.id, null);
    // A ruler accepting a revision applies it, and the record now carries their acceptance (VAN-3022, VAN-3087).
    if (opts.accepting) {
      await setRevision(tx, row.id, null);
      await tx.query('update decisions set accepted_by = $2, accepted_via = $3, accepted_at = now() where id = $1', [row.id, p.userId, p.agent?.label ?? null]);
    }
    // The other end of a new supersede link: the successor's back link when it has none, or the old record's status and successor.
    const other = link ? (old ? link.next : link.old) : undefined;
    if (link && other && !(old ? other.supersedes_id : other.superseded_by_id)) {
      await updateDecisionRow(tx, other.id, old ? { ...fieldsOf(other), supersedes_id: row.id } : { ...fieldsOf(other), superseded_by_id: row.id });
      await remember(ctx, tx, p, other.id, old ? `supersedes ${refOf(row)}` : `superseded by ${refOf(row)}`, 'decision.supersede');
    }
    if (replaces) await supersedeOld(ctx, tx, p, replaces, row.id, fields.updated_on);
    const was = unlinks ? await placedById(tx, p.orgId, unlinks) : undefined;
    if (was?.supersedes_id === row.id) {
      await updateDecisionRow(tx, was.id, { ...fieldsOf(was), supersedes_id: null }, true);
      await remember(ctx, tx, p, was.id, `no longer supersedes ${refOf(row)}, which ${fields.status === 'accepted' ? 'holds again: it never replaced it' : 'was deprecated: nothing took its place'}`, 'decision.update');
    }
    // An admin who sets the owner says so in the history (VAN-3073).
    const byAdmin = overrides(p) && fields.owner !== row.owner ? ` (owner set to ${fields.owner ?? 'none'} by an admin)` : '';
    await remember(ctx, tx, p, row.id, `${why ?? (link ? (old ? `superseded by ${refOf(link.next)}` : `supersedes ${refOf(link.old)}`) : v.minor ? 'fixed wording' : 'refined')}${byAdmin}${ruledNote}${built}${titled?.said ?? ''}${carried ? `; carries the Decision of ${carried.refs.join(', ')}` : ''}`, 'decision.update');
    // A clash over a record that no longer stands closes by itself: its person ruled by replacing it (VAN-0015).
    closed = await closeReplaced(tx, p.orgId, [row.id, ...(replaces ? [replaces.id] : []), ...(link ? [link.old.id] : [])]);
  });
  // The work a closed clash held waits on it no longer.
  if (closed.length) await wakePass(ctx, p.orgId);
  if (shaken.length) await applyMarks(ctx, p, shaken, v.touches, grounds, changeText(row, fields, v.message));
  await settleHeld(ctx, p, held, status === 'accepted', `${refOf(row)} (${fields.title}) was ${status === 'accepted' ? 'accepted' : status}`);
  // Work that waited on a proposed record hears the ruling that took it out of proposed (VAN-3156).
  for (const r of [row, replaces, link?.old]) if (r?.status === 'proposed') (await tellProposer(ctx, p, r.id, r === row ? v.message : undefined)), await recordRuled(ctx, p.orgId, r.id, r === row ? v.message : undefined);
  await queueDetectors(ctx, p.orgId);
  await wakeSteps(ctx, p.orgId);
  await queueStalePass(ctx.db, p.orgId);
  await queueLift(ctx.db, p.orgId);
  const after = (await placedById(ctx.db, p.orgId, row.id))!;
  const [d] = await present(ctx, p, [after]);
  // A revision that still waits is carried onto the record as it reads now; one this write clashes with goes back to its proposer (VAN-3087).
  if (d!.revision && (await markClash(ctx, p, after, d!.revision.clash !== null))) return (await present(ctx, p, [(await placedById(ctx.db, p.orgId, row.id))!]))[0]!;
  return d!;
}

export interface UpdateOptions {
  /** A ruling (rule.ts) has passed the gate already. */
  readonly ruled?: true;
  /** The write applies the record's pending revision, which a ruler accepted (VAN-3087). */
  readonly accepting?: true;
  /** Hears what the answer carries beside the save. */
  readonly tell?: Tell;
}

/** What a write to a record does that only its rulers may do (VAN-2016), in the order the gate asks. */
function rulingActs(row: PlacedRow, next: { status: string; owner: string | null; deciders?: readonly string[] | undefined; decision: string | undefined; consequences: string | undefined; position: Position | null | undefined; said?: readonly string[] | undefined }): RulingAct[] {
  const acts: RulingAct[] = [];
  if (next.status !== row.status) {
    if (next.status === 'accepted') acts.push('accept');
    else if (next.status === 'declined') acts.push('decline');
    else if (row.status === 'accepted' || next.status === 'deprecated' || next.status === 'superseded') acts.push('retire');
  }
  if ((next.owner ?? null) !== (row.owner ?? null)) acts.push('owner');
  // Who decides a record is who it waits on, so naming others sends it to them (VAN-3073 as amended).
  if (next.deciders !== undefined && JSON.stringify(next.deciders) !== JSON.stringify(row.deciders)) acts.push('send');
  const amended =
    (next.decision !== undefined && next.decision !== row.decision) ||
    (next.consequences !== undefined && next.consequences !== row.consequences) ||
    // The words of its person are part of what was decided; its Design is not (VAN-0015).
    (next.said !== undefined && JSON.stringify(next.said) !== JSON.stringify(row.said)) ||
    (next.position !== undefined && JSON.stringify(next.position) !== JSON.stringify(row.position));
  if (row.status === 'accepted' && next.status === 'accepted' && amended) acts.push('amend');
  return acts;
}

/** Refuses a write to a record that rules without its rulers' authority. An admin sets an owner as VAN-3073 lets them. */
async function gateChange(db: Db, p: Principal, row: PlacedRow, next: Parameters<typeof rulingActs>[1]): Promise<string> {
  let note = '';
  for (const act of rulingActs(row, next)) {
    if (act === 'owner' && overrides(p) && !p.agent) continue;
    const a = await mustRule(db, p, row, refOf(row), act, 'write');
    if (a.forAdmin) note = ` (by an admin, for ${a.forAdmin})`;
  }
  return note;
}

/** Refuses a new record that is born ruled, or names an owner other than its scope's, without its rulers' authority. */
async function gateNew(db: Db, p: Principal, registry: RegistryRow, v: { status: string; owner: string | null; deciders: readonly string[]; position: Position | null; named: boolean }): Promise<string> {
  const ref = `the new ${registry.prefix} record`;
  const fallback = await scopeOwner(db, p.orgId, await workspaceScope(db, registry.workspace_id));
  const at = (owner: string | null) => ({ id: '', deciders: [...v.deciders], workspace_id: registry.workspace_id, owner, promotion: null, status: 'proposed' as const, position: v.position });
  if (v.named && v.owner !== fallback && !(overrides(p) && !p.agent)) await mustRule(db, p, at(fallback), ref, 'owner', 'write');
  if (v.status === 'proposed') return '';
  const a = await mustRule(db, p, at(v.owner), ref, v.status === 'declined' ? 'decline' : 'accept', 'write');
  return a.forAdmin ? ` (by an admin, for ${a.forAdmin})` : '';
}

/**
 * A supersede link between two records that already exist, named by a write
 * of either one: the old record's `supersededBy`, or the successor's
 * `supersedes`. The old record must be superseded with no successor, or be
 * marked superseded by this same write. A link once set never changes.
 */
async function successionOf(db: Db, orgId: string, row: PlacedRow, v: z.output<typeof DecisionPatchSchema>): Promise<{ old: PlacedRow; next: PlacedRow } | undefined> {
  if (v.supersededBy !== undefined && v.supersedes !== undefined) throw badRequest('name one supersede link in a write: superseded_by on the old record, or supersedes on its successor');
  const named = v.supersededBy ?? v.supersedes;
  if (named === undefined) {
    if (v.status === 'superseded' && row.status !== 'superseded') throw badRequest(`a record is superseded by writing the record that replaces it (vantage_tool vantage_decision_supersede), or, when that record exists, by naming it with superseded_by`);
    return undefined;
  }
  const other = await placedByRef(db, orgId, named, row.registry_id);
  if (!other) throw badRequest(`record ${named} not found`);
  if (other.registry_id !== row.registry_id) throw badRequest(`${refOf(other)} is in another registry; a record is superseded by one in its own registry, ${row.prefix}`);
  if (other.id === row.id) throw badRequest(`${refOf(row)} cannot supersede itself`);
  const [old, next] = v.supersededBy !== undefined ? [row, other] : [other, row];
  if (old.superseded_by_id && old.superseded_by_id !== next.id) throw badRequest(`${refOf(old)} is already superseded by ${refOf((await placedById(db, orgId, old.superseded_by_id))!)}; it keeps that successor`);
  // A successor may replace several records, as a blended record settling a conflict does (VAN-3072): its own supersedes names the first, and each other one names it as superseded_by.
  if (next.supersedes_id && next.supersedes_id !== old.id && old.id !== row.id) throw badRequest(`${refOf(next)} already supersedes ${refOf((await placedById(db, orgId, next.supersedes_id))!)}; it keeps that link`);
  if (old.status !== 'superseded' && !(old.id === row.id && v.status === 'superseded')) {
    throw badRequest(old.id === row.id ? `${refOf(old)} is ${old.status}; mark it superseded in the same write: status: superseded with superseded_by: ${refOf(next)}` : `${refOf(old)} is ${old.status}, not superseded; mark it on its own record: status: superseded with superseded_by: ${refOf(next)}`);
  }
  // No loop: the successor's own line of successors never comes back to the old record.
  let at: PlacedRow | undefined = next;
  for (let hops = 0; at?.superseded_by_id && hops < 100; hops += 1) {
    if (at.superseded_by_id === old.id) throw badRequest(`${refOf(next)} is itself superseded, by a line of records that leads back to ${refOf(old)}`);
    at = await placedById(db, orgId, at.superseded_by_id);
  }
  return { old, next };
}

/** A reversal, a 180: a new record in the same registry supersedes the old one, which keeps its body (VAN-3087). The category and the links default to the old record's. */
export async function supersedeDecision(ctx: AppContext, p: Principal, ref: string, given: Omit<DecisionCreate, 'category'> & { category?: number | undefined; touches?: Marks | undefined }, tell: Tell = () => {}): Promise<{ old: Decision; new: Decision }> {
  const { touches, ...input } = given;
  const { row: old, registry, workspace } = await requireDecision(ctx, p, ref, 'author');
  if (old.status === 'superseded') throw badRequest(`${refOf(old)} is already superseded${old.superseded_by_id ? `; supersede its successor instead` : ''}`);
  checkReversal(old, input.decision, input.reverses);
  const prepared = await prepare(ctx, p, registry, workspace, { ...input, category: input.category ?? old.category }, old.id, tell);
  // An accepted successor moves what approved work on the old record rests on; its writer marks each item (VAN-3111).
  const grounds = prepared.row.status === 'accepted' ? [{ kind: 'record' as const, id: old.id, ref: refOf(old), changes: true, accepts: false }] : [];
  const shaken = grounds.length || touches ? await shakenWork(ctx, p, `superseding ${refOf(old)}`, grounds, touches, tell) : [];
  // With no links of its own, the new record governs what the old one did.
  const links = input.governs === undefined ? (await linksOf(ctx.db, [old.id])).map(({ decision_id: _, ...l }) => l) : prepared.links;
  let closed: number[] = [];
  const id = await ctx.db.transaction(async (tx) => {
    const id = await insertNext(tx, registry, { ...prepared, links });
    await remember(ctx, tx, p, id, `supersedes ${refOf(old)}${prepared.note}`, 'decision.create');
    // A proposed successor replaces nothing until it is accepted (VAN-3069): the old record stands as it was.
    if (prepared.row.status === 'accepted') await supersedeOld(ctx, tx, p, old, id, prepared.row.updated_on);
    closed = await closeReplaced(tx, p.orgId, [old.id]);
    return id;
  });
  if (closed.length) await wakePass(ctx, p.orgId);
  if (shaken.length) await applyMarks(ctx, p, shaken, touches, grounds, `${refOf(old)} is superseded`);
  if (old.status === 'proposed') (await tellProposer(ctx, p, old.id)), await recordRuled(ctx, p.orgId, old.id);
  await queueDetectors(ctx, p.orgId);
  await wakeSteps(ctx, p.orgId);
  await queueStalePass(ctx.db, p.orgId);
  await queueLift(ctx.db, p.orgId);
  const [a, b] = await present(ctx, p, [(await placedById(ctx.db, p.orgId, old.id))!, (await placedById(ctx.db, p.orgId, id))!]);
  return { old: a!, new: b! };
}

/** The old record's end of a supersede: Superseded by its successor, with a revision. */
async function supersedeOld(ctx: AppContext, tx: Db, p: Principal, old: PlacedRow, successor: string, day: string): Promise<void> {
  await updateDecisionRow(tx, old.id, { ...fieldsOf(old), status: 'superseded', superseded_by_id: successor, updated_on: day });
  await remember(ctx, tx, p, old.id, 'superseded', 'decision.supersede');
}

/** The record a proposed successor would replace, when accepting it must mark that record now; refused when another record replaced it first. */
async function pendingSuperseded(db: Db, orgId: string, row: PlacedRow, status: string): Promise<PlacedRow | undefined> {
  if (status !== 'accepted' || row.status === 'accepted' || !row.supersedes_id) return undefined;
  const old = await placedById(db, orgId, row.supersedes_id);
  if (!old || old.superseded_by_id === row.id) return undefined;
  if (old.superseded_by_id) throw new HttpError(409, `${refOf(row)} proposed to supersede ${refOf(old)}, which ${refOf((await placedById(db, orgId, old.superseded_by_id))!)} superseded first; decline it, or propose it against the record that stands`);
  return old;
}

/** An agent that proposes sends what the record asks its person (VAN-0024); a person who writes a proposal in their own hand asks in their own words. */
function checkAsk(p: Principal, ref: string, status: string, ask: RecordAsk | null): void {
  if (isAgent(p) && status === 'proposed' && !ask) throw badRequest(`${ref} is proposed, so it waits on a person: send what it asks them, in plain words, with each choice's cost and your pick. ${ASK_SHAPE}`);
}

export function fieldsOf(row: PlacedRow): DecisionFields {
  return {
    title: row.title,
    status: row.status,
    decided_on: row.decided_on,
    updated_on: row.updated_on,
    deciders: row.deciders,
    authors: row.authors,
    owner: row.owner,
    context: row.context,
    decision: row.decision,
    design: row.design,
    said: row.said,
    words: row.words,
    words_of: row.words_of,
    batch: row.batch,
    ask: row.ask,
    consequences: row.consequences,
    alternatives: row.alternatives,
    related: row.related,
    position: row.position,
    supersedes_id: row.supersedes_id,
    superseded_by_id: row.superseded_by_id,
    inherits: row.inherits,
    retires: row.retires,
  };
}

