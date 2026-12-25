/**
 * My work (`/mine`, VAN-5044 point 4): the reader's work from now to
 * later. It reads the reader's asks and upkeep from their Inbox, their
 * agents' work, the open items they own or hold, Later's pile with what
 * its newest lack, their sprints, and their goals for the year; mine-model.ts lays it
 * out by the lens they keep. `/work`, the old address, opens it.
 */
import { isAsk } from '../desk/words.ts';
import { ordersView } from './orders-model.ts';
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { HubEnv } from './env.ts';
import { unauthorized } from '../http.ts';
import { memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { addressesOf } from '../auth/people.ts';
import { deskOf } from '../desk/held.ts';
import { NOT_WORK } from '../forecast/not-work.ts';
import { find, FIND_LIMIT, type Row } from '../tracking/read.ts';
import type { FindQuery } from '../tracking/where.ts';
import { listScopes, workspacePrograms, workspaceScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { readPrefs } from '../prefs/repo.ts';
import { dayOf } from '../day.ts';
import { sendPage } from './app-page.ts';
import { spaceName } from './library.ts';
import { goalsOf } from '../widgets/read.ts';
import { MINE } from './inbox-ahead.ts';
import type { MineInput, MineModel } from './mine-model.ts';
import { mineList } from './mine-list.ts';
import { mineSprints } from './sprint-lines.ts';
import { barAt, plansOf, SHARED_ACTS, type BulkBar } from './work-bulk.ts';
import { planChoices } from '../tracking/plans.ts';
import { rowFacts } from '../tracking/row-facts.ts';
import { withFacts } from './list/row-flags.ts';
import { runQuery } from '../tracking/query-read.ts';
import type { MineLens } from '../prefs/mine.ts';

/** How many of the open items My work reads, newest first; Later's pile counts all of its own. */
const OPEN_ROWS = 100;

/** The program each workspace's work serves, by name: the program it names, else its scope, else the space itself. */
async function programsOf(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[]): Promise<(slug: string) => string> {
  const [programs, scopes, tree] = await Promise.all([workspacePrograms(ctx.dbRead, p.orgId), workspaceScopes(ctx.dbRead, p.orgId), scopeSetting(ctx.dbRead, p.orgId).then((s) => listScopes(ctx.dbRead, p.orgId, s.source))]);
  const names = new Map(tree.map((s) => [s.id, s.name]));
  const spaces = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  return (slug) => {
    const scope = programs.get(slug) ?? scopes.get(slug);
    return (scope ? names.get(scope) : undefined) ?? spaces.get(slug) ?? slug;
  };
}

/** Of Later's newest rows, how many neither name an area of their own nor sit in a space that does. */
async function withoutArea(ctx: AppContext, p: Principal, rows: readonly Row[]): Promise<number> {
  if (!rows.length) return 0;
  const r = await ctx.dbRead.query<{ n: number }>('select count(*)::int as n from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[]) and i.scope is null and w.scope is null', [p.orgId, rows.map((x) => x.key)]);
  return r[0]?.n ?? 0;
}

/** The keys a query keeps of the reader's own open work, or the words of what is wrong with it. */
async function narrowed(ctx: AppContext, p: Principal, ours: FindQuery, query: string | undefined): Promise<{ readonly keys?: ReadonlySet<string>; readonly error?: string }> {
  if (!query) return {};
  try {
    const r = await runQuery(ctx, p, query, { within: ours, limit: FIND_LIMIT });
    return { keys: new Set(r.rows.map((x) => x.key)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'That filter did not read.' };
  }
}

/** My work for the reader, laid out by a lens, narrowed by the query in its bar. */
export async function mineModel(ctx: AppContext, p: Principal, workspaces: readonly AccessibleWorkspace[], lens: MineLens, query?: string): Promise<MineModel> {
  const names = new Map(workspaces.map((w) => [w.slug, spaceName(w, p.userId)]));
  const ours: FindQuery = { any: [{ owner: 'me' }, { holder: 'me' }], open: true, not: [{ bases: [...NOT_WORK] }] };
  const [{ desk, mine }, open, laterAll, goals, programOf, me, orders, only, plans, sprints] = await Promise.all([
    deskOf(ctx, p, (s) => names.get(s) ?? s),
    find(ctx, p, { ...ours, limit: OPEN_ROWS }),
    // Later: not started, with no horizon that places it sooner.
    find(ctx, p, { ...ours, class: 'not-started', not: [{ bases: [...NOT_WORK] }, { labels: { horizon: 'now' } }, { labels: { horizon: 'next' } }], limit: OPEN_ROWS }),
    goalsOf(ctx, p, dayOf()),
    programsOf(ctx, p, workspaces),
    addressesOf(ctx.dbRead, p.userId),
    ordersView(ctx, p, { person: true }),
    narrowed(ctx, p, ours, query),
    planChoices(ctx, p, { owner: p.userId }),
    mineSprints(ctx, p, (s) => names.get(s) ?? s),
  ]);
  const keep = <T extends { readonly key: string }>(rows: readonly T[]): T[] => (only.keys ? rows.filter((r) => only.keys!.has(r.key)) : [...rows]);
  const later = { rows: keep(laterAll.rows), total: only.keys ? keep(laterAll.rows).length : laterAll.total };
  const by = new Map<string, number>();
  for (const r of later.rows) by.set(programOf(r.workspace), (by.get(programOf(r.workspace)) ?? 0) + 1);
  const input: MineInput = {
    asks: keep(desk.rows.filter((r) => isAsk(r.lane))),
    freed: keep(desk.rows.filter((r) => r.form === 'freed')),
    running: keep(mine.running.rows),
    stopped: keep(mine.stopped.rows),
    due: keep(mine.due.rows),
    open: keep(open.rows),
    me,
    programOf,
    sprints,
    orchestrate: '/orchestrate',
    pile: {
      total: later.total,
      sample: later.rows.length,
      lacks: { size: later.rows.filter((r) => r.labels['size'] === undefined).length, area: await withoutArea(ctx, p, later.rows), horizon: later.rows.filter((r) => r.labels['horizon'] === undefined).length },
      by: [...by].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([name, n]) => ({ name, n })),
      perWeek: mine.load.perWeek,
    },
  };
  ctx.log.debug('mine.render', { userId: p.userId, lens, open: open.total, later: later.total });
  const filter = barAt(MINE, {}, query, 'Add a filter: state:, size:, label:', [], { clear: query ? MINE : undefined, error: only.error });
  // The rows span spaces and types, so the bar holds the acts every item shares (VAN-3211): a plan the reader owns, or a new one in their own space.
  const own = workspaces.find((w) => w.kind === 'personal' && w.owner_user_id === p.userId);
  const bulk: BulkBar = { ...SHARED_ACTS, plans, ...(own ? { newPlan: plansOf(own.slug) } : {}) };
  const list = mineList(input, lens);
  // Each item's type and flag, and what the Plan menu asks about it (VAN-3211).
  const facts = await rowFacts(ctx, p, list.source.rows.filter((r) => !r.unpicked).map((r) => r.key));
  return { lens, goals, orders, list: { ...list, source: { ...list.source, rows: list.source.rows.map((r) => withFacts(r, facts.get(r.key))) } }, filter, bulk };
}

export function mineRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(MINE, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const [workspaces, prefs] = await Promise.all([memberWorkspaces(ctx.db, p), readPrefs(ctx.dbRead, p.userId)]);
    const m = await mineModel(ctx, p, workspaces, prefs['mine.lens'], c.req.query('query')?.trim() || undefined);
    return sendPage(ctx, c, { title: 'My work', place: { kind: 'work' }, crumbs: [{ label: 'My work' }], view: { kind: 'mine', ...m } });
  });
  // The old address of the reader's own work.
  app.get('/work', (c) => c.redirect(MINE, 301));
  return app;
}
