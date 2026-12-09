/**
 * The Desk's model and routes (VAN-5017). `/` is the Desk, read by
 * `deskModel` for the home route, with the open row's stage inside it;
 * `/work` (My work) and the old `/?show=mentions` land on the Desk, whose
 * queue and Mentioned filter now hold what they listed.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import { HttpError } from '../http.ts';
import { spaceName } from './library.ts';
import { unansweredMentions } from '../desk/read.ts';
import { deskOf } from '../desk/held.ts';
import { ITEM_FORMS, LANES, type Desk, type DeskRow } from '../desk/queue.ts';
import { choicesOf, untilText } from '../desk/snooze.ts';
import { stageOf } from '../desk/stage.ts';
import { sproutPickOf } from '../sprout/desk-read.ts';
import type { Mine } from '../tracking/mine.ts';
import { openActs, recentRuns } from '../desk/acts.ts';
import { deliveriesOf } from '../desk/delivery.ts';
import { PANEL_DAYS, shippedLately, TIMELINE_SHOWN, timelineOf } from '../desk/panel.ts';
import { personNotifications, type NotificationRow } from '../notify/notify.ts';
import { floorGroups, floorRuns } from '../floor/read.ts';
import { forWhom, noticeParts, spoken } from './marks.ts';
import { loadText } from '../people/load.ts';
import { stageView } from './desk-stage.ts';
import { rowsOf, type DeskModel, type DeskTab, type Told } from './desk-model.ts';
import type { StageAt } from './desk-stage-model.ts';

const TABS: readonly DeskTab[] = ['all', ...LANES, 'mentioned'];

/** How long a notice stays on the Desk. */
const TOLD_DAYS = 7;
/** The most notices the Desk lists. */
const TOLD_SHOWN = 8;

const namesOf = (workspaces: readonly AccessibleWorkspace[], userId: string): ((slug: string) => string) => {
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, userId)]));
  return (slug) => names.get(slug) ?? slug;
};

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
  }));
}

/** A row's stage, or the line that says it stopped waiting. */
async function stageAt(ctx: AppContext, p: Principal, desk: Desk, m: Mine, list: readonly DeskRow[], row: DeskRow | undefined, workspaces: readonly AccessibleWorkspace[]): Promise<StageAt> {
  if (!row) return { empty: true, gone: false };
  try {
    const mentions = row.form === 'mention' ? await unansweredMentions(ctx, p) : [];
    const stage = await stageOf(ctx, p, row, m, mentions);
    const sprout = await sproutPickOf(ctx, p, stage);
    // A row about one item snoozes it with the choices of the item's workspace (VAN-3141).
    const slug = ITEM_FORMS.has(row.form) ? /^\/w\/([^/]+)\/work\//.exec(row.keyHref)?.[1] : undefined;
    const ws = slug ? workspaces.find((w) => w.slug === decodeURIComponent(slug)) : undefined;
    return { stage: { ...stageView(stage), ...(sprout ? { sprout } : {}) }, at: list.indexOf(row) + 1 || 1, of: list.length || desk.rows.length, ...(ws ? { snooze: choicesOf(ws.settings).map((c) => c.label) } : {}) };
  } catch (err) {
    // A thing that moved since the queue was read, or that the reader may no longer see, stopped waiting on them.
    if (err instanceof HttpError && (err.status === 404 || err.status === 403)) return { empty: true, gone: true };
    if (err instanceof Error && /no longer waits/.test(err.message)) return { empty: true, gone: true };
    throw err;
  }
}

export interface DeskAsk {
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly tab?: string | undefined;
  readonly open?: string | undefined;
  /** The side panel's part to open, and the run whose delivery to open in it: a job's notice links here. */
  readonly part?: string | undefined;
  readonly run?: string | undefined;
}

/** The Desk, or undefined on a first run: nothing waits, no agent works, and the reader has no document yet. */
export async function deskModel(ctx: AppContext, p: Principal, i: DeskAsk): Promise<DeskModel | undefined> {
  const { desk, mine } = await deskOf(ctx, p, namesOf(i.workspaces, p.userId));
  if (!desk.rows.length && !desk.mentioned.length && !mine.running.total && !mine.stopped.total && !mine.elsewhere?.error && i.documents.every((d) => d.form === 'kind')) return undefined;
  const tab = TABS.find((t) => t === i.tab) ?? 'all';
  const list = rowsOf(desk, tab);
  // An open row that left the queue still asks for its stage, which says it no longer waits.
  const asked = i.open ? [...desk.rows, ...desk.mentioned].find((r) => r.id === i.open) : undefined;
  const row = asked ?? (i.open ? undefined : list[0]);
  const among = asked?.plain ? rowsOf(desk, 'mentioned') : list;
  const [stage, told, runs, jobRuns, acts] = await Promise.all([i.open && !asked ? Promise.resolve<StageAt>({ empty: true, gone: true }) : stageAt(ctx, p, desk, mine, among, row, i.workspaces), personNotifications(ctx, p.userId, 20), floorRuns(ctx, p, { person: p.userId }), recentRuns(ctx, p, PANEL_DAYS, TIMELINE_SHOWN), openActs(ctx, p)]);
  const delivered = await deliveriesOf(ctx, p, jobRuns);
  const [shipped, timeline] = await Promise.all([shippedLately(ctx, p), timelineOf(ctx, p, { runs: jobRuns, acts, delivered })]);
  const floor = floorGroups(runs);
  ctx.log.debug('desk.render', { userId: p.userId, rows: desk.rows.length, tab, open: row?.id ?? null });
  return {
    desk,
    tab,
    ...(row ? { open: row.id } : {}),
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
    snoozed: (mine.snoozed ?? []).map((s) => ({ key: s.key, title: s.title, href: `/w/${encodeURIComponent(s.workspace)}/work/${encodeURIComponent(s.key)}`, until: untilText(s.until), auto: !!s.auto })),
  };
}

export function deskRoutes(): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  // My work's lists are the Desk's queue and Floor now.
  app.get('/work', (c) => c.redirect('/', 301));
  return app;
}
