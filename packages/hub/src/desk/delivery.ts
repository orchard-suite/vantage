/**
 * What a job's run made for its person: its delivery (VAN-5040). A
 * delivery is read from the hub's own record of the run, never stored a
 * second time: the item events the run wrote (notes, measures, files,
 * items it filed), the pages it made, its moves, ticks, and drops, and its
 * report. The Desk's Delivered part, the Timeline's line for the run,
 * and the notice that tells its person all read it here. The page a run
 * gave an item as its showcase is no delivery (VAN-3143): it is read from
 * the showcases list and taken away on its item. A workspace
 * job's delivery is its workspace's admins' (VAN-5040 point 8): each of
 * them reads it, is told of it, and may undo it. A run that made nothing
 * delivers nothing.
 */
import { agentAct, usedGrant } from '../grants/write.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { realUserId } from '../auth/principal.ts';
import { protects } from '../authz.ts';
import { forbidden } from '../http.ts';
import { eventOf, keyed, runKeys, runOfEvent } from '../models/event-keys.ts';
import type { EventData } from '../tracking/state.ts';
import { planLines, undoPlan, undoRun } from '../tracking/undo.ts';
import { runStand, unrun } from '../jobs/run-state.ts';
import { INBOX } from '../web/desk-model.ts';
import { deskRun, runsBetween, undoAct, type Act, type DeskRun } from './acts.ts';

export type ThingKind = 'note' | 'measure' | 'move' | 'file' | 'filed' | 'page' | 'report';

/** One thing a run made, one tap away. */
export interface Thing {
  readonly kind: ThingKind;
  readonly title: string;
  readonly href: string;
}

/** A run's delivery: what it made, its moves, ticks, and drops still open, and whether the reader opened it. */
export interface Delivery {
  readonly run: string;
  readonly template: string;
  readonly at: Date;
  readonly state: string;
  readonly things: readonly Thing[];
  /** Its moves, ticks, and drops the reader has neither undone nor dismissed, each with its own Undo and Dismiss. */
  readonly acts: readonly Act[];
  /** How many acts it left (moves of things other than items, ticks, and drops of tasks), open or not. */
  readonly moved: number;
  /** What it made, in plain words: "3 notes, 1 measure, a page". */
  readonly words: string;
  /** The reader has not opened it. */
  readonly fresh: boolean;
  /** The workspace a workspace job ran for, by name; null for the reader's own job. */
  readonly space: string | null;
  /** A person pressed for it. */
  readonly hand: boolean;
  /** Shown to an admin viewing as its person, it made something in an area that protects (VAN-2023): what it was stays its person's, and only that it ran, when, and how much it made shows. */
  readonly kept: boolean;
}

/** The item event types a delivery shows, and the thing each is. */
const SHOWN: Readonly<Record<string, ThingKind>> = { noted: 'note', measured: 'measure', moved: 'move', attached: 'file', created: 'filed' };

/** Where a run's delivery opens: the Inbox, its Delivered part, that run. */
export const deliveryHref = (run: string): string => `${INBOX}?part=delivered&run=${encodeURIComponent(run)}`;

const itemHref = (slug: string, key: string): string => `/w/${encodeURIComponent(slug)}/work/${encodeURIComponent(key)}`;

type Row = { run: string; data: EventData; key: string; title: string; slug: string };

