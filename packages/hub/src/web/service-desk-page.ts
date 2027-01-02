/**
 * The Desk (VAN-5108): one page for the people who work a service desk. It
 * opens on the queue, which holds every desk they stand on, and someone on
 * no desk has no such page. The calls come after the tickets, in a read of
 * their own, so a slow catalog never holds the tickets back.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import { HttpError, unauthorized } from '../http.ts';
import { dayCalls } from '../day/calls/setting.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { takesAnswers } from '../notify/reply-token.ts';
import { deskMail } from '../service-desk/mail-setting.ts';
import { ticketsOf, worked } from '../service-desk/queue.ts';
import { numbersHref } from '../service-desk/numbers/shape.ts';
import { desksOf } from '../service-desk/roster.ts';
import { unread } from '../service-desk/playbook/news.ts';
import type { DeskRow } from '../service-desk/rows.ts';
import { sendPage } from './app-page.ts';
import { deskTabs, type DeskTab } from './desk-tabs.ts';
import type { HubEnv } from './env.ts';

export const DESK_PAGE = '/desk';

export interface ServiceDeskPage {
  readonly tabs: readonly DeskTab[];
  /** The desks the reader works, by name, each with its form for a new ticket. */
  readonly desks: readonly { readonly name: string; readonly slug: string; readonly ask: string }[];
  readonly tickets: readonly DeskRow[];
  /** What is new in how these desks work, until its reader has it, the oldest first. */
  readonly news: readonly { readonly id: string; readonly line: string; readonly slug: string; /** Named for someone on more than one desk. */ readonly desk?: string }[];
  readonly dayHours: number;
  /** When the hub read them, so the page counts from the hub's clock. */
  readonly at: string;
  /** The estate's catalog holds calls, so the page asks for the ones owed. */
  readonly calls?: true;
  /** It holds the mail of its people with customers too, so the page asks for what waits. */
  readonly mail?: true;
  /** A list in the catalog may hold a group of one of these desks, so the page asks for the mail of people no list knows (VAN-3163). */
  readonly held?: true;
}

export function serviceDeskRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(DESK_PAGE, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const desks = await worked(ctx, p);
    // Who only reads a desk's numbers starts on them.
    const [reads] = desks.length ? [] : await desksOf(ctx.dbRead, p);
    if (reads) return c.redirect(numbersHref(reads.slug));
    if (!desks.length) throw new HttpError(404, 'You do not work a service desk. The owner of a space says who works its desk.');
    const now = Date.now();
    const [{ rows, dayHours }, { tabs }, news] = await Promise.all([ticketsOf(ctx, p, desks, now), deskTabs(ctx, p, 'queue'), unread(ctx.dbRead, p.userId, desks.map((d) => d.id), now)]);
    const on = new Map(desks.map((d) => [d.id, d]));
    const view: ServiceDeskPage = {
      tabs,
      desks: desks.map((d) => ({ name: d.name, slug: d.slug, ask: `/request/${encodeURIComponent(d.slug)}` })),
      tickets: rows,
      news: news.map((n) => ({ id: n.id, line: n.line, slug: on.get(n.workspaceId)!.slug, ...(desks.length > 1 ? { desk: on.get(n.workspaceId)!.name } : {}) })),
      dayHours,
      at: new Date(now).toISOString(),
      ...(dayCalls(ctx.config) && catalogAsk(ctx.config) ? { calls: true as const } : {}),
      ...(deskMail(ctx.config) ? { mail: true as const } : {}),
      ...(takesAnswers(ctx.config) && catalogAsk(ctx.config) ? { held: true as const } : {}),
    };
    return sendPage(ctx, c, { title: 'Desk', place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk' }], view: { kind: 'service-desk', ...view } });
  });
  return app;
}

