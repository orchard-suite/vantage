/**
 * The cutover of a mirror of tickets that sits under a team's own space
 * (VAN-3209): everything in it moves into that space, and the empty mirror
 * is archived. Its owner's press starts a job, and the mirror stays locked
 * until the job ends. The job works in steps, and each step moves what is
 * still in the mirror and nothing else, so a job that stops goes on from
 * where it was and never moves a thing twice:
 *
 *   1. wait for the pushes its connector sent before the press
 *   2. each item takes the next key of the space, a few hundred at a time
 *   3. the mirror's codes are retired: each still finds its item
 *   4. a type the space keeps one of joins the one there (`fold-merge.ts`)
 *   5. documents move, each type with its items, then lists the hub ships
 *   6. boards, dashboards, saved queries, and records move (`fold-settings.ts`)
 *   7. in one write the mirror unlocks, says where it went, and is archived
 */
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { audit } from '../audit.ts';
import { HttpError, badRequest } from '../http.ts';
import { isWiki } from '../tracking/mirrored.ts';
import { requireWorkspaceById, type WorkspaceRow } from '../authz.ts';
import { carryDocument, type Carrier } from '../areas/carry.ts';
import { incomingFiles } from '../documents/pages.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { rebuildStandards } from '../standards/publish.ts';
import { addFiler, type FilerRole, type SubjectKind } from '../filers.ts';
import { codeOf, spaceSeries } from '../tracking/codes.ts';
import { lockItems } from '../tracking/feed.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { jobOf, type KindRow } from '../tracking/kinds.ts';
import { withRequired } from '../tracking/labels.ts';
import { registerBuiltin } from '../tracking/register.ts';
import { stateIn } from '../tracking/rekind.ts';
import { intoSeries } from '../tracking/rekey.ts';
import type { EventData, ItemState } from '../tracking/state.ts';
import { append, HUB, stateById } from '../tracking/store.ts';
import { queueTargets } from '../tracking/target-queue.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { enqueue, type JobLog } from '../worker/jobs.ts';
import { documentMoves, foldPlan, foldText, typeMoves, type FoldPlan } from './fold-plan.ts';
import { labelsAcross, renameKindRefs, type Merge } from './fold-merge.ts';
import { foldSettings, readdressed } from './fold-settings.ts';
import { takeOverDesk } from './mirror-desk.ts';
import type { MirrorRow } from './mirror.ts';

/** Seconds between checks while the mirror's last pushes are still being written. */
const WAIT_SECONDS = 20;
/** The items one write moves. */
const BATCH = 200;

const foldKey = (workspaceId: string): string => `mirror-fold:${workspaceId}`;

/** The space a mirror's work moves into at its cutover: its sister, for a mirror of tickets under one. */
export const foldsInto = async (db: Db, ws: Pick<WorkspaceRow, 'sister_id'>, m: Pick<MirrorRow, 'tracker'>): Promise<WorkspaceRow | undefined> => (!isWiki(m.tracker) && ws.sister_id ? workspaceById(db, ws.sister_id) : undefined);

/** What a cutover would do, for whoever may do it: they write the team's space as well as own the mirror. */
export async function plannedFold(ctx: AppContext, p: Principal, ws: WorkspaceRow, m: MirrorRow): Promise<FoldPlan | undefined> {
  const sister = await foldsInto(ctx.db, ws, m);
  if (!sister) return undefined;
  // An archived space says so in the plan; one in service takes the work only from an author of it.
  if (!sister.disabled_at) await requireWorkspaceById(ctx.db, p, sister.id, 'author', { over: 'membership' });
  return foldPlan(ctx.db, ws, sister, m);
}

