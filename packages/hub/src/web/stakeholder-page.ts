/**
 * A space as its stakeholder opens it (VAN-3155 point 13): its queue, their
 * own requests first, then its roadmap. They open nothing else there, so
 * this page takes the place of the space's own for whoever is a
 * stakeholder and nothing more. Every row is one `find` hands out in
 * public, so the page holds no word its team kept to itself.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces, workspaceBySlug } from '../authz.ts';
import { nearDay } from '../day.ts';
import { standingIn } from '../filers.ts';
import { unauthorized } from '../http.ts';
import { HORIZONS, type Horizon } from '../tracking/horizon.ts';
import { horizonSql } from '../tracking/item-facts.ts';
import { jobKindOf, kindNamed, stateOf, type KindDef } from '../tracking/kinds.ts';
import { askersFor } from '../tracking/public-view.ts';
import { find, type Row } from '../tracking/read.ts';
import type { ItemState } from '../tracking/state.ts';
import type { FindQuery } from '../tracking/where.ts';
import { sendPage } from './app-page.ts';
import type { HubEnv } from './env.ts';
import { itemHref } from './item-href.ts';

/** How many rows a list draws before it links its next page. */
const PAGE = 50;

export interface StakeRow {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly cls: ItemState['class'];
  readonly state: string;
  readonly owner: string | null;
  /** On a request, the day it was filed. */
  readonly filed: string;
  /** On a roadmap item, how many people asked for it. */
  readonly asked?: number;
}

export interface StakeList {
  readonly rows: readonly StakeRow[];
  readonly total: number;
  /** The rest of a long list, and the way back. */
  readonly next?: string;
  readonly back?: string;
}

export interface StakeholderPage {
  readonly name: string;
  readonly slug: string;
  /** Where they file a request; absent where the space takes none. */
  readonly file?: string;
  readonly mine: StakeList;
  readonly queue: StakeList;
  /** The roadmap, by when its team means to do each piece; a part with nothing in it is left out. */
  readonly roadmap: readonly { readonly when: Horizon | 'unplaced' | 'done'; readonly rows: readonly StakeRow[] }[];
  readonly planned: Pick<StakeList, 'total' | 'next' | 'back'>;
}

const pageOf = (c: Context<HubEnv>, name: string): number => Math.max(1, Math.min(1000, Math.floor(Number(c.req.query(name)) || 1)));

