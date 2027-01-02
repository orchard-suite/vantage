/**
 * The Inbox's model and routes (VAN-5017, VAN-5044). `/inbox` is the
 * Inbox, read by `deskModel`, with the open row's stage inside it; a move
 * from row to row reads only that stage, by `deskCard`. An old
 * Desk address names a lane as its tab, or Mentioned; each reads as the
 * Inbox tab that holds it now.
 */
import { isPlanStarted } from '../tracking/notices.ts';
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { HttpError } from '../http.ts';
import { spaceName } from './library.ts';
import { unansweredMentions } from '../desk/read.ts';
import { deskOf } from '../desk/held.ts';
import { LANES, type Desk, type DeskRow, type Lane } from '../desk/queue.ts';
import { isAsk } from '../desk/words.ts';
import { upkeepBatches } from '../desk/upkeep.ts';
import { lineId, linesOf, lineSize, setAt, type Line } from '../desk/stack.ts';
import { stackView } from './desk-stack.ts';
import { setView } from './desk-set.ts';
import { WORK_LIST } from './orchestrate-work-model.ts';
import { openWork } from './orchestrate-work.ts';
import { choicesOf, untilText } from '../desk/snooze.ts';
import { snoozeOf, spaceOf } from '../desk/snoozed-view.ts';
import { stageOf } from '../desk/stage.ts';
import { sproutPickOf } from '../sprout/desk-read.ts';
import type { Mine } from '../tracking/mine.ts';
import { askedBy, askedCount } from '../tracking/asked.ts';
import { openActs, recentRuns } from '../desk/acts.ts';
import { deliveriesOf } from '../desk/delivery.ts';
import { PANEL_DAYS, shippedLately, TIMELINE_SHOWN, timelineOf } from '../desk/panel.ts';
import { personNotifications, type NotificationRow } from '../notify/notify.ts';
import { floorGroups, floorRuns } from '../floor/read.ts';
import { forWhom, noticeParts, spoken } from './marks.ts';
import { loadText } from '../people/load.ts';
import { adminAsks } from '../desk/admin-asks.ts';
import { stageView } from './desk-stage.ts';
import { INBOX_TABS, INBOX_VIEWS, rowsOf, type DeskModel, type InboxTab, type InboxView, type Told } from './desk-model.ts';
import type { DeskCard, StageAt } from './desk-stage-model.ts';

/** The Inbox tab an address names, an old Desk tab among them: a lane of asks, upkeep (`check`), or Mentioned. */
export function tabOf(asked: string | undefined): { readonly tab: InboxTab; readonly lane?: Lane } {
  const tab = INBOX_TABS.find((t) => t === asked);
  if (tab) return { tab };
  if (asked === 'mentioned') return { tab: 'updates' };
  if (asked === 'check') return { tab: 'upkeep' };
  const lane = LANES.find((l) => l === asked && isAsk(l));
  return lane ? { tab: 'needs', lane } : { tab: 'needs' };
}

/** An old Inbox address of work that asks nothing (what to start, what the reader waits on): the List holds it now. */
export const leftInbox = (tab: string | undefined, lane: string | undefined): boolean => tab === 'waits' || tab === 'start' || lane === 'start';

/** How long a notice stays on the Desk. */
const TOLD_DAYS = 7;
/** The most notices the Desk lists. */
const TOLD_SHOWN = 8;

const namesOf = (workspaces: readonly AccessibleWorkspace[], userId: string): ((slug: string) => string) => {
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, userId)]));
  return (slug) => names.get(slug) ?? slug;
};

/** The page a notice's link opens, for the news of a plan. */
function planAt(body: string): Pick<Told, 'plan'> {
  const link = body.split('\n').at(-1)?.trim() ?? '';
  return URL.canParse(link) ? { plan: new URL(link).pathname } : {};
}

/** What the hub told the reader this week, folded: notices about one thing fold into its newest. */
export function toldOf(rows: readonly NotificationRow[], now: number): Told[] {
  const folded = new Map<string, { readonly x: NotificationRow; readonly n: ReturnType<typeof noticeParts>; count: number }>();
  for (const x of rows.filter((t) => now - t.created_at.getTime() < TOLD_DAYS * 86_400_000)) {
    const n = noticeParts(spoken(forWhom(x.title)));
    const id = n.key || x.title;
    const had = folded.get(id);
    if (had) had.count++;
    else folded.set(id, { x, n, count: 1 });
  }
  return [...folded.values()].slice(0, TOLD_SHOWN).map(({ x, n, count }) => ({
    outcome: n.outcome,
    line: `${n.key ? `${n.said ? `${n.said} ` : ''}${n.key}` : n.said || spoken(forWhom(x.body.split('\n')[0] ?? ''))}${count > 1 ? `, ${count} notices` : ''}`,
    at: x.created_at.toISOString(),
    ...(isPlanStarted(x.title) ? planAt(x.body) : {}),
  }));
}

