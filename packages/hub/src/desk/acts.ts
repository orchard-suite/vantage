/**
 * What jobs did for a person (VAN-5022). A job's run that makes or moves a
 * thing on a person's behalf leaves an act, found by the run's fire, and
 * so does a run that ticks lines of an item's Done when, on the item's
 * owner's Desk (VAN-3129), and one that drops a task of its person's, with
 * the note that says why. A workspace job's run is read by the admins of
 * its workspace (VAN-5040). The person's Desk lists their runs since they
 * last looked, what each made, and each move or tick with Undo and Dismiss. Undo reverses the act as the
 * person's own; Dismiss keeps it and clears it; one left alone stays and
 * counts as accepted. Undos and dismissals are counted per template.
 */
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { realUserId, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { forbidden, notFound, HttpError } from '../http.ts';
import { requireWorkspaceById } from '../authz.ts';
import { inSession } from '../areas/area.ts';
import { documentById } from '../documents/repo.ts';
import { moveDocument } from '../documents/move.ts';
import { jobRuns, type JobRun } from '../jobs/meter.ts';
import { fireOf } from '../jobs/fire.ts';
import { passageBack, type PassageBack } from '../journal/passage.ts';
import { clip } from '../tracking/notices.ts';
import { undoRun } from '../tracking/undo.ts';
import type { ItemState } from '../tracking/state.ts';
import { runHref } from '../floor/words.ts';
import { overrides } from '../roles.ts';
import { workspaceById } from '../workspace-by-id.ts';

export type ActKind = 'made' | 'moved' | 'ticked' | 'dropped';

/** What reverses a move: the workspace the thing came from, and the slug it had there. */
export interface MoveBack {
  readonly workspace: string;
  readonly slug: string;
}

export interface NewAct {
  readonly kind: ActKind;
  /** What it did, as a sentence the Desk shows. */
  readonly title: string;
  readonly thing: string;
  readonly workspaceId: string;
  readonly undo?: MoveBack | PassageBack;
  /** Whose Desk it lands on, when not the run's person: the owner of an item it ticked. */
  readonly person?: string;
}


/** Keeps an act when the caller is a job's run; any other caller leaves none. One run names a thing once per kind. */
export async function recordAct(ctx: Pick<AppContext, 'db' | 'log' | 'metrics'>, db: Db, p: Principal, act: NewAct): Promise<void> {
  const fire = await fireOf(db, p);
  if (!fire) return;
  const made = await db.query(
    'insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id, undo) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (run, kind, thing) do nothing returning id',
    [randomId(), p.orgId, p.run, fire.install_id, fire.template, act.person ?? fire.person ?? p.userId, act.kind, act.title, act.thing, act.workspaceId, act.undo ? JSON.stringify(act.undo) : null],
  );
  if (!made.length) return;
  ctx.metrics.jobActs.add(1, { template: fire.template, outcome: act.kind });
  ctx.log.info('job.act', { run: p.run, template: fire.template, kind: act.kind, thing: act.thing });
}

/** Lines of an item's Done when a job's run ticked: an act on the item owner's Desk, one per item per run, that its owner can undo (VAN-3129). */
export async function tickedAct(ctx: Pick<AppContext, 'db' | 'log' | 'metrics'>, p: Principal, item: Pick<ItemState, 'id' | 'key' | 'title' | 'workspaceId' | 'owner'>): Promise<void> {
  if (!p.run) return;
  await recordAct(ctx, ctx.db, p, { kind: 'ticked', title: `Ticked lines of ${item.key} (${item.title})`, thing: `item:${item.id}`, workspaceId: item.workspaceId, ...(item.owner?.kind === 'user' ? { person: item.owner.id } : {}) });
}

/** The most of a drop's note its act shows; the whole note is on the task. */
const NOTE_SHOWN = 400;

/** A task a job's run dropped: an act on its person's Desk that says why, which they can undo. */
export async function droppedAct(ctx: Pick<AppContext, 'db' | 'log' | 'metrics'>, p: Principal, item: Pick<ItemState, 'id' | 'key' | 'title' | 'workspaceId'>, note: string): Promise<void> {
  await recordAct(ctx, ctx.db, p, { kind: 'dropped', title: `Dropped ${item.key} (${item.title}): ${clip(note, NOTE_SHOWN)}`, thing: `item:${item.id}`, workspaceId: item.workspaceId });
}

/** A dropped task came back: the run that dropped it leaves no act when it brought it back itself, and any other act of a drop is undone. */
export async function droppedBack(db: Db, p: Principal, itemId: string): Promise<void> {
  const thing = `item:${itemId}`;
  if (p.run) await db.query("delete from job_acts where org_id = $1 and kind = 'dropped' and thing = $2 and run = $3", [p.orgId, thing, p.run]);
  await db.query("update job_acts set undone_at = now() where org_id = $1 and kind = 'dropped' and thing = $2 and undone_at is null and dismissed_at is null", [p.orgId, thing]);
}

/** A document a job's run moved to another workspace: an act its person can undo. */
export async function movedAct(ctx: Pick<AppContext, 'db' | 'log' | 'metrics'>, p: Principal, doc: { readonly id: string; readonly name: string; readonly slug: string; readonly workspace_id: string }, to: { readonly id: string; readonly name: string }): Promise<void> {
  if (to.id === doc.workspace_id) return;
  await recordAct(ctx, ctx.db, p, { kind: 'moved', title: `Moved ${doc.name} into ${to.name}`, thing: `document:${doc.id}`, workspaceId: to.id, undo: { workspace: doc.workspace_id, slug: doc.slug } });
}

/** A journal passage a job's run moved into its person's area: an act its person can undo. */
export async function passageAct(ctx: Pick<AppContext, 'db' | 'log' | 'metrics'>, p: Principal, area: { readonly id: string; readonly name: string }, back: PassageBack): Promise<void> {
  const words = back.text.trim().split('\n')[0]!.replace(/^#+\s*/, '').slice(0, 80);
  const digest = createHash('sha256').update(back.text).digest('hex').slice(0, 12);
  await recordAct(ctx, ctx.db, p, { kind: 'moved', title: `Moved "${words}" from your journal of ${back.day} into ${area.name}`, thing: `passage:${area.id}/${back.day}/${digest}`, workspaceId: area.id, undo: back });
}

export interface Act {
  readonly id: string;
  readonly run: string;
  readonly template: string;
  readonly kind: ActKind;
  readonly title: string;
  readonly at: Date;
  /** Where the thing opens now. */
  readonly href: string;
  readonly undo: boolean;
  /** The person has neither undone nor dismissed it. */
  readonly open: boolean;
}

interface ActRow {
  readonly id: string;
  readonly org_id: string;
  readonly run: string;
  readonly template: string;
  readonly person: string;
  readonly kind: ActKind;
  readonly title: string;
  readonly thing: string;
  readonly workspace_id: string;
  readonly undo: MoveBack | PassageBack | null;
  readonly at: Date;
  readonly undone_at: Date | null;
  readonly dismissed_at: Date | null;
}

/** Where an act's thing opens: its document, its item, or its journal day, in the workspace it sits in now. */
async function hrefOf(db: Db, a: ActRow): Promise<string | undefined> {
  const [kind, id] = [a.thing.slice(0, a.thing.indexOf(':')), a.thing.slice(a.thing.indexOf(':') + 1)];
  if (kind === 'item') {
    const i = await maybe<{ key: string; wslug: string }>(db, 'select i.key, w.slug as wslug from items i join workspaces w on w.id = i.workspace_id where i.id = $1 and w.disabled_at is null', [id]);
    return i ? `/w/${encodeURIComponent(i.wslug)}/work/${encodeURIComponent(i.key)}` : undefined;
  }
  if (kind === 'document') {
    const d = await maybe<{ slug: string; wslug: string }>(db, 'select d.slug, w.slug as wslug from documents d join workspaces w on w.id = d.workspace_id where d.id = $1 and w.disabled_at is null', [id]);
    return d ? `/w/${encodeURIComponent(d.wslug)}/${encodeURIComponent(d.slug)}` : undefined;
  }
  // A journal day, or a passage of one: <workspace>/<day>, and for a passage its digest after that.
  const w = await workspaceById(db, a.workspace_id);
  return w && !w.disabled_at ? `/w/${encodeURIComponent(w.slug)}?tab=journal&day=${encodeURIComponent(id.split('/')[1] ?? '')}` : undefined;
}

/** The most acts and runs the Desk lists. */
export const ACTS_SHOWN = 30;

async function shown(db: Db, rows: readonly ActRow[]): Promise<Act[]> {
  const out: Act[] = [];
  for (const a of rows) {
    const href = await hrefOf(db, a);
    if (href) out.push({ id: a.id, run: a.run, template: a.template, kind: a.kind, title: a.title, at: a.at, href, undo: a.kind === 'ticked' || a.kind === 'dropped' || (a.kind === 'moved' && a.undo !== null), open: !a.undone_at && !a.dismissed_at });
  }
  return out;
}

/** The moves, ticks, and drops jobs made for the reader that they have neither undone nor dismissed, newest first. */
export async function openActs(ctx: Pick<AppContext, 'db'>, p: Principal): Promise<Act[]> {
  if (p.viewAs) return [];
  const rows = await ctx.db.query<ActRow>("select * from job_acts where person = $1 and kind in ('moved', 'ticked', 'dropped') and undone_at is null and dismissed_at is null order by at desc limit $2", [p.userId, ACTS_SHOWN]);
  return shown(ctx.db, rows);
}

/** One run of a job for the reader: how it ended, when, and what it made. */
export interface DeskRun {
  readonly run: string;
  readonly template: string;
  readonly at: Date;
  /** The runtime's word for how it stands; `sent` while the catalog says nothing of it, `held` or `refused` when it never ran. */
  readonly state: string;
  readonly made: readonly Act[];
  readonly moved: number;
  /** Where its report is kept, for a fenced job's run (VAN-2026). */
  readonly report: string | null;
  /** The run's page, once the run reached the hub. */
  readonly open: string | null;
  /** Its moves, ticks, and drops, still standing or not. */
  readonly moves: readonly Act[];
  /** How many of them the person undid. */
  readonly undone: number;
  /** It ran after the person last marked their runs seen; read only where the Desk lists runs it marks new. */
  readonly fresh?: boolean;
  /** The workspace a workspace job ran for, by name; null for a job that ran for the reader. */
  readonly space: string | null;
  /** Whether a person pressed for it, and whether the clock did: the two a person expects something from. */
  readonly hand: boolean;
  readonly timed: boolean;
  /** Why it never ran or waits: the hub's reason it refused or held the fire, the runtime's reason it holds the run back, or what stopped the hub sending it. */
  readonly why: string | null;
  /** What its runtime said of it in the catalog, once it took the run. */
  readonly runtime: Omit<JobRun, 'install' | 'person' | 'state' | 'at' | 'run'> | null;
}

type FireRow = { run: string; template: string; at: Date; held: string | null; refused: string | null; report: string | null; area: string | null; space: string | null; sent_at: Date | null; last_error: string | null; hand: boolean; timed: boolean; fresh?: boolean };

/**
 * The fires whose runs the reader sees ($1 the organization, $2 the
 * reader, $3 whether they are a Platform admin): their own job's, and a
 * workspace job's when they are an admin of its workspace, its owner or a
 * Platform admin (VAN-5040 point 8). A personal job's run, fenced or not, is
 * its person's alone.
 */
const FIRES = `select f.run, i.template, f.at, f.held, f.refused, f.report, f.sent_at, f.last_error, f.cause -> 'hand' is not null as hand, (f.cause -> 'schedule' is not null or f.cause -> 'night' is not null) as timed, case when f.person is null then w.name end as space, (select a.slug from workspaces a join workspaces h on h.id = a.area_of where h.owner_user_id = f.person and h.kind = 'personal' and a.disabled_at is null limit 1) as area
      from job_fires f join job_installs i on i.id = f.install_id join workspaces w on w.id = i.workspace_id
      where f.org_id = $1 and (f.person = $2 or (f.person is null and i.mode = 'workspace' and w.disabled_at is null and ($3::boolean or w.owner_user_id = $2)))`;

const firesFor = (p: Principal): [string, string, boolean] => [p.orgId, p.userId, overrides(p)];

/** The runs of these fires as the Desk lists them: how each stands, what it made, and its page once the run reached the hub. Without the catalog, a run's state is only the hub's own word for it. */
async function asRuns(ctx: AppContext, p: Principal, fires: readonly FireRow[], readCatalog = true): Promise<DeskRun[]> {
  if (!fires.length) return [];
  const ids = fires.map((f) => f.run);
  // A workspace job's run is its admins' to read whole: every act it left, whoever's Desk it landed on.
  const spaces = fires.filter((f) => f.space !== null).map((f) => f.run);
  const [acts, catalog, seen, talks] = await Promise.all([
    ctx.db.query<ActRow>('select * from job_acts where run = any($2::text[]) and (person = $1 or run = any($3::text[])) order by at', [p.userId, ids, spaces]),
    readCatalog ? jobRuns(ctx, p.orgId) : undefined,
    ctx.db.query<{ id: string }>('select id from runs where org_id = $1 and id = any($2::text[])', [p.orgId, ids]),
    // The conversation a sent fire runs as, at work or failed: its host tells the catalog only when a turn ends, and never when its sandbox did not open.
    ctx.db.query<{ job_run: string; state: 'working' | 'failed'; error: string | null }>(
      `select c.job_run, c.state, (select e.body ->> 'error' from sprout_events e where e.conversation_id = c.id and e.body ->> 'kind' = 'turn.ended' order by e.seq desc limit 1) as error
         from sprout_conversation_rows c where c.org_id = $1 and c.job_run = any($2::text[]) and c.state in ('working', 'failed')`,
      [p.orgId, ids],
    ),
  ]);
  const told = new Map((catalog?.rows ?? []).filter((r) => r.run).map((r) => [r.run!, r]));
  const talk = new Map(talks.map((t) => [t.job_run, t]));
  const pages = new Set(seen.map((r) => r.id));
  const out: DeskRun[] = [];
  for (const f of fires) {
    const mine = acts.filter((a) => a.run === f.run);
    const c = told.get(f.run);
    // A sent fire's conversation says why it failed, whether or not the meter counted it yet.
    const t = f.sent_at ? talk.get(f.run) : undefined;
    out.push({
      run: f.run,
      template: f.template,
      at: f.at,
      state: f.refused ? 'refused' : f.held ? 'held' : (c?.state ?? t?.state ?? 'sent'),
      made: await shown(ctx.db, mine.filter((a) => a.kind === 'made')),
      moved: mine.filter((a) => a.kind !== 'made').length,
      report: f.report && f.area ? `/w/${encodeURIComponent(f.area)}/${encodeURIComponent(f.report)}` : null,
      open: pages.has(f.run) ? runHref(f.run) : null,
      moves: await shown(ctx.db, mine.filter((a) => a.kind !== 'made')),
      undone: mine.filter((a) => a.undone_at).length,
      ...(f.fresh !== undefined ? { fresh: f.fresh } : {}),
      space: f.space,
      hand: f.hand,
      timed: f.timed,
      // A fire the hub could not send yet waits on what its last try met, such as the runtime's line being down.
      why: f.refused ?? f.held ?? c?.held ?? (!c && !f.sent_at ? f.last_error : t?.state === 'failed' ? t.error : null),
      runtime: c ? { cost: c.cost, started: c.started, ended: c.ended, summary: c.summary, url: c.url, log: c.log, held: c.held } : null,
    });
  }
  return out;
}

/** The reader's job runs of the last `days` days, newest first, each marked fresh when it ran after they last looked. */
export async function recentRuns(ctx: AppContext, p: Principal, days: number, limit: number): Promise<DeskRun[]> {
  if (p.viewAs) return [];
  const fires = await ctx.db.query<FireRow>(
    `select x.*, x.at > coalesce((select at from desk_looks where user_id = $6), '-infinity') as fresh from (${FIRES} and f.at > now() - make_interval(days => $4) order by f.at desc limit $5) x`,
    [...firesFor(p), days, limit, realUserId(p)],
  );
  return asRuns(ctx, p, fires);
}

/**
 * The reader's job runs between two instants, oldest first, read from the hub's own rows alone, so a page draws them
 * before the catalog answers. The journal job runs after every turn and writes the journal, so its runs are left out
 * before the limit counts them.
 */
export async function runsBetween(ctx: AppContext, p: Principal, start: Date, end: Date, limit: number): Promise<DeskRun[]> {
  // An admin viewing as the person reads their runs as they do; what a run kept in their area stays theirs (deliveriesOf).
  const fires = await ctx.db.query<FireRow>(
    `select x.*, x.at > coalesce((select at from desk_looks where user_id = $7), '-infinity') as fresh from (${FIRES} and i.trigger ->> 'on' is distinct from 'turns' and f.at >= $4 and f.at < $5 order by f.at limit $6) x`,
    [...firesFor(p), start, end, limit, p.userId],
  );
  return asRuns(ctx, p, fires, false);
}

/** Whether the reader sees a run: theirs, or a workspace job's they are an admin of. */
async function seesRun(db: Db, p: Principal, run: string): Promise<boolean> {
  return !p.viewAs && (await db.query(`${FIRES} and f.run = $4`, [...firesFor(p), run])).length > 0;
}

/** One of the reader's job runs, or a 404: a run is read only by the person it ran for, or by the admins of the workspace a workspace job ran for. */
export async function deskRun(ctx: AppContext, p: Principal, run: string): Promise<DeskRun> {
  const fires = p.viewAs ? [] : await ctx.db.query<FireRow>(`${FIRES} and f.run = $4`, [...firesFor(p), run]);
  const [r] = await asRuns(ctx, p, fires);
  if (!r) throw notFound('job run');
  return r;
}

/** The reader has seen their runs: the Desk lists only later ones from here. */
export async function look(db: Db, p: Principal): Promise<void> {
  await db.query('insert into desk_looks (user_id, at) values ($1, now()) on conflict (user_id) do update set at = excluded.at', [realUserId(p)]);
}

async function mine(db: Db, p: Principal, id: string): Promise<ActRow> {
  const a = await maybe<ActRow>(db, 'select * from job_acts where id = $1 and org_id = $2', [id, p.orgId]);
  if (!a || p.viewAs || (a.person !== p.userId && !(await seesRun(db, p, a.run)))) throw notFound('act');
  if (!inSession(p)) throw forbidden('an act is undone or dismissed by its person, or an admin of the space its job ran for, in their own session');
  if (a.undone_at || a.dismissed_at) throw new HttpError(409, `this act was already ${a.undone_at ? 'undone' : 'dismissed'}`);
  return a;
}

/** Undoes a move or a run's ticks as the person's own act: the thing goes back where it came from, or the lines open again. */
export async function undoAct(ctx: AppContext, p: Principal, id: string, who: string): Promise<{ href: string; line?: string }> {
  const a = await mine(ctx.db, p, id);
  if (a.kind === 'dropped') {
    const answer = await undoRun(ctx, p, a.run, { item: a.thing.slice('item:'.length), only: 'moved', vouched: true }, undefined);
    // The write that brings the task back marks its act undone; one that changed nothing says why.
    if (answer.status === 'unchanged') throw new HttpError(409, answer.line);
    told(ctx, p, a);
    return { href: (await hrefOf(ctx.db, a)) ?? '/', line: answer.line };
  }
  if (a.kind === 'ticked') {
    // The act is the person's leave to undo it: the ticks the run made on this one item, and the finish they caused.
    const answer = await undoRun(ctx, p, a.run, { item: a.thing.slice('item:'.length), only: 'ticked', vouched: true }, undefined);
    await undone(ctx, p, a);
    return { href: (await hrefOf(ctx.db, a)) ?? '/', line: answer.line };
  }
  if (a.kind !== 'moved' || !a.undo) throw new HttpError(409, 'only a move, a tick, or a drop is undone');
  if ('text' in a.undo) {
    const home = await passageBack(ctx, p, a.workspace_id, a.undo);
    await undone(ctx, p, a);
    return { href: `/w/${encodeURIComponent(home.slug)}?tab=journal&day=${a.undo.day}` };
  }
  const doc = await documentById(ctx.db, a.thing.slice('document:'.length));
  if (!doc) throw notFound('the thing it moved');
  await requireWorkspaceById(ctx.db, p, doc.workspace_id, 'author');
  const back = await requireWorkspaceById(ctx.db, p, a.undo.workspace, 'author');
  const moved = await moveDocument(ctx, { orgId: p.orgId, userId: p.userId, who, surface: p.surface, inSession: true, carried: true }, doc, { workspace: back, slug: a.undo.slug });
  await undone(ctx, p, a);
  return { href: `/w/${encodeURIComponent(back.slug)}/${encodeURIComponent(moved.slug)}` };
}

async function undone(ctx: AppContext, p: Principal, a: ActRow): Promise<void> {
  await ctx.db.query('update job_acts set undone_at = now() where id = $1', [a.id]);
  told(ctx, p, a);
}

/** Counts an act's undo for its template, and logs it. */
function told(ctx: Pick<AppContext, 'log' | 'metrics'>, p: Principal, a: ActRow): void {
  ctx.metrics.jobActs.add(1, { template: a.template, outcome: 'undone' });
  ctx.log.info('job.act.undone', { act: a.id, template: a.template, by: p.userId });
}

/** Dismisses an act: it stays as the job left it, and leaves the Desk. */
export async function dismissAct(ctx: AppContext, p: Principal, id: string): Promise<void> {
  const a = await mine(ctx.db, p, id);
  await ctx.db.query('update job_acts set dismissed_at = now() where id = $1', [a.id]);
  ctx.metrics.jobActs.add(1, { template: a.template, outcome: 'dismissed' });
  ctx.log.info('job.act.dismissed', { act: a.id, template: a.template, by: p.userId });
}

/** What became of a template's moves, ticks, and drops: how many it made, and how many a person undid or dismissed. The rest stand, accepted. */
export interface ActCount {
  readonly moved: number;
  readonly undone: number;
  readonly dismissed: number;
}

export async function actCounts(db: Db, orgId: string): Promise<Map<string, ActCount>> {
  const rows = await db.query<{ template: string; moved: number; undone: number; dismissed: number }>(
    "select template, count(*)::int as moved, count(undone_at)::int as undone, count(dismissed_at)::int as dismissed from job_acts where org_id = $1 and kind in ('moved', 'ticked', 'dropped') group by template",
    [orgId],
  );
  return new Map(rows.map((r) => [r.template, { moved: r.moved, undone: r.undone, dismissed: r.dismissed }]));
}
