/**
 * A desk's team (VAN-5108): who is there now, what each of them has, when
 * calls come in, and what needs its manager today. What the hub knows comes
 * with the page; the calls, and the mail nobody answered, are read after
 * it. Everyone who works the desk sees it, and only its manager gives work
 * out, covers for someone, or reads what needs them.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { HttpError, unauthorized } from '../http.ts';
import { dayOf } from '../day.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { dayCalls } from '../day/calls/setting.ts';
import { phonesOf } from '../service-desk/calls.ts';
import { wayOf } from '../service-desk/playbook/answers.ts';
import { works } from '../service-desk/roster.ts';
import type { DeskRow } from '../service-desk/rows.ts';
import { teamOf } from '../service-desk/team.ts';
import type { Need, TeamPerson } from '../service-desk/team-shape.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { sendPage } from './app-page.ts';
import { deskTabs, teamHref, type DeskTab } from './desk-tabs.ts';
import type { HubEnv } from './env.ts';

export const TEAM_PAGE = '/desk/team';

export interface DeskTeamPage {
  readonly tabs: readonly DeskTab[];
  readonly space: { readonly name: string; readonly slug: string };
  /** The reader's other desks, each with its team. */
  readonly others: readonly { readonly name: string; readonly href: string }[];
  /** The reader runs the desk. */
  readonly runs?: true;
  readonly people: readonly TeamPerson[];
  /** Every open ticket of the desk. */
  readonly rows: readonly DeskRow[];
  readonly needs: readonly Need[];
  /** When the desk next works, while it is closed. */
  readonly opens?: string;
  /** The day it is. */
  readonly today: string;
  readonly dayHours: number;
  /** When the hub read it, so the page counts from the hub's clock. */
  readonly at: string;
  /** The estate's catalog holds more of it, so the page asks. */
  readonly live?: true;
  /** Where a desk with no phone queue of its own names one. */
  readonly name?: string;
}

export function deskTeamRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(`${TEAM_PAGE}/:space?`, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const slug = c.req.param('space');
    const { tabs, desks } = await deskTabs(ctx, p, 'team', slug ? { slug } : undefined);
    const mine = desks.filter(works);
    const desk = slug ? mine.find((d) => d.slug === slug) : (mine.find((d) => d.standing === 'manager') ?? mine[0]);
    if (!desk) throw new HttpError(404, 'You do not work this service desk. The owner of its space says who does.');
    const now = Date.now();
    const calls = dayCalls(ctx.config) !== undefined && catalogAsk(ctx.config) !== undefined;
    const [way, space] = await Promise.all([wayOf(ctx.dbRead, p.orgId, desk.id), calls && desk.standing === 'manager' ? workspaceById(ctx.dbRead, desk.id) : undefined]);
    const team = await teamOf(ctx, p, desk, way.calendar, now);
    const view: DeskTeamPage = {
      tabs,
      space: { name: desk.name, slug: desk.slug },
      others: mine.filter((d) => d.id !== desk.id).map((d) => ({ name: d.name, href: teamHref(d.slug) })),
      ...(desk.standing === 'manager' ? { runs: true as const } : {}),
      people: team.people,
      rows: team.queue.rows,
      needs: team.needs,
      ...(team.opens ? { opens: team.opens } : {}),
      today: dayOf(now),
      dayHours: way.calendar.dayHours,
      at: new Date(now).toISOString(),
      ...(catalogAsk(ctx.config) ? { live: true as const } : {}),
      ...(space && !phonesOf(space.settings).length ? { name: `/settings/spaces/${encodeURIComponent(desk.slug)}` } : {}),
    };
    return sendPage(ctx, c, { title: `Team of ${desk.name}`, place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk', href: '/desk' }, { label: 'Team' }], view: { kind: 'desk-team', ...view } });
  });
  return app;
}