/** A row's stage, or the line that says it stopped waiting. */
async function stageAt(ctx: AppContext, p: Principal, desk: Desk, m: Mine, lines: readonly Line[], line: Line | undefined, workspaces: readonly AccessibleWorkspace[]): Promise<StageAt> {
  if (!line) return { empty: true, gone: false };
  const list = lines.flatMap((l): readonly DeskRow[] => (l.stack ? l.stack.rows : [l.row]));
  if (line.stack) {
    const at = list.indexOf(line.stack.rows[0]!) + 1;
    const offered = [...new Set(line.stack.rows.flatMap((r) => spaceOf(r, workspaces)?.id ?? []))].map((id) => choicesOf(workspaces.find((w) => w.id === id)!.settings).map((c) => c.label));
    const snooze = (offered[0] ?? []).filter((c) => offered.every((o) => o.includes(c)));
    return { stack: line.stack.set ? await setView(ctx, p, line.stack, line.stack.set, m) : await stackView(ctx, p, line.stack), at, to: at + lineSize(line) - 1, of: list.length, snooze };
  }
  const { row } = line;
  try {
    const mentions = row.form === 'mention' ? await unansweredMentions(ctx, p) : [];
    const stage = await stageOf(ctx, p, row, m, mentions);
    const sprout = await sproutPickOf(ctx, p, stage);
    // A row about one item snoozes it with the choices of the item's workspace (VAN-3141).
    return { stage: { ...stageView(stage), ...(sprout ? { sprout } : {}) }, at: list.indexOf(row) + 1 || 1, of: list.length || desk.rows.length, ...snoozeOf(row, workspaces) };
  } catch (err) {
    // A thing that moved since the queue was read, or that the reader may no longer see, stopped waiting on them.
    if (err instanceof HttpError && (err.status === 404 || err.status === 403)) return { empty: true, gone: true };
    if (err instanceof Error && /no longer waits/.test(err.message)) return { empty: true, gone: true };
    throw err;
  }
}

export interface DeskAsk {
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly tab?: string | undefined;
  /** The lane the asks narrow to. */
  readonly lane?: string | undefined;
  readonly open?: string | undefined;
  /** The reader's kept view, and the one this visit asked for. */
  readonly view: InboxView;
  readonly asView?: string | undefined;
  /** The side panel's part to open, and the run whose delivery to open in it: a job's notice links here. */
  readonly part?: string | undefined;
  readonly run?: string | undefined;
  /** The page of Your requests. */
  readonly page?: number | undefined;
}

/** What an Inbox address asks for. */
export function inboxAsk(c: Context<HubEnv>, workspaces: readonly AccessibleWorkspace[], view: InboxView): DeskAsk {
  const q = (n: string): string | undefined => c.req.query(n);
  return { workspaces, tab: q('tab'), lane: q('lane'), open: q('open'), part: q('part'), run: q('run'), page: Number(q('page')) || 1, view, asView: q('view') };
}

/** What an Inbox address opens: the queue, the tab and lane it names, and the row whose card opens, with the rows that card counts among. */
async function opened(ctx: AppContext, p: Principal, i: DeskAsk, admins: Promise<boolean>, now = false) {
  const [{ desk, mine }, admin] = await Promise.all([deskOf(ctx, p, namesOf(i.workspaces, p.userId), now), admins]);
  // A job's notice opens its delivery, which Updates holds.
  const named = tabOf(i.tab ?? (i.part ? 'updates' : undefined));
  // Only an admin has the Admin lane; anyone else who asks for it reads their asks.
  const tab = named.tab === 'admin' && !admin ? 'needs' : named.tab;
  const lane = named.lane ?? (tab === 'needs' ? LANES.find((l) => isAsk(l) && l === i.lane) : undefined);
  const list = linesOf(rowsOf(desk, tab, lane));
  // An open row that left the queue still asks for its stage, which says it no longer waits.
  const stack = i.open ? (linesOf(rowsOf(desk, 'needs')).find((l) => lineId(l) === i.open) ?? setAt(rowsOf(desk, 'needs'), i.open)) : undefined;
  const asked = i.open && !stack ? [...desk.rows, ...desk.mentioned].find((r) => r.id === i.open) : undefined;
  const open: Line | undefined = stack ?? (asked ? { row: asked } : undefined);
  // Updates, Your requests, and Snoozed open no card of their own: what happened shows until the reader opens a mention.
  const line = open ?? (i.open || tab === 'updates' || tab === 'requests' || tab === 'snoozed' || tab === 'admin' ? undefined : list[0]);
  const among = asked?.plain ? linesOf(rowsOf(desk, 'updates')) : open ? linesOf(rowsOf(desk, asked?.lane === 'check' ? 'upkeep' : 'needs')) : list;
  const stage = (): Promise<StageAt> => (i.open && !open ? Promise.resolve<StageAt>({ empty: true, gone: true }) : stageAt(ctx, p, desk, mine, among, line, i.workspaces));
  const row = line ? lineId(line) : undefined;
  return { desk, mine, tab, lane, row, stage };
}

