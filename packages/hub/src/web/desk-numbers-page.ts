/**
 * How a desk is doing (VAN-5108 point 3), and how one person works its
 * queue (VAN-3094). Everyone who stands on a desk reads its numbers, over
 * thirty days, and each opens the cases behind it. A person's page opens
 * for them and for whoever runs the desk. What the tickets say comes with
 * the first page; what the catalog says is read after it.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import { unauthorized } from '../http.ts';
import { dayOf } from '../day.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { bookOf, standsOf } from '../service-desk/playbook/book.ts';
import { talkDay } from '../service-desk/playbook/kept.ts';
import { beforeOf, daysAt, daysText, numbersDesks } from '../service-desk/numbers/look.ts';
import { monthlyOn } from '../service-desk/numbers/monthly.ts';
import { numbersOf, type DeskNumbers } from '../service-desk/numbers/numbers.ts';
import { noteOf, personOn } from '../service-desk/numbers/talk-note.ts';
import { BEFORE_MAX, numbersHref, personHref } from '../service-desk/numbers/shape.ts';
import { dayWord } from '../service-desk/rows.ts';
import { sendPage } from './app-page.ts';
import { deskTabs, teamHref, type DeskTab } from './desk-tabs.ts';
import { TEAM_PAGE } from './desk-team-page.ts';
import type { HubEnv } from './env.ts';

export const NUMBERS_PAGE = '/desk/numbers';

interface Pick {
  readonly label: string;
  readonly href: string;
  readonly on: boolean;
}

export interface DeskNumbersPage extends DeskNumbers {
  readonly tabs: readonly DeskTab[];
  readonly space: { readonly name: string; readonly slug: string };
  /** The desks to read, and all of them together; none for someone with one. */
  readonly of: readonly Pick[];
  /** The thirty days counted, and the ones before. */
  readonly when: readonly Pick[];
  readonly before: number;
  /** Every desk of the reader is counted together. */
  readonly all?: true;
  /** The numbers are sent to the reader each month; none for someone who stands on no desk. */
  readonly monthly?: boolean;
  /** The estate's catalog holds more of it, so the page asks. */
  readonly live?: true;
}

export interface DeskPersonPage {
  readonly space: { readonly name: string; readonly slug: string };
  readonly person: { readonly id: string; readonly name: string; readonly who: string; readonly me?: true };
  readonly when: string;
  readonly before: number;
  /** The thirty days before these, and after. */
  readonly earlier?: string;
  readonly later?: string;
  /** What the reader wrote down for their talk, and the day of it. */
  readonly note: string;
  readonly talk?: string;
}