/** The things each run wrote on items, one per kind and item, oldest first. A task it dropped is an act with its own Undo, so its move is none of them. */
async function itemThings(db: Db, orgId: string, runs: readonly string[]): Promise<Map<string, Thing[]>> {
  const out = new Map<string, Thing[]>();
  if (!runs.length) return out;
  const rows = await db.query<Row>(
    `select er.run, e.data, i.key, i.title, w.slug from ${keyed('$1', runKeys('$2'), true)} k ${eventOf('k', 'e')} ${runOfEvent('e', 'er')}
       join items i on i.id = e.item_id join workspaces w on w.id = i.workspace_id and w.disabled_at is null
      where e.type = any($3::text[]) and not exists (select 1 from undone_events u where u.event_id = e.id)
        and not (e.type = 'moved' and e.data ->> 'class' = 'parked' and exists (select 1 from job_acts a where a.run = er.run and a.kind = 'dropped' and a.thing = 'item:' || e.item_id)) order by e.position`,
    [orgId, runs, [...Object.keys(SHOWN), 'showcased']],
  );
  // The file a run named as an item's showcase, which its attaching does not deliver.
  const page = (run: string, key: string, fileId: string): string => `${run} ${key} ${fileId}`;
  const pages = new Set(rows.flatMap((r) => (r.data.type === 'showcased' && r.data.verdict === 'made' ? [page(r.run, r.key, r.data.fileId)] : [])));
  const seen = new Set<string>();
  for (const r of rows) {
    const kind = SHOWN[r.data.type];
    if (!kind || (r.data.type === 'attached' && pages.has(page(r.run, r.key, r.data.fileId)))) continue;
    const name = r.data.type === 'attached' ? r.data.name : r.data.type === 'moved' ? `${r.key} (${r.title}) to ${r.data.to}` : `${r.key} (${r.title})`;
    const id = `${r.run} ${kind} ${r.key} ${name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.set(r.run, [...(out.get(r.run) ?? []), { kind, title: name, href: itemHref(r.slug, r.key) }]);
  }
  return out;
}

const count = (n: number, one: string, many: string): string => `${n === 1 ? 'a' : n} ${n === 1 ? one : many}`;

/** What a run made, in plain words, the way its fold and its notice say it: its things, how many acts it left, and how many of those dropped a task. */
export function deliveryWords(things: readonly Thing[], acts: number, dropped: number): string {
  const n = (k: ThingKind): number => things.filter((t) => t.kind === k).length;
  const moved = acts - dropped;
  const parts = [
    n('note') ? count(n('note'), 'note', 'notes') : '',
    n('measure') ? count(n('measure'), 'measure', 'measures') : '',
    n('filed') ? count(n('filed'), 'new item', 'new items') : '',
    n('page') ? count(n('page'), 'page', 'pages') : '',
    n('file') ? count(n('file'), 'file', 'files') : '',
    dropped ? count(dropped, 'dropped task', 'dropped tasks') : '',
    n('move') + moved ? count(n('move') + moved, 'move', 'moves') : '',
    n('report') ? 'its report' : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'nothing';
}

/** Runs the reader opened, of these. */
async function opened(db: Db, userId: string, runs: readonly string[]): Promise<Set<string>> {
  if (!runs.length) return new Set();
  const rows = await db.query<{ run: string }>('select run from delivery_looks where user_id = $1 and run = any($2::text[])', [userId, runs]);
  return new Set(rows.map((r) => r.run));
}

/** The deliveries of these runs, newest first; a run that made nothing is left out. */
export async function deliveriesOf(ctx: Pick<AppContext, 'db'>, p: Principal, runs: readonly DeskRun[]): Promise<Delivery[]> {
  const ids = runs.map((r) => r.run);
  // Read as its person reads it: an admin viewing as them sees what is new to them (VAN-2023).
  const [items, looked] = await Promise.all([itemThings(ctx.db, p.orgId, ids), opened(ctx.db, p.userId, ids)]);
  const all = runs.map((r) => ({
    r,
    things: [
      ...(items.get(r.run) ?? []),
      ...r.made.map((m): Thing => ({ kind: 'page', title: m.title, href: m.href })),
      ...(r.report ? [{ kind: 'report' as const, title: 'Report', href: r.report }] : []),
    ],
  }));
  const fenced = p.viewAs ? await protectedSlugs(ctx.db, p.orgId, all.flatMap(({ r, things }) => [...things.map((t) => t.href), ...r.moves.map((a) => a.href)])) : new Set<string>();
  const hides = (href: string): boolean => fenced.has(slugOf(href) ?? '');
  const out: Delivery[] = [];
  for (const { r, things } of all) {
    if (!things.length && !r.moves.length) continue;
    const kept = Boolean(p.viewAs) && (Boolean(r.report) || things.some((t) => hides(t.href)) || r.moves.some((a) => hides(a.href)));
    const shown = kept ? things.map((t): Thing => (t.kind === 'report' || hides(t.href) ? { kind: t.kind, title: KEPT, href: '' } : t)) : things;
    const acts = r.moves.filter((a) => a.open).map((a) => (kept && hides(a.href) ? { ...a, title: KEPT, href: '' } : a));
    out.push({ run: r.run, template: r.template, at: r.at, state: r.state, things: shown, acts, moved: r.moves.length, words: deliveryWords(things, r.moves.length, r.moves.filter((a) => a.kind === 'dropped').length), fresh: Boolean(r.fresh) && !looked.has(r.run), space: r.space, hand: r.hand, kept });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** What an admin viewing as a person reads in place of a thing kept in their area. */
const KEPT = 'kept for its person';

/** The workspace a hub link opens in. */
const slugOf = (href: string): string | undefined => {
  const m = /^\/w\/([^/?#]+)/.exec(href);
  return m ? decodeURIComponent(m[1]!) : undefined;
};

/** Of the workspaces these links open in, the areas that protect what they hold. */
async function protectedSlugs(db: Db, orgId: string, hrefs: readonly string[]): Promise<Set<string>> {
  const slugs = [...new Set(hrefs.flatMap((h) => slugOf(h) ?? []))];
  if (!slugs.length) return new Set();
  const rows = await db.query<{ slug: string; area_of: string | null; level: string }>('select slug, area_of, level from workspaces where org_id = $1 and slug = any($2::text[])', [orgId, slugs]);
  return new Set(rows.filter((w) => protects(w)).map((w) => w.slug));
}

/** Whether a link opens a day of a journal. */
export const isJournal = (href: string): boolean => href.includes('?tab=journal');

/** A run that only wrote the journal: the journal shows what it did, so it is no delivery beside it. */
const onlyJournal = (d: Delivery): boolean => d.things.length > 0 && d.things.every((t) => isJournal(t.href)) && !d.acts.length;

/** What a stretch of the reader's days made: the deliveries, newest first, and each run they expected something of that ended with nothing, when no later run of its job made up for it. */
export interface MadeBetween {
  readonly delivered: readonly Delivery[];
  readonly missed: readonly DeskRun[];
}

/**
 * The reader's deliveries of runs between two instants, and what did not come: what the day's Made for you lane
 * reads (VAN-5071). The journal's own writing is never one of them, whatever else the journal job's run noted on the
 * way: it has marks of its own.
 */
export async function madeBetween(ctx: AppContext, p: Principal, start: Date, end: Date, limit: number): Promise<MadeBetween> {
  const runs = await runsBetween(ctx, p, start, end, limit);
  const all = await deliveriesOf(ctx, p, runs);
  const same = (a: { template: string; space: string | null }, b: { template: string; space: string | null }): boolean => a.template === b.template && a.space === b.space;
  const missed = runs.filter((r) => {
    const s = runStand(r.state);
    return (r.hand || r.timed) && (s === 'failed' || unrun(s)) && !all.some((d) => d.run === r.run || (same(d, r) && d.at > r.at)) && !runs.some((o) => same(o, r) && o.at > r.at);
  });
  return { delivered: all.filter((d) => !onlyJournal(d)), missed };
}

/** The deliveries alone: what Today's Delivered and the journal's day read. */
export const deliveredBetween = async (ctx: AppContext, p: Principal, start: Date, end: Date, limit: number): Promise<readonly Delivery[]> => (await madeBetween(ctx, p, start, end, limit)).delivered;

/** A delivery as one mark: the one thing it made, which opens that thing, else what it made in words (\"made a page, 3 moves\"), which open the delivery in the Inbox. */
export function deliveryMark(d: Pick<Delivery, 'run' | 'template' | 'things' | 'words'>): { readonly title: string; readonly href: string } {
  const [only] = d.things.length === 1 ? d.things : [];
  return only && only.href ? { title: only.kind === 'report' ? `${d.template} report` : only.title, href: only.href } : { title: `made ${d.words}`, href: deliveryHref(d.run) };
}

/** What one run delivered, for its notice: the words, or undefined when it made nothing. A person's job counts the acts on their Desk; a workspace job (no person) counts every act it left. */
export async function deliveredWords(db: Db, orgId: string, person: string | null, run: string, report: boolean): Promise<string | undefined> {
  const [items, acts] = await Promise.all([
    itemThings(db, orgId, [run]),
    db.query<{ kind: string; title: string }>('select kind, title from job_acts where run = $2 and ($1::text is null or person = $1)', [person, run]),
  ]);
  const things: Thing[] = [
    ...(items.get(run) ?? []),
    ...acts.filter((a) => a.kind === 'made').map((a): Thing => ({ kind: 'page', title: a.title, href: '' })),
    ...(report ? [{ kind: 'report' as const, title: 'Report', href: '' }] : []),
  ];
  const left = acts.filter((a) => a.kind !== 'made');
  return things.length || left.length ? deliveryWords(things, left.length, left.filter((a) => a.kind === 'dropped').length) : undefined;
}

/** The reader opened a delivery: it is no longer new. */
export async function lookAt(ctx: AppContext, p: Principal, run: string): Promise<void> {
  await deskRun(ctx, p, run);
  await ctx.db.query('insert into delivery_looks (user_id, run, at) values ($1, $2, now()) on conflict (user_id, run) do update set at = excluded.at', [realUserId(p), run]);
}

/** What undoing a whole delivery would take back, in lines, and whether anything would go back at all. */
export interface UndoPreview {
  readonly lines: readonly string[];
  readonly undoable: boolean;
}

/** What undoing a whole delivery takes back, before it does. A run that only wrote notes and pages has nothing to take back, and says so. */
export async function undoPreview(ctx: AppContext, p: Principal, run: string): Promise<UndoPreview> {
  const r = await deskRun(ctx, p, run);
  // A run that never reached the hub changed no item; only its moves go back. Reading it on the Desk is the leave to undo it.
  const plan = r.open ? await undoPlan(ctx, p, run, undefined, { vouched: true }) : undefined;
  const changes = plan?.changes.filter((c) => c.reverse).length ?? 0;
  const items = plan ? planLines(run, plan.changes, plan.more, false).slice(changes ? 0 : 1) : [];
  const moves = r.moves.filter((a) => a.open && a.kind === 'moved' && a.undo).map((a) => `would put back: ${a.title}`);
  const undoable = changes + moves.length > 0;
  return { lines: [...items, ...moves, ...(undoable ? [] : ['Nothing it did can be undone: what it wrote and made stays.'])], undoable };
}

/**
 * Takes back a whole run as the reader's own act (VAN-5019): every change
 * it made on items, and each move it made that can go back. What a run
 * said on items (its notes) and the pages it made stay, as an undo of a
 * run leaves talk as it was. The one who reads it on their Desk may undo
 * it: its person, or an admin of the workspace its job ran for, and the
 * undo is in their name.
 */
export async function undoDelivery(ctx: AppContext, p: Principal, run: string, who: string, key: string | undefined): Promise<string[]> {
  const grant = await agentAct(ctx, p, 'undo-run', "undoing a run is a person's act; an agent or an app never makes it");
  const r = await deskRun(ctx, p, run);
  const lines = r.open ? [(await undoRun(ctx, p, run, { vouched: true }, key)).line] : [];
  for (const a of r.moves.filter((x) => x.open)) {
    if (a.kind === 'ticked') await ctx.db.query('update job_acts set undone_at = now() where id = $1 and undone_at is null', [a.id]);
    // A drop's act closes in the write that brings its task back, so one the undo left alone keeps its Undo.
    else if (a.kind === 'moved' && a.undo) lines.push(`put back: ${(await undoAct(ctx, p, a.id, who)).href}`);
  }
  await usedGrant(ctx, p, grant, `undid run ${run}`);
  return lines;
}