/**
 * The card a move in the Inbox opens, alone: a move from one row to the
 * next reads the queue and that row's card, and nothing else of the page,
 * which the reader already holds (VANW-1179). It reads the queue as kept: a
 * card they have not answered is in it, so it never waits on the one they just did.
 */
export async function deskCard(ctx: AppContext, p: Principal, i: DeskAsk): Promise<DeskCard> {
  // The Admin lane opens no card, so a card never waits on the admin's asks.
  const o = await opened(ctx, p, i, Promise.resolve(true), true);
  return { ...(o.row ? { open: o.row } : {}), stage: await o.stage() };
}

/** Your requests as the Inbox draws them: the list on its own tab, its count on every other. */
async function requestsOn(ctx: AppContext, p: Principal, tab: InboxTab, page?: number): Promise<DeskModel['requests']> {
  if (tab !== 'requests') return { n: await askedCount(ctx, p) };
  const list = await askedBy(ctx, p, page);
  return { n: list.open + list.drafts.length, list };
}

/** The Inbox; one that holds nothing says what would be here (VAN-5066). */
export async function deskModel(ctx: AppContext, p: Principal, i: DeskAsk): Promise<DeskModel> {
  const asks = adminAsks(ctx, p);
  const [admin, { desk, mine, tab, lane, row, stage: stageNow }] = await Promise.all([asks, opened(ctx, p, i, asks.then((a) => !!a))]);
  const [requests, stage, work, told, runs, jobRuns, acts] = await Promise.all([requestsOn(ctx, p, tab, i.page), stageNow(), openWork(ctx, p, i.workspaces, desk), personNotifications(ctx, p.userId, 20), floorRuns(ctx, p, { person: p.userId }), recentRuns(ctx, p, PANEL_DAYS, TIMELINE_SHOWN), openActs(ctx, p)]);
  const delivered = await deliveriesOf(ctx, p, jobRuns);
  const [shipped, timeline] = await Promise.all([shippedLately(ctx, p), timelineOf(ctx, p, { runs: jobRuns, acts, delivered })]);
  const floor = floorGroups(runs);
  ctx.log.debug('desk.render', { userId: p.userId, rows: desk.rows.length, tab, open: row ?? null });
  return {
    desk,
    tab,
    ...(lane ? { lane } : {}),
    view: INBOX_VIEWS.find((v) => v === i.asView) ?? i.view,
    // What came free is started from the List (VAN-5044 point 4).
    upkeep: upkeepBatches(desk.rows).filter((b) => b.form !== 'freed'),
    ...(admin ? { admin } : {}),
    requests,
    work: { n: work, href: WORK_LIST },
    ...(row ? { open: row } : {}),
    stage,
    told: toldOf(told, Date.now()),
    ...(mine.load.open ? { load: { text: loadText(mine.load), over: mine.load.over } } : {}),
    ...(mine.elsewhere?.error ? { elsewhere: mine.elsewhere.error } : {}),
    floor: { working: floor.working, stopped: floor.stopped },
    shipped: shipped.map((x) => ({ ...x, at: x.at.toISOString() })),
    timeline: timeline.map((e) => ({ ...e, at: e.at.toISOString() })),
    delivered: delivered.map((d) => ({ run: d.run, template: d.template, at: d.at.toISOString(), state: d.state, words: d.words, things: d.things, acts: d.acts.map((a) => ({ id: a.id, title: a.title, href: a.href, undo: a.undo })), fresh: d.fresh, space: d.space })),
    ...(i.part === 'delivered' ? { side: { part: 'delivered' as const, ...(i.run ? { run: i.run } : {}) } } : {}),
    reader: p.userId,
    snoozed: (mine.snoozed ?? []).map((s) => ({ key: s.key, title: s.title, href: `/w/${encodeURIComponent(s.workspace)}/work/${encodeURIComponent(s.key)}`, ...(s.until ? { until: untilText(s.until) } : {}), auto: !!s.auto, ...(s.follows ? { follows: `${s.follows.key} ${s.follows.title}` } : {}) })),
  };
}