/** Starts the move, or goes on with one that stopped. Refused, with the plan, while something stands in its way. */
export async function startFold(ctx: AppContext, p: Principal, ws: WorkspaceRow, m: MirrorRow, plan: FoldPlan): Promise<void> {
  if (plan.blocks.length) throw new HttpError(409, foldText(plan), { plan });
  await ctx.db.transaction(async (tx) => {
    await tx.query('update workspace_mirrors set live = true, folding_at = coalesce(folding_at, now()), folding_by = $2, fold_error = null where workspace_id = $1', [ws.id, p.userId]);
    if (m.source_id) await tx.query('update sources set enabled = false, updated_at = now() where id = $1', [m.source_id]);
    // A press while the job waits or runs adds no second one beside it.
    if (!(await maybe(tx, "select 1 as x from jobs where dedupe_key = $1 and state in ('queued', 'running')", [foldKey(ws.id)]))) await enqueue(tx, { orgId: ws.org_id, kind: 'mirror-fold', payload: { workspaceId: ws.id }, dedupeKey: foldKey(ws.id) });
  });
  if (!m.folding_at) await audit(ctx.db, ctx.log, { orgId: ws.org_id, who: p.userId, what: 'workspace.mirror.fold', surface: p.surface, target: `workspace:${ws.id}`, details: { project: m.project, into: plan.into.slug, items: plan.items.length, documents: plan.documents.length } });
  ctx.log.info('workspace.mirror.fold', { workspaceId: ws.id, into: plan.into.slug, items: plan.items.length, again: m.folding_at !== null });
}

interface Fold {
  readonly ctx: AppContext;
  readonly m: MirrorRow;
  readonly from: WorkspaceRow;
  readonly to: WorkspaceRow;
  readonly by: Carrier;
}

export type FoldOutcome = 'moved' | 'waiting' | 'stopped' | 'not moving';

/** The mirror-fold job: every step in order, each on what is left. What stops it is kept for the mirror's owner. */
export async function runFold(ctx: AppContext, payload: Record<string, unknown>, jlog: JobLog): Promise<FoldOutcome> {
  const workspaceId = String(payload['workspaceId'] ?? '');
  const m = await maybe<MirrorRow>(ctx.db, 'select * from workspace_mirrors where workspace_id = $1', [workspaceId]);
  if (!m?.folding_at) return 'not moving';
  try {
    return await fold(ctx, m, jlog);
  } catch (err) {
    await ctx.db.query('update workspace_mirrors set fold_error = $2 where workspace_id = $1', [workspaceId, (err as Error).message.slice(0, 1000)]);
    throw err;
  }
}

async function fold(ctx: AppContext, m: MirrorRow, jlog: JobLog): Promise<FoldOutcome> {
  const from = (await workspaceById(ctx.db, m.workspace_id))!;
  const to = await foldsInto(ctx.db, from, m);
  if (!to) return 'not moving';
  const waits = m.source_id ? Number((await ctx.db.query<{ n: number }>("select count(*)::int as n from jobs where org_id = $1 and kind = 'ingest' and payload ->> 'sourceId' = $2 and state in ('queued', 'running')", [m.org_id, m.source_id]))[0]!.n) : 0;
  if (waits) {
    await enqueue(ctx.db, { orgId: m.org_id, kind: 'mirror-fold', payload: { workspaceId: from.id }, dedupeKey: foldKey(from.id), runAt: new Date(Date.now() + WAIT_SECONDS * 1000) });
    jlog.add('info', 'the last pushes are still being written; checking again', { pending: waits });
    return 'waiting';
  }
  // What the owner read may have changed since: a space archived, or a type someone built on another.
  const plan = await foldPlan(ctx.db, from, to, m);
  if (plan.blocks.length) {
    await ctx.db.query('update workspace_mirrors set fold_error = $2 where workspace_id = $1', [from.id, plan.blocks.join('; ').slice(0, 1000)]);
    jlog.add('warn', 'something stands in the way of the move; its owner settles it and switches over again', { blocks: plan.blocks });
    return 'stopped';
  }
  // Someone may have ended the move since the job was queued: from here on it cannot be.
  if (!(await ctx.db.query('update workspace_mirrors set fold_moving = true, fold_error = null where workspace_id = $1 and folding_at is not null returning 1 as x', [from.id])).length) return 'not moving';
  const who = m.folding_by ?? 'worker';
  const f: Fold = { ctx, m, from, to, by: { orgId: m.org_id, userId: who, who, surface: 'worker', why: `${from.slug} switched over from ${m.project}` } };
  const step = async <T>(what: string, run: () => Promise<T>): Promise<T> => {
    const done = await run();
    jlog.add('info', what, typeof done === 'number' ? { moved: done } : {});
    return done;
  };
  await step('items took their new keys', () => rekeyed(f));
  await step('its codes are retired', () => retired(f));
  const merges = (await typeMoves(ctx.db, from, to)).merges;
  for (const x of merges) await step(`${x.from.address} joined ${x.into.address}`, () => merged(f, x));
  await step('documents moved', () => documents(f, merges));
  await step('lists moved', () => builtins(f));
  await step('names follow', () => names(f));
  // The desk came whole when the kind that takes requests is one the mirror brought.
  const whole = (await maybe<KindRow>(ctx.db, 'select * from item_kinds where id = $1 and workspace_id = $2', [m.kind_id, to.id]))?.definition;
  const desk = whole !== undefined && jobOf(whole) === 'request';
  const moved = await step('boards, dashboards, saved queries, and records moved', () => foldSettings(ctx, f.by, from, to, desk));
  await finished(f, desk, { ...moved });
  jlog.add('info', `moved ${from.slug} into ${to.slug} and archived it`, { ...moved });
  ctx.log.info('mirror.fold.finished', { workspaceId: from.id, into: to.id, ...moved });
  return 'moved';
}

