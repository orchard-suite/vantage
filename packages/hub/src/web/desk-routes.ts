/**
 * The Desk's routes (VAN-5017). `/` is the Desk, drawn by `deskPage` for
 * the home route; `/desk/stage?row=<id>` answers one row's stage alone, for
 * the script that opens rows in place; `/work` (My work) and the old
 * `/?show=mentions` land on the Desk, whose queue and Mentioned filter now
 * hold what they listed.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { AgentSetup } from '../agents.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import type { HomeUser } from './home.ts';
import { memberWorkspaces } from '../authz.ts';
import { HttpError, unauthorized } from '../http.ts';
import { appPage } from './frame.ts';
import { NEW_PROJECT } from './create.ts';
import { frameWorkspaces } from './home.ts';
import { spaceName } from './library.ts';
import { unansweredMentions } from '../desk/read.ts';
import { deskOf } from '../desk/held.ts';
import { LANES, type Desk, type DeskRow } from '../desk/queue.ts';
import { stageOf } from '../desk/stage.ts';
import type { Mine } from '../tracking/mine.ts';
import { deskBody, rowsOf, type DeskTab } from './desk-page.ts';
import { stageEmpty, stageHtml } from './desk-stage.ts';
import { DESK_SCRIPT } from './desk-script.ts';
import { DESK_JOBS_SCRIPT } from './desk-jobs.ts';
import { openActs, runsSince } from '../desk/acts.ts';
import { LIVE_SCRIPT } from './live-page.ts';
import { personNotifications } from '../notify/notify.ts';
import { floorGroups, floorRuns } from '../floor/read.ts';

const TABS: readonly DeskTab[] = ['all', ...LANES, 'mentioned'];

const namesOf = (workspaces: readonly AccessibleWorkspace[], userId: string): ((slug: string) => string) => {
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, userId)]));
  return (slug) => names.get(slug) ?? slug;
};

/** A row's stage drawn, or the line that says it stopped waiting. */
async function drawStage(ctx: AppContext, p: Principal, desk: Desk, m: Mine, list: readonly DeskRow[], row: DeskRow | undefined): Promise<string> {
  if (!row) return stageEmpty(false);
  try {
    const mentions = row.form === 'mention' ? await unansweredMentions(ctx, p) : [];
    const stage = await stageOf(ctx, p, row, m, mentions);
    return stageHtml(stage, { at: list.indexOf(row) + 1 || 1, of: list.length || desk.rows.length });
  } catch (err) {
    // A thing that moved since the queue was read, or that the reader may no longer see, stopped waiting on them.
    if (err instanceof HttpError && (err.status === 404 || err.status === 403)) return stageEmpty(true);
    if (err instanceof Error && /no longer waits/.test(err.message)) return stageEmpty(true);
    throw err;
  }
}

export interface DeskPageInput {
  readonly nonce: string;
  readonly csrf?: string;
  /** The signed-in reader for the frame, given the Desk's count so the rail's badge reads nothing again. */
  readonly user: (desk: number) => Promise<HomeUser>;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly agents: AgentSetup;
  readonly tab?: string;
  readonly open?: string;
}

/** The Desk page, or undefined on a first run: nothing waits, no agent works, and the reader has no document yet. */
export async function deskPage(ctx: AppContext, p: Principal, i: DeskPageInput): Promise<string | undefined> {
  const names = namesOf(i.workspaces, p.userId);
  const { desk, mine } = await deskOf(ctx, p, names);
  if (!desk.rows.length && !desk.mentioned.length && !mine.running.total && !mine.stopped.total && !mine.elsewhere?.error && i.documents.every((d) => d.form === 'kind')) return undefined;
  const tab = TABS.find((t) => t === i.tab) ?? 'all';
  const list = rowsOf(desk, tab);
  const row = list.find((r) => r.id === i.open) ?? list[0];
  const [stage, told, runs, user, jobRunsSince, acts] = await Promise.all([drawStage(ctx, p, desk, mine, list, row), personNotifications(ctx, p.userId, 20), floorRuns(ctx, p, { person: p.userId }), i.user(desk.counts.all), runsSince(ctx, p), openActs(ctx, p)]);
  const floor = floorGroups(runs);
  const { spaces, shared, starred } = frameWorkspaces(i.workspaces, i.documents, p.userId);
  ctx.log.debug('desk.render', { userId: p.userId, rows: desk.rows.length, tab, open: row?.id ?? null });
  const body = deskBody({ desk, mine, floor: { working: floor.working, stopped: floor.stopped, reader: p.userId }, told, jobs: { runs: jobRunsSince, acts }, tab, ...(row ? { open: row.id } : {}), stage, names });
  return appPage(
    { title: desk.counts.all ? `Desk (${desk.counts.all})` : 'Desk', nonce: i.nonce, ...(i.csrf ? { csrf: i.csrf } : {}), user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'home' }, agents: i.agents, crumbs: [{ label: 'Desk' }], actions: [NEW_PROJECT], body },
    DESK_SCRIPT + DESK_JOBS_SCRIPT + LIVE_SCRIPT,
  );
}

export function deskRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  app.get('/desk/stage', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const id = c.req.query('row') ?? '';
    const workspaces = await memberWorkspaces(ctx.db, p);
    const { desk, mine } = await deskOf(ctx, p, namesOf(workspaces, p.userId));
    const all = [...desk.rows, ...desk.mentioned];
    const row = all.find((r) => r.id === id);
    const list = row ? rowsOf(desk, row.plain ? 'mentioned' : 'all') : [];
    return c.html(row ? await drawStage(ctx, p, desk, mine, list, row) : stageEmpty(true));
  });

  // My work's lists are the Desk's queue and Floor now.
  app.get('/work', (c) => c.redirect('/', 301));

  return app;
}