/** Sends the page of the space at `slug`, or nothing where the reader opens the space, or is no stakeholder of it. */
async function sendStakeholder(ctx: AppContext, c: Context<HubEnv>, p: Principal, slug: string): Promise<Response | undefined> {
  if (p.token?.kind === 'automation' || p.module) return undefined;
  const ws = await workspaceBySlug(ctx.db, p.orgId, slug);
  if (!ws || ws.disabled_at || (await accessibleWorkspaces(ctx.db, p)).some((w) => w.id === ws.id)) return undefined;
  if ((await standingIn(ctx.db, ws, p.userId, p.teamIds)) !== 'stakeholder') return undefined;

  const home = `/w/${encodeURIComponent(ws.slug)}`;
  const at = { mine: pageOf(c, 'mine'), queue: pageOf(c, 'queue'), plan: pageOf(c, 'plan') };
  const list = async (name: keyof typeof at, q: FindQuery): Promise<{ readonly rows: readonly Row[]; readonly total: number; readonly next?: string; readonly back?: string }> => {
    const page = at[name];
    const r = await find(ctx, p, { ...q, workspaces: [ws.id], publicly: true, limit: PAGE, offset: (page - 1) * PAGE });
    const to = (n: number): string => `${home}?${new URLSearchParams(Object.entries({ ...at, [name]: n }).flatMap(([k, v]) => (v > 1 ? [[k, String(v)]] : []))).toString()}`;
    return { rows: r.rows, total: r.total, ...(r.total > page * PAGE ? { next: to(page + 1) } : {}), ...(page > 1 ? { back: to(page - 1) } : {}) };
  };
  const open: FindQuery = { classes: ['not-started', 'in-progress'] };
  const [mine, queue, plan, kind] = await Promise.all([
    list('mine', { bases: ['request'], asker: 'me', sort: { by: 'created', desc: false } }),
    list('queue', { bases: ['request'], ...open, not: [{ asker: 'me' }], sort: { by: 'created', desc: false } }),
    list('plan', { bases: ['roadmap-item'], classes: ['not-started', 'in-progress', 'done'], sort: { by: 'rank', desc: false } }),
    jobKindOf(ctx.db, p.orgId, { slug: ws.slug }, 'request'),
  ]);

  const all = [...mine.rows, ...queue.rows, ...plan.rows];
  const defs = new Map<string, KindDef>();
  for (const address of new Set(all.map((r) => r.kind))) {
    const k = await kindNamed(ctx.db, p.orgId, address);
    if (k) defs.set(address, k.definition);
  }
  const placed = new Map((plan.rows.length ? await ctx.dbRead.query<{ id: string; key: string; horizon: Horizon | null }>(`select i.id, i.key, ${horizonSql('i')} as horizon from items i where i.org_id = $1 and i.key = any($2::text[])`, [p.orgId, plan.rows.map((r) => r.key)]) : []).map((r) => [r.key, r]));
  const asked = await askersFor(ctx.dbRead, [...placed.values()].map((r) => r.id));
  const rowOf = (r: Row): StakeRow => {
    const def = defs.get(r.kind);
    const on = placed.get(r.key);
    return { key: r.key, title: r.title, href: itemHref(r.workspace, r.key), cls: r.class, state: (def && stateOf(def, r.state)?.text) ?? r.state, owner: r.owner ?? null, filed: nearDay(r.created), ...(on ? { asked: asked.get(on.id) ?? 0 } : {}) };
  };
  const listOf = ({ rows, ...l }: Awaited<ReturnType<typeof list>>): StakeList => ({ ...l, rows: rows.map(rowOf) });
  const when = (r: Row): StakeholderPage['roadmap'][number]['when'] => (r.class === 'done' ? 'done' : (placed.get(r.key)?.horizon ?? 'unplaced'));
  const { rows: _rows, ...planned } = plan;
  const view: StakeholderPage = {
    name: ws.name,
    slug: ws.slug,
    ...(kind ? { file: `/request/${encodeURIComponent(ws.slug)}` } : {}),
    mine: listOf(mine),
    queue: listOf(queue),
    roadmap: ([...HORIZONS, 'unplaced', 'done'] as const).map((h) => ({ when: h, rows: plan.rows.filter((r) => when(r) === h).map(rowOf) })).filter((g) => g.rows.length),
    planned,
  };
  return sendPage(ctx, c, { title: ws.name, place: { kind: 'workspace', slug: ws.slug }, crumbs: [{ label: ws.name }], view: { kind: 'stakeholder', ...view } });
}

export const STAKE_CSS = `
.stakepage{display:flex;flex-direction:column;gap:28px;min-width:0}
.stakepage h2{margin:0 0 8px;font:590 var(--fs-l)/1.3 var(--font);color:var(--ink)}
.stakepage h2 .n{margin-left:4px;font-weight:400;color:var(--muted)}
.stakepage h3{margin:12px 0 4px;font:590 var(--fs-s)/1.3 var(--font);color:var(--muted)}
.stk-pager{display:flex;gap:8px;margin:12px 0 0}
.yourreqs{display:flex;flex-direction:column;gap:28px;min-width:0}
.yr-h{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:32px;margin:0 0 4px;padding:0 12px}
.yourreqs h2{margin:0;font:590 var(--fs-l)/1.3 var(--font);color:var(--ink)}
.yourreqs h2 .n{margin-left:4px;font-weight:400;color:var(--muted)}
.yourreqs ul{margin:0;padding:0;list-style:none}
.yr-state{color:var(--ink2);font-weight:var(--w-medium)}
.yr-note{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;color:var(--ink2);font-size:var(--fs-m);line-height:1.45;overflow-wrap:anywhere}
.yr-by{color:var(--muted)}
.yr-asks{border-radius:var(--r-l);box-shadow:inset 0 0 0 1px var(--line2)}
.yr-q{padding:4px 12px 14px 40px}
.yr-draft:hover{background:none}
.yr-draft>svg{margin-top:2px;color:var(--muted)}
.yr-acts{display:flex;flex-wrap:wrap;gap:8px}
.ib-list .yourreqs{padding-top:16px}
@media (max-width:760px){.yr-q{padding-left:12px}.yr-draft{grid-template-columns:16px minmax(0,1fr)}.yr-acts{grid-column:2}.yr-acts .btn,.yr-h :is(.btn,.selbtn){min-height:44px}.ib-list .yourreqs{padding:8px 4px 0}}
`;

export function stakeholderRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  // Every address of the space's own page, a tab named or not, is this page for a stakeholder; anyone else goes on to the space's.
  app.get('/w/:workspace', async (c, next) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return (await sendStakeholder(ctx, c, p, c.req.param('workspace'))) ?? next();
  });
  return app;
}