export const DESK_TEAM_CSS = `
.dteam{display:flex;flex-direction:column;gap:14px;min-width:0}
.dteam .pmode{margin:0}
.dt-card{min-width:0;padding:6px 18px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.dt-list{width:100%;border-collapse:collapse;font-size:var(--fs-l)}
.dt-list :is(th,td){padding:12px 10px;text-align:left;vertical-align:top}
.dt-list :is(th,td).n{text-align:right;font-variant-numeric:tabular-nums}
.dt-list tr>:first-child{padding-left:0}
.dt-list tr>:last-child{padding-right:0;text-align:right}
.dt-list thead th{color:var(--ink2);font:400 var(--fs-m)/1.4 var(--font);vertical-align:bottom}
.dt-list th.n{min-width:56px}
.dt-list .btn{white-space:nowrap}
.dt-list tbody tr{border-top:1px solid var(--line)}
.dt-list tbody tr.dt-open{border-top:0}
.dt-list .dt-open>td{padding:0 0 16px;text-align:left}
.dt-who{display:flex;align-items:flex-start;gap:12px;min-width:150px}
.dt-who>span:last-child{display:flex;flex-direction:column;min-width:0}
.dt-who b{font-weight:var(--w-strong);color:var(--ink)}
.dt-who b a{color:inherit;text-decoration:none}
.dt-who b a:hover{text-decoration:underline;text-underline-offset:3px}
.dt-who small{color:var(--ink2);font-size:var(--fs-m);overflow-wrap:anywhere}
.dt-is{display:inline-block;padding:2px 9px;border-radius:var(--r-pill);background:var(--well);color:var(--ink2);font:var(--w-medium) var(--fs-s)/18px var(--font);white-space:nowrap}
.dt-is.call{background:var(--accent-soft);color:var(--accent-ink)}
.dt-is.free{background:var(--ok-bg);color:var(--ok-ink)}
.dt-panel{display:flex;flex-direction:column;gap:12px;padding:10px 16px 14px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken)}
.dt-has{display:flex;flex-direction:column;margin:0;padding:0;list-style:none}
.dt-has li{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:8px 0}
.dt-has li+li{border-top:1px solid var(--line)}
.dt-has li>:first-child{flex:1 1 220px;min-width:0;color:var(--ink);font-size:var(--fs-m);font-weight:var(--w-medium);text-decoration:none;overflow-wrap:anywhere}
.dt-has li>a:first-child:hover{text-decoration:underline;text-underline-offset:3px}
.dt-has .field{width:auto;max-width:240px}
.dt-panel form>.dt-acts{margin:8px 0 4px}
.dt-acts{display:flex;flex-wrap:wrap;align-items:end;gap:10px 14px}
.dt-acts label{display:flex;flex-direction:column;gap:4px;color:var(--ink2);font-size:var(--fs-s)}
.dt-acts .field{width:auto;min-width:180px}
.dt-none{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.dt-two{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,4fr);gap:14px;align-items:start}
.dt-two>.dt-card{padding:16px 18px}
.dt-two>:only-child{grid-column:1/-1}
.dt-top{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:4px 14px}
.dt-top h2{margin:0;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.dt-key{display:flex;flex-wrap:wrap;gap:2px 12px;color:var(--ink2);font-size:var(--fs-s)}
.dt-key span::before{content:"";display:inline-block;width:8px;height:8px;margin-right:5px;border-radius:var(--r-2xs);background:var(--c)}
.dt-took{--c:color-mix(in srgb,var(--accent) 45%,var(--panel))}
.dt-rang{--c:var(--warn-fill)}
.dt-gone{--c:var(--bad-fill)}
.dt-bars{display:flex;gap:8px;height:150px;margin:18px 0 0;padding:0;list-style:none}
.dt-bars li{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;color:var(--ink2);font-size:var(--fs-s);text-align:center}
.dt-bars i{display:block;min-height:3px;border-radius:var(--r-2xs);background:var(--c)}
.dt-bars span{flex:none;padding-top:5px;line-height:18px}
.dt-says{margin:12px 0 0;color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.dt-says b{color:var(--ink);font-weight:var(--w-strong)}
.dt-look{margin:8px 0 0;padding:0;list-style:none}
.dt-look>li{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;padding:12px 0;border-top:1px solid var(--line)}
.dt-look>li:last-child{padding-bottom:0}
.dt-look>li>div:first-child{flex:1 1 180px;min-width:0;display:flex;flex-direction:column;gap:2px}
.dt-look b{font-size:var(--fs-m);font-weight:var(--w-strong);color:var(--ink)}
.dt-look small{color:var(--ink2);font-size:var(--fs-m);overflow-wrap:anywhere}
.dt-look .dt-panel{flex-basis:100%;padding:6px 14px}
.dt-list .btn{margin:-4px 0}
@container main (max-width:900px){.dt-list :is(th,td){padding-inline:6px}.dt-who{min-width:120px}.dt-two{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){
.dteam .btn{min-height:44px}
.dt-card{padding:4px 14px}
.dt-list,.dt-list tbody{display:block}
.dt-list thead{display:none}
.dt-list tbody tr{display:flex;flex-wrap:wrap;align-items:center;gap:4px 14px;padding:14px 0}
.dt-list tbody tr:first-child{border-top:0}
.dt-list tbody tr:not(.dt-open)::before{content:"";order:1;flex:1 1 100%}
.dt-list tbody tr.dt-open{padding:0 0 14px}
.dt-list :is(td,tr>:first-child,tr>:last-child){display:block;padding:0}
.dt-list .dt-open>td{flex:1 1 100%;padding:0}
.dt-list tr:not(.dt-open)>td:first-child{flex:1 1 50%}
.dt-list .btn{margin:0}
.dt-list td.n{order:2;color:var(--ink2);font-size:var(--fs-m)}
.dt-list td.n:empty{display:none}
.dt-list td.n::after{content:" " attr(data-of)}
.dt-list td.act{order:3;flex:1 1 100%;margin-top:4px}
.dt-list td.act .btn{width:100%;justify-content:center}
.dt-acts>*,.dt-acts .field,.dt-has .field{flex:1 1 100%;width:100%;max-width:none}
}
`;