export const SERVICE_DESK_CSS = `
.sdesk{display:flex;flex-direction:column;gap:14px;min-width:0}
.sdesk .pmode{margin:0}
.qd-of{color:var(--ink2);font-size:var(--fs-l)}
.qd-cuts{display:flex;flex-wrap:wrap;gap:8px}
.qd-cuts button{padding:3px 10px;border:0;border-radius:var(--r-pill);background:var(--well);color:var(--ink2);font:var(--w-medium) var(--fs-s)/18px var(--font);cursor:pointer}
.qd-cuts button:hover{color:var(--ink)}
.qd-cuts button[aria-pressed=true],.qd-need{background:var(--accent-soft);color:var(--accent-ink)}
.qd-phones{margin-left:auto;color:var(--ink2);font-size:var(--fs-m);line-height:24px}
.qd-list{margin:0;padding:0;list-style:none;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.qd-list li:first-child{border-radius:var(--r-card) var(--r-card) 0 0}
.qd-list li:last-child{border-radius:0 0 var(--r-card) var(--r-card)}
.qd-list li:only-child{border-radius:var(--r-card)}
.qd-list li{position:relative;display:flex;align-items:center;gap:12px;padding:12px 16px}
.qd-list li+li{border-top:1px solid var(--line)}
.qd-list li:hover{background:var(--hover)}
.qd-ic{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:var(--r-m);background:var(--well);color:var(--ink2)}
.qd-t{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.qd-t>*{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.qd-t>:first-child{font-size:var(--fs-l);font-weight:var(--w-strong);color:var(--ink);text-decoration:none}
.qd-t>a::after{content:"";position:absolute;inset:0}
.qd-t>span,.qd-who,.qd-miss{color:var(--ink2);font-size:var(--fs-m)}
.qd-who{white-space:nowrap}
.qd-miss{margin:0}
.qd-list .btn{position:relative}
.qd-acts{flex:none;display:flex;align-items:center;gap:6px}
@media (max-width:640px){.qd-list li:has(.qd-acts){flex-wrap:wrap}.qd-list .qd-t{flex-basis:200px}.qd-list .qd-acts{flex-basis:100%;padding-left:42px}}
.qd-box{min-width:0;container-type:inline-size}
@container (max-width:640px){.qd-box .qd-list li{flex-wrap:wrap}.qd-box .qd-list .qd-t{flex-basis:calc(100% - 42px)}.qd-box .qd-t>span{white-space:normal}.qd-box .qd-who{margin-left:42px}.qd-box .qd-list .btn{margin-left:auto}}
.qd-own{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;color:var(--ink2);font-size:var(--fs-m)}
.qd-due,.qd-need{flex:none;padding:2px 9px;border-radius:var(--r-pill);font:var(--w-medium) var(--fs-s)/18px var(--font);white-space:nowrap}
.qd-due.plain{background:var(--well);color:var(--ink2)}
.qd-due.warn{background:var(--warn-bg);color:var(--warn-ink)}
.qd-due.bad{background:var(--bad-bg);color:var(--bad-ink)}
.qd-new{display:flex;flex-wrap:wrap;align-items:center;gap:10px;padding:12px 16px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel);font-size:var(--fs-m);color:var(--ink2)}
.qd-new p{flex:1 1 280px;margin:0;text-wrap:pretty}
.qd-new b{margin-right:10px;color:var(--ink);font-weight:var(--w-strong)}
@media (min-width:641px){.qd-new{position:sticky;bottom:12px}}
.qd-held{display:flex;flex-direction:column;gap:10px;min-width:0}
.qd-held :is(.qd-list,.qd-who-is ul){margin:0;padding:0}
.qd-held .qd-list li{flex-wrap:wrap}
.qd-held .qd-t>button{align-self:flex-start;max-width:100%;padding:0;border:0;background:none;text-align:left;font-family:inherit;cursor:pointer}
.qd-held :is(.qd-words,.qd-who-is){flex:1 0 100%;box-sizing:border-box;padding-left:42px;min-width:0}
.qd-words{margin:0;color:var(--ink);font-size:var(--fs-m);line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
.qd-who-is{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;justify-items:start;color:var(--ink2);font-size:var(--fs-m)}
.qd-who-is p{margin:0}
.qd-who-is .field{width:320px;max-width:100%}
.qd-who-is ul{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
.qd-held .qd-who-is li{padding:0;border:0}
.qd-who-is li button{display:inline-flex;gap:8px;align-items:baseline;min-height:30px;padding:4px 12px;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--panel);color:var(--ink);font:inherit;cursor:pointer}
.qd-who-is li button:hover{border-color:var(--accent);color:var(--accent-ink)}
.qd-who-is small{color:var(--muted)}
.qd-none{margin:0;padding:28px 16px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel);color:var(--ink2);text-align:center}
.qd-first{display:flex;flex-direction:column;align-items:flex-start;gap:8px;padding:18px;border:1px solid var(--accent);border-radius:var(--r-card);background:var(--panel)}
.qd-first .top{display:flex;align-items:center;gap:10px;color:var(--ink2);font-size:var(--fs-m)}
.qd-first h2{margin:0;font:400 var(--fs-2xl)/1.15 var(--display);color:var(--ink)}
.qd-first p{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.qd-first .acts{display:flex;gap:10px;margin-top:2px}
.qd-h{margin:4px 0 -4px;font:var(--w-strong) var(--fs-l)/1.3 var(--font);color:var(--ink)}
.qd-more{display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;margin:0}
.qd-more>:is(button,a){min-height:44px;padding:0;border:0;background:none;color:var(--accent-ink);font:inherit;cursor:pointer}
@media (max-width:640px){.sdesk .btn{min-height:44px}}
`;