/** Gives the mirror's items the space's next keys, in the order they were made. */
async function rekeyed(f: Fold): Promise<number> {
  let moved = 0;
  for (;;) {
    const n = await f.ctx.db.transaction(async (tx) => {
      const series = await spaceSeries(tx, f.to.id);
      const ids = (await tx.query<{ id: string }>('select id from item_rows where workspace_id = $1 and series_id is distinct from $2 order by created_at, number, id limit $3', [f.from.id, series, BATCH])).map((r) => r.id);
      if (!ids.length) return 0;
      const done = await intoSeries(tx, f.m.org_id, ids, series);
      // An item that served what the mirror served serves what the team's space does; one set by hand stands.
      if (f.to.scope !== f.from.scope) for (const id of ids) await scoped(tx, f, id);
      return done.length;
    });
    if (!n) return moved;
    moved += n;
  }
}

async function scoped(tx: Db, f: Fold, id: string): Promise<void> {
  const s = (await stateById(tx, id, true))!;
  if (s.scope !== f.from.scope) return;
  const kind = (await maybe<Pick<KindRow, 'definition'>>(tx, 'select definition from item_kinds where id = $1', [s.kindId]))!;
  const members = await membersOf(tx, f.m.org_id, kind.definition);
  await append(tx, { orgId: f.m.org_id, itemId: id, before: s, data: { type: 'scoped', scope: f.to.scope }, actor: HUB, key: undefined, answer: `${s.key} serves ${f.to.scope ?? 'the whole estate'} now`, named: (x) => namedBy(kind.definition, x, members) });
}

/** Retires every code the mirror's items carried: each number is kept, and still finds its item (VAN-3144). */
async function retired(f: Fold): Promise<void> {
  await f.ctx.db.transaction(async (tx) => {
    const series = await spaceSeries(tx, f.to.id);
    const mine = (await tx.query<{ id: string }>('select id from key_series where workspace_id = $1', [f.from.id])).map((r) => r.id);
    if (!mine.length) return;
    await tx.query('update item_kinds set series_id = null where series_id = any($1::text[])', [mine]);
    await tx.query('update workspaces set series_id = null where series_id = any($1::text[])', [mine]);
    await tx.query('update key_codes set retired_at = coalesce(retired_at, now()), series_id = $2 where series_id = any($1::text[])', [mine, series]);
    // The numbers live on in the team's space, so they never go with the archived one.
    await tx.query('update key_series set workspace_id = $2 where id = any($1::text[])', [mine, f.to.id]);
  });
}

/** Saves a document's text as the hub, for the person who switched over. */
async function resave(f: Fold, documentId: string, message: string, change: (yaml: string) => string | undefined): Promise<void> {
  const doc = await documentById(f.ctx.db, documentId);
  const head = doc ? await headVersion(f.ctx.db, doc) : undefined;
  const yaml = head ? change(head.yaml) : undefined;
  if (!doc || !head || yaml === undefined || yaml === head.yaml) return;
  const r = await saveDocument(f.ctx, { orgId: doc.org_id, workspaceId: doc.workspace_id, documentId: doc.id, yaml, imports: head.imports, files: incomingFiles(f.ctx, doc.org_id, {}), message, expectedVersionId: head.id, authorUserId: f.m.folding_by, credit: 'carry', who: f.by.who, surface: 'worker' });
  if (r.status !== 'saved') throw badRequest(`${doc.slug} was not saved (${message}): ${stringify(r).slice(0, 400)}`);
}

