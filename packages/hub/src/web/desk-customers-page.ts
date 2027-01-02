/**
 * The customers of someone's desks (VAN-5108): each with what is open, how
 * long they have waited, and who was last in touch. A customer of the
 * estate's catalog opens on the catalog's page of them, which holds the
 * desk's calls, mail, and tickets too (thing-page.ts); someone the catalog
 * does not know opens here. What the catalog holds is read after the page.
 */
import { Hono } from 'hono';
import { numberText } from '../day/phone.ts';
import { HttpError, unauthorized } from '../http.ts';
import type { AppContext } from '../context.ts';
import { deskCustomers } from '../service-desk/customers/book.ts';
import { customerHref, CUSTOMERS_PAGE, keyOf, type Customer, type CustomerRow } from '../service-desk/customers/shape.ts';
import { customerKinds } from '../service-desk/customers/whose.ts';
import { worked } from '../service-desk/queue.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { ownerLabels } from '../tracking/owner.ts';
import { sendPage } from './app-page.ts';
import { deskTabs, type DeskTab } from './desk-tabs.ts';
import type { HubEnv } from './env.ts';
import { nameOf } from './people.ts';

export interface DeskCustomersPage {
  readonly tabs: readonly DeskTab[];
  /** The desks they are the customers of, by name. */
  readonly desks: readonly string[];
  /** The list itself, where the hub alone knows it; else the page asks for it. */
  readonly list?: { readonly customers: readonly CustomerRow[]; readonly dayHours: number };
}

export interface DeskCustomerPage extends Customer {
  readonly tabs: readonly DeskTab[];
}

/** Whether the estate's catalog holds customers of a desk. */
export const catalogCustomers = (ctx: AppContext): boolean => catalogAsk(ctx.config) !== undefined && customerKinds(ctx).length > 0;

const NO_DESK = 'You do not work a service desk. The owner of a space says who works its desk.';

export function deskCustomersRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get(CUSTOMERS_PAGE, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const desks = await worked(ctx, p);
    if (!desks.length) throw new HttpError(404, NO_DESK);
    const [{ tabs }, list] = await Promise.all([deskTabs(ctx, p, 'customers'), catalogCustomers(ctx) ? undefined : deskCustomers(ctx, p, desks)]);
    return sendPage(ctx, c, { title: 'Customers', place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk', href: '/desk' }, { label: 'Customers' }], view: { kind: 'desk-customers', tabs, desks: desks.map((d) => d.name), ...(list ? { list } : {}) } });
  });
  app.get(`${CUSTOMERS_PAGE}/:key`, async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const key = c.req.param('key');
    const k = keyOf(key);
    if (k?.is === 'thing') return c.redirect(customerHref(key));
    if (!(await worked(ctx, p)).length) throw new HttpError(404, NO_DESK);
    const label = k?.is === 'person' ? (await ownerLabels(ctx.dbRead, [{ kind: 'user', id: k.id }])).get(`user:${k.id}`) : undefined;
    const name = label ? nameOf(label) : k?.is === 'number' ? numberText(k.id) : k?.is === 'address' ? k.id : undefined;
    if (!name) throw new HttpError(404, 'There is no such customer, or they never asked your desk for anything.');
    const { tabs } = await deskTabs(ctx, p, 'customers');
    return sendPage(ctx, c, { title: name, place: { kind: 'service-desk' }, crumbs: [{ label: 'Desk', href: '/desk' }, { label: 'Customers', href: CUSTOMERS_PAGE }, { label: name }], view: { kind: 'desk-customer', tabs, key, name } });
  });
  return app;
}

/** The list, one customer's time with the desk, and the card of a ticket's customer. */
export const DESK_CUSTOMERS_CSS = `
.dcust{display:flex;flex-direction:column;gap:14px;min-width:0}
.dcust .pmode{margin:0}
.dcu-find{max-width:320px}
.dcu-list{width:100%;border-collapse:collapse;font-size:var(--fs-l)}
.dcu-card{min-width:0;padding:6px 18px;border:1px solid var(--line);border-radius:var(--r-card);background:var(--panel)}
.dcu-list :is(th,td){padding:12px 10px;text-align:left;vertical-align:baseline}
.dcu-list tr>:first-child{padding-left:0}
.dcu-list tr>:last-child{padding-right:0}
.dcu-list thead th{color:var(--ink2);font:400 var(--fs-m)/1.4 var(--font)}
.dcu-list tbody tr{position:relative;border-top:1px solid var(--line)}
.dcu-list tbody tr:hover{background:var(--hover)}
.dcu-list tbody th{font-weight:var(--w-strong)}
.dcu-list tbody th a{color:var(--ink);text-decoration:none}
.dcu-list tbody th a::after{content:"";position:absolute;inset:0}
.dcu-list tbody td{color:var(--ink2);font-size:var(--fs-m)}
.dcu-again{display:inline-block;margin-left:10px;padding:2px 9px;border-radius:var(--r-pill);background:var(--bad-bg);color:var(--bad-ink);font:var(--w-medium) var(--fs-s)/18px var(--font)}
.dcu-call{position:relative;z-index:1;margin-left:10px}
.dcu-list .late{color:var(--bad-ink);font-weight:var(--w-medium)}
.dcu-none{margin:0;color:var(--ink2);font-size:var(--fs-m)}
.dcu-story{display:flex;flex-direction:column;gap:12px;min-width:0}
section.dcu-story h2{margin:0;font:590 var(--fs-l)/1.3 var(--font);color:var(--ink)}
section.dcu-story h3{margin:8px 0 -6px;font:590 var(--fs-s)/1.3 var(--font);color:var(--muted)}
.dcu-lead{margin:0;color:var(--ink2);font-size:var(--fs-m);text-wrap:pretty}
.dcu-lead b{color:var(--bad-ink);font-weight:var(--w-strong)}
.dcu-past{margin:0;padding:0;list-style:none}
.dcu-past li{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:2px 12px;align-items:start;padding:10px 0;border-top:1px solid var(--line);font-size:var(--fs-m);line-height:1.45}
.dcu-past li:first-child{border-top:0}
.dcu-past .t{display:flex;flex-direction:column;min-width:0;overflow-wrap:anywhere}
.dcu-past .t>:first-child{color:var(--ink);font-weight:var(--w-medium)}
.dcu-past .t>span{color:var(--ink2)}
.dcu-past li.bad .t>:first-child{color:var(--bad-ink)}
.dcu-past time{color:var(--muted);font-size:var(--fs-s);white-space:nowrap;line-height:1.7}
@media (max-width:640px){
.dcu-find{max-width:none}
.dcu-card{padding:0 14px}
.dcu-list,.dcu-list tbody{display:block}
.dcu-list thead{display:none}
.dcu-list tbody tr{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px;padding:12px 0}
.dcu-list tbody tr:first-child{border-top:0}
.dcu-list tbody :is(th,td){display:block;padding:0}
.dcu-list tbody th{flex:1 1 100%}
.dcu-list tbody td:empty{display:none}
.dcu-list tbody td::before{content:attr(data-of) " "}
}
`;