export function deskNumbersRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const reader = (c: Context<HubEnv>) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    return p;
  };

  app.get(`${NUMBERS_PAGE}/:space?`, async (c) => {
    const p = reader(c);
    const now = Date.now();
    const { desk, all } = await numbersDesks(ctx, p, c.req.param('space'));
    const before = beforeOf(c.req.query('before'));
    const both = desk.mine && all.length > 1 && c.req.query('all') !== undefined;
    const [{ tabs }, numbers, monthly] = await Promise.all([deskTabs(ctx, p, 'numbers', desk), numbersOf(ctx, p.orgId, both ? all : [desk], before, now), desk.mine ? monthlyOn(ctx.dbRead, p.userId) : undefined]);
    const view: DeskNumbersPage = {
      ...numbers,
      tabs,
      space: { name: desk.name, slug: desk.slug },
      of: desk.mine && all.length > 1 ? [...all.map((d) => ({ label: d.name, href: numbersHref(d.slug, { before }), on: !both && d.id === desk.id })), { label: all.length === 2 ? 'Both' : 'All', href: numbersHref(desk.slug, { all: true, before }), on: both }] : [],
      when: Array.from({ length: BEFORE_MAX + 1 }, (_, n) => ({ label: daysText(daysAt(n, now)), href: numbersHref(desk.slug, { all: both, before: n }), on: n === before })),
      before,
      ...(both ? { all: true as const } : {}),
      ...(monthly === undefined ? {} : { monthly }),
      ...(catalogAsk(ctx.config) ? { live: true as const } : {}),
    };
    return sendPage(ctx, c, { title: both ? 'Numbers of your desks' : `Numbers of ${desk.name}`, place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk', href: '/desk' }, { label: 'Numbers' }], view: { kind: 'desk-numbers', ...view } });
  });

  app.get(`${TEAM_PAGE}/:space/:person`, async (c) => {
    const p = reader(c);
    const now = Date.now();
    const { desk, who } = await personOn(ctx, p, c.req.param('space'), c.req.param('person'));
    const before = beforeOf(c.req.query('before'));
    const [note, book] = await Promise.all([noteOf(ctx.dbRead, desk.id, who.id, p.userId), bookOf(ctx.dbRead, p.orgId, { id: desk.id, desk: true })]);
    const talk = standsOf(book).find((s) => s.q.id === 'talk');
    const day = talk ? talkDay(talk.answer, talk.at, now) : undefined;
    const view: DeskPersonPage = {
      space: { name: desk.name, slug: desk.slug },
      person: { id: who.id, name: who.name, who: who.email, ...(who.id === p.userId ? { me: true as const } : {}) },
      when: daysText(daysAt(before, now)),
      before,
      ...(before < BEFORE_MAX ? { earlier: personHref(desk.slug, who.id, before + 1) } : {}),
      ...(before ? { later: personHref(desk.slug, who.id, before - 1) } : {}),
      note,
      ...(day ? { talk: day === dayOf(now) ? 'today' : dayWord(day, now) } : {}),
    };
    return sendPage(ctx, c, { title: who.name, place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk', href: '/desk' }, { label: 'Team', href: teamHref(desk.slug) }, { label: who.name }], view: { kind: 'desk-person', ...view } });
  });
  return app;
}

export const DESK_NUMBERS_CSS = `
.dnum{display:flex;flex-direction:column;gap:14px;min-width:0}
.dnum .pmode{margin:0}
.dn-of{display:flex;flex-wrap:wrap;align-items:center;gap:8px;color:var(--ink2);font-size:var(--fs-l)}
.dn-of a{padding:3px 10px;border-radius:var(--r-pill);background:var(--well);color:var(--ink2);font:var(--w-medium) var(--fs-s)/18px var(--font);text-decoration:none}
.dn-of a:hover{color:var(--ink)}
.dnum .selbtn{border-color:transparent;border-radius:var(--r-pill);background:var(--well)}
.dn-of a[aria-current]{background:var(--accent-soft);color:var(--accent-ink)}
.dn-card{min-width:0;padding:18px 20px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.dn-wide{padding:6px 18px}
.dn-wide>.btn{margin:6px 0 10px}
.dn-card h2{margin:0;color:var(--ink);font:var(--w-strong) var(--fs-l)/1.3 var(--font)}
.dn-sub{margin:4px 0 0;color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.dn-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin:0;padding:0;list-style:none}
.dn-tile{display:flex;flex-direction:column;align-items:flex-start;width:100%;height:100%;padding:16px 20px 18px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel);color:var(--ink2);font:400 var(--fs-m)/1.5 var(--font);text-align:left;cursor:pointer}
.dn-tile:hover:not(:disabled){border-color:var(--line2)}
.dn-tile:disabled{cursor:default}
.dn-tile b{color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-strong)}
.dn-tile small{font-size:var(--fs-m)}
.dn-big{min-height:calc(var(--fs-3xl)*1.3);color:var(--ink);font:400 var(--fs-3xl)/1.3 var(--display);font-variant-numeric:tabular-nums}
.dn-opens{padding:0;border:0;background:none;color:var(--ink);font:inherit;font-weight:var(--w-strong);font-variant-numeric:tabular-nums;text-align:inherit;cursor:pointer}
.dn-opens:hover{text-decoration:underline;text-underline-offset:3px}
.dn-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:14px}
.dn-top{display:flex;align-items:baseline;justify-content:space-between;gap:14px}
.dn-bar{display:flex;gap:2px;height:30px;margin:16px 0 12px}
.dn-bar i{flex-basis:3px;border-radius:var(--r-s);background:var(--c)}
.dn-us{--c:var(--accent)}
.dn-customer{--c:color-mix(in srgb,var(--accent) 45%,var(--panel))}
.dn-other{--c:var(--warn-fill)}
.dn-key{display:flex;flex-wrap:wrap;gap:4px 16px;margin:0;padding:0;list-style:none;font-size:var(--fs-m);color:var(--ink)}
.dn-key b{font-weight:var(--w-strong)}
.dn-says{margin:10px 0 0;color:var(--ink);font-size:var(--fs-m);line-height:1.55;text-wrap:pretty}
.dn-key+.dn-says{margin-top:16px}
.dn-chart{position:relative;height:110px;margin:14px 5px 14px 0}
.dn-chart svg{display:block;width:100%;height:100%;overflow:visible}
.dn-chart :is(line,polyline){fill:none;stroke:var(--line2);stroke-width:1;vector-effect:non-scaling-stroke}
.dn-chart .goal{stroke:var(--faint);stroke-dasharray:5 5}
.dn-chart polyline{stroke:var(--accent);stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}
.dn-chart i{position:absolute;left:100%;width:9px;height:9px;margin:-4.5px;border-radius:var(--r-pill);background:var(--accent)}
.dn-table{width:100%;border-collapse:collapse;font-size:var(--fs-l)}
.dn-table :is(th,td){padding:12px 10px;text-align:left;vertical-align:top;color:var(--ink)}
.dn-table .n{text-align:right;font-variant-numeric:tabular-nums}
.dn-table tr>:first-child{padding-left:0}
.dn-table tr>:last-child{padding-right:0}
.dn-table thead th{color:var(--ink2);font:400 var(--fs-m)/1.4 var(--font);vertical-align:bottom}
.dn-table tbody tr{border-top:1px solid var(--line)}
.dn-table tbody th{font-weight:var(--w-strong)}
.dn-table tbody th a{color:inherit;text-decoration:none}
.dn-table tbody th a:hover{text-decoration:underline;text-underline-offset:3px}
.dn-table small{display:block;margin-top:2px;color:var(--ink2);font-size:var(--fs-m);font-weight:400}
.dn-table .dn-opens{font-weight:400}
.dn-table .dn-asks{color:var(--ink2)}
.dn-person td.n:nth-child(3){color:var(--ink2)}
.dn-pill{display:inline-block;padding:1px 9px;border-radius:var(--r-pill);background:var(--well);color:var(--ink2);font:var(--w-medium) var(--fs-m)/20px var(--font);white-space:nowrap}
.dn-pill.ok{background:var(--ok-bg);color:var(--ok-ink)}
.dn-pill.warn{background:var(--warn-bg);color:var(--warn-ink)}
.dn-see{padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;white-space:nowrap;cursor:pointer}
.dn-see:hover{text-decoration:underline;text-underline-offset:3px}
.dn-man{display:grid;grid-template-columns:minmax(0,8fr) minmax(0,3fr);gap:14px;align-items:start}
.dn-side{display:flex;flex-direction:column;gap:14px;min-width:0}
.dn-man>.dn-side:empty{display:none}
.dn-man>:has(+.dn-side:empty){grid-column:1/-1}
.dn-side .dn-says{margin-top:6px;color:var(--ink2)}
.dn-note{display:flex;flex-direction:column;gap:10px}
.dn-note label{color:var(--ink);font:var(--w-strong) var(--fs-l)/1.3 var(--font)}
.dn-note textarea{width:100%;height:auto;padding:10px 12px;line-height:1.5;resize:vertical}
.dn-acts{display:flex;gap:8px}
.dn-cases{margin:0;padding:0;list-style:none}
.dn-cases li{display:flex;flex-direction:column;gap:2px;padding:11px 0;color:var(--ink2);font-size:var(--fs-m);overflow-wrap:anywhere}
.dn-cases li+li{border-top:1px solid var(--line)}
.dn-cases :is(a,b){color:var(--ink);font-size:var(--fs-l);font-weight:var(--w-medium);text-decoration:none}
.dn-cases a:hover{text-decoration:underline;text-underline-offset:3px}
.dn-why{color:var(--ink)}
@container main (max-width:860px){.dn-man{grid-template-columns:minmax(0,1fr)}.dn-table :is(th,td){padding-inline:6px}}
@media (max-width:640px){
.dnum .dtabs{display:flex}
.dnum .btn,.dn-of a,.dnum .selbtn{min-height:44px}
.dn-of a{display:inline-flex;align-items:center;padding-inline:14px}
.dn-tiles{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dn-tile{padding:12px 14px}
.dn-wide{padding:4px 14px}
.dn-table,.dn-table tbody{display:block}
.dn-table thead{display:none}
.dn-table tbody tr{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 16px;padding:13px 0}
.dn-table tbody tr:first-child{border-top:0}
.dn-table tr>:is(th,td){display:block;padding:0;text-align:left}
.dn-table .n{text-align:left}
.dn-table tbody th{flex:1 1 100%}
.dn-table td:empty{display:none}
.dn-table td[data-of]{flex:1 1 40%}
.dn-table td[data-of]::before{content:attr(data-of);display:block;color:var(--ink2);font-size:var(--fs-s)}
.dn-table td.dn-asks{flex:1 1 100%;font-size:var(--fs-m)}
.dn-person tbody tr{align-items:center}
.dn-person td[data-of]{flex:0 1 auto;color:var(--ink2)}
.dn-person td[data-of]::before{display:inline;margin-right:5px;font-size:inherit}
.dn-person td:last-child{margin-left:auto}
.dn-opens,.dn-see{min-height:32px}
}
`;