/** Moves every item of a type into one the team's space has, its labels where that type keeps them. */
async function merged(f: Fold, x: Merge): Promise<number> {
  if (x.yaml && x.into.document_id) await resave(f, x.into.document_id, `gains what ${x.from.name} from ${f.m.project} holds: ${x.gains.join(', ')}`, () => x.yaml);
  const into = (await maybe<KindRow>(f.ctx.db, 'select * from item_kinds where id = $1', [x.into.id]))!;
  return rekinded(f, x.from, into, x);
}

/** Moves every item of a kind into another kind of the team's space, then has that kind answer to the first one's names. */
async function rekinded(f: Fold, from: KindRow, into: KindRow, x?: Merge): Promise<number> {
  let moved = 0;
  for (;;) {
    const n = await f.ctx.db.transaction(async (tx) => {
      const ids = (await tx.query<{ id: string }>('select id from item_rows where kind_id = $1 order by created_at, number, id limit $2', [from.id, BATCH])).map((r) => r.id);
      if (!ids.length) return 0;
      await lockItems(tx, ids);
      const members = await membersOf(tx, f.m.org_id, into.definition);
      const named = (s: ItemState) => namedBy(into.definition, s, members);
      for (const id of ids) {
        let s = (await stateById(tx, id, true))!;
        for (const data of across(s, from, into, f.to.id, x)) s = await append(tx, { orgId: f.m.org_id, itemId: id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved to ${into.address}`, named });
      }
      return ids.length;
    });
    if (!n) break;
    moved += n;
  }
  await f.ctx.db.transaction(async (tx) => {
    await tx.query('update key_codes set kind_id = $2 where kind_id = $1', [from.id, into.id]);
    await tx.query('update item_kinds set was = array_append(was, $2) where id = $1 and not ($2 = any(was))', [into.id, from.address]);
    // A type that took the items of the one that left as its parts takes them here.
    const holders = await tx.query<{ id: string; ids: string[] }>("select id, definition -> 'partIds' as ids from item_kinds where org_id = $1 and definition -> 'partIds' ? $2", [f.m.org_id, from.id]);
    for (const k of holders) await tx.query("update item_kinds set definition = jsonb_set(definition, '{partIds}', $2::jsonb) where id = $1", [k.id, JSON.stringify([...new Set(k.ids.map((i) => (i === from.id ? into.id : i)))])]);
  });
  return moved;
}

/** The events that move one item: its labels first, while its old type still reads them, so no rule of the new type takes the move for a change someone made. */
function across(s: ItemState, from: KindRow, into: KindRow, workspaceId: string, x: Merge | undefined): EventData[] {
  const { off, on } = x ? labelsAcross(x, s.labels) : { off: [], on: {} };
  const held = Object.fromEntries(Object.entries({ ...s.labels, ...on }).filter(([l]) => !off.includes(l)));
  const owed = Object.fromEntries(Object.entries(withRequired(into.definition, held)).filter(([l]) => !(l in held)));
  const labels = { ...Object.fromEntries(off.map((l) => [l, null])), ...on, ...owed };
  const at = stateIn(into, s.state, s.class);
  return [
    ...(Object.keys(labels).length ? [{ type: 'relabeled' as const, labels, version: into.version_id }] : []),
    // Its rank was among the mirror's items of its type, so it goes after the ranked ones there.
    ...(x && s.rank !== null ? [{ type: 'placed' as const, rank: null }] : []),
    { type: 'rekinded', kindId: into.id, from: from.id, state: at.id, class: at.class, workspaceId },
  ];
}

/** Moves every document but the ones whose type joined another, a type's before the pages that show it. */
async function documents(f: Fold, merges: readonly Merge[]): Promise<number> {
  const left = merges.flatMap((x) => (x.from.document_id ? [x.from.document_id] : []));
  const moves = await documentMoves(f.ctx.db, f.from, f.to, left);
  const kinds = new Set((await f.ctx.db.query<{ id: string }>('select document_id as id from item_kinds where workspace_id = $1 and document_id is not null', [f.from.id])).map((r) => r.id));
  // Its rules ran in the tracker until now: the hub's own count of them starts here.
  await f.ctx.db.query('update kind_rules set made_at = now(), changed_at = now() where kind_id in (select id from item_kinds where workspace_id = $1)', [f.from.id]);
  for (const d of [...moves.filter((x) => kinds.has(x.id)), ...moves.filter((x) => !kinds.has(x.id))]) await carryDocument(f.ctx, f.by, d.id, f.to, d.to);
  return moves.length;
}

/** Moves the items of each list the hub ships into the team's own, made there when it has none. */
async function builtins(f: Fold): Promise<number> {
  let moved = 0;
  for (const b of (await typeMoves(f.ctx.db, f.from, f.to)).builtins) {
    const into = b.into ?? (await f.ctx.db.transaction((tx) => registerBuiltin(tx, f.to, b.kind.builtin!, b.slug!, b.kind.name)));
    if (!into) throw badRequest(`${f.to.slug}/${b.slug} was taken while ${b.kind.address} moved there; switch over again`);
    moved += await rekinded(f, b.kind, into);
  }
  return moved;
}

/** Writes each type's new name where another type's file names it: its base, its parts, and what its rules file. */
async function names(f: Fold): Promise<number> {
  const to = await readdressed(f.ctx.db, f.from, f.to);
  const kinds = await f.ctx.db.query<{ document_id: string }>("select document_id from item_kinds where org_id = $1 and document_id is not null and workspace_id <> $2 and (workspace_id = $3 or strpos(definition::text, $4) > 0) order by address", [f.m.org_id, f.from.id, f.to.id, `${f.from.slug}/`]);
  const came = new Set((await f.ctx.db.query<{ id: string }>("select thing_id as id from thing_aliases where kind = 'document' and home_id = $1", [f.from.id])).map((r) => r.id));
  let n = 0;
  for (const k of kinds) {
    // A name with no space is one of the same space, so only a type that came along has one that may have changed.
    const now = (name: string): string | undefined => {
      if (name.includes('/')) return to.get(name.toLowerCase());
      return came.has(k.document_id) ? to.get(`${f.from.slug}/${name.toLowerCase()}`)?.split('/')[1] : undefined;
    };
    await resave(f, k.document_id, `types follow ${f.from.slug} into ${f.to.slug}`, (yaml) => renameKindRefs(yaml, now));
    n++;
  }
  return n;
}

/** Ends the move in one write, once nothing is left: the mirror unlocks, says where it went, and is archived. */
async function finished(f: Fold, desk: boolean, details: Record<string, unknown>): Promise<void> {
  const { from, to, m } = f;
  await f.ctx.db.transaction(async (tx) => {
    const left = Number((await tx.query<{ n: number }>('select count(*)::int as n from item_rows where workspace_id = $1', [from.id]))[0]!.n);
    if (left) throw badRequest(`${left} item${left === 1 ? '' : 's'} of ${from.slug} did not move; switch over again`);
    await tx.query("update workspace_mirrors set live = false, cut_by = (select id from users where id = folding_by), cut_at = now(), read_all = false, folding_at = null, folding_by = null, fold_moving = false, fold_error = null where workspace_id = $1", [from.id]);
    if (desk) {
      const door = await tx.query<{ subject_kind: SubjectKind; subject_id: string; role: FilerRole }>('select subject_kind, subject_id, role from filers where workspace_id = $1', [from.id]);
      for (const d of door) await addFiler(tx, m.org_id, to.id, d.subject_kind, d.subject_id, d.role);
      await takeOverDesk(tx, { org_id: m.org_id, workspace_id: to.id, kind_id: m.kind_id });
    } else await queueTargets(tx, m.org_id, to.id);
    await tx.query('update workspaces set folded_into = $2, disabled_at = now(), purge_after = null where id = $1', [from.id, to.id]);
    await rebuildStandards(f.ctx, tx, m.org_id, f.by.who);
    const code = await codeOf(tx, (await maybe<{ series_id: string }>(tx, 'select series_id from workspaces where id = $1', [to.id]))!.series_id);
    for (const at of [from.id, to.id]) await audit(tx, f.ctx.log, { orgId: m.org_id, who: f.by.who, what: 'workspace.mirror.folded', surface: 'worker', target: `workspace:${at}`, details: { project: m.project, from: from.slug, into: to.slug, code, ...details } });
  });
}
