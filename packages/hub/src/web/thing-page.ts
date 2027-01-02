/**
 * The page of one thing of the estate's catalog, at /catalog/<kind>/<key>
 * (VAN-3222): every item about it that the reader may read, then its facts
 * and its history. The catalog is asked as the reader each time the page is
 * read, and a thing it does not show them has no page here.
 */
import { Hono } from 'hono';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, unauthorized } from '../http.ts';
import { catalogThing, thingName, type CatalogThing } from '../catalog/thing.ts';
import { itemsAbout, type ThingItems } from '../catalog/thing-items.ts';
import { placesToAsk } from '../tracking/request-door.ts';
import { aboutThing, thingHref, thingOf } from '../tracking/thing-ref.ts';
import { customerKinds } from '../service-desk/customers/whose.ts';
import { worked } from '../service-desk/queue.ts';
import { sendPage } from './app-page.ts';
import type { HubEnv } from './env.ts';

export interface ThingPage {
  readonly thing: CatalogThing;
  readonly items: ThingItems;
  /** What an item about it names it by. */
  readonly about: string;
  /** Where the reader may file a request about it: the one place that takes theirs, or the form that finds it; none when no place does. */
  readonly ask?: string;
  /** It is a customer of a desk the reader works, by its key there: the page asks for its calls, its mail, and its tickets. */
  readonly customer?: string;
}

/** The thing a request is about, as its form says it. */
export interface AskedAbout {
  readonly target: string;
  readonly title: string;
  readonly href?: string;
}

/** As many as a new item names. */
const ABOUT_MOST = 20;

/** The things a form's address or its draft names. The catalog may show the reader no such thing, or not answer: then the form says the key it was given, and the hub settles it when the request is filed. */
export async function askedAbout(ctx: AppContext, p: Principal, targets: readonly string[] | undefined): Promise<{ readonly about?: readonly AskedAbout[] }> {
  const about = await Promise.all(
    (targets ?? []).slice(0, ABOUT_MOST).map(async (target): Promise<AskedAbout | undefined> => {
      const t = thingOf(target);
      if (!t) return undefined;
      try {
        const n = await thingName(ctx, p, t);
        return { target, title: n.title, href: n.href };
      } catch (err) {
        if (err instanceof HttpError) return { target, title: t.key };
        throw err;
      }
    }),
  );
  const named = about.filter((a) => a !== undefined);
  return named.length ? { about: named } : {};
}

export function thingRoutes(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/catalog/:kind/:key{.+}', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ref = { kind: c.req.param('kind'), key: c.req.param('key') };
    // The catalog says first whether the reader has this page at all.
    const thing = await catalogThing(ctx, p, ref);
    const [items, places, desks] = await Promise.all([itemsAbout(ctx, p, thing, Number(c.req.query('page') ?? 1)), placesToAsk(ctx, p), customerKinds(ctx).includes(thing.kind) ? worked(ctx, p) : []]);
    const about = aboutThing(thing);
    const door = places.length === 1 ? places[0]!.href : '/request';
    const view: ThingPage = { thing, items, about, ...(places.length ? { ask: `${door}?about=${encodeURIComponent(about)}` } : {}), ...(desks.length ? { customer: `${thing.kind}:${thing.key}` } : {}) };
    return sendPage(ctx, c, { title: thing.title, place: { kind: 'work' }, crumbs: [{ label: thing.title, href: thingHref(thing) }], view: { kind: 'catalog-thing', ...view } });
  });
  return app;
}

/** The page's two columns, its facts, and its history. A row is the Inbox's own. */
export const THING_CSS = `
.thingpage{display:grid;grid-template-columns:minmax(0,1fr) minmax(260px,340px);grid-template-rows:auto auto 1fr;gap:28px 40px;align-items:start;min-width:0}
.thingpage h2{margin:0 0 6px;font:590 var(--fs-l)/1.3 var(--font);color:var(--ink)}
.thingpage h2 .n{margin-left:4px;font-weight:400;color:var(--muted)}
.thingpage h3{margin:16px 0 2px;font:590 var(--fs-s)/1.3 var(--font);color:var(--muted)}
.thingpage ul{margin:0;padding:0;list-style:none}
.th-items{min-width:0;margin-left:-12px}
.th-items>:is(h2,h3,p){margin-left:12px}
.th-side{grid-column:2;grid-row:1/span 3;min-width:0;display:flex;flex-direction:column;gap:24px;padding-left:24px;border-left:1px solid var(--line)}
.th-past{grid-column:1;min-width:0}
.th-facts{display:grid;grid-template-columns:minmax(96px,2fr) minmax(0,3fr);gap:8px 14px;margin:0;font-size:var(--fs-m);line-height:1.45}
.th-facts dt{color:var(--muted);overflow-wrap:anywhere}
.th-facts dd{margin:0;color:var(--ink);overflow-wrap:anywhere}
.th-facts a,.th-out{color:var(--accent-ink)}
.th-side .oi-link{margin-top:10px}
.th-past li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;padding:8px 0;border-top:1px solid var(--line);font-size:var(--fs-m);line-height:1.45;color:var(--ink2)}
.th-past li:first-child{border-top:0}
.th-past li>span:first-child{overflow-wrap:anywhere}
.th-past time,.th-past small{color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.th-past small{grid-column:1;white-space:normal}
.th-note{margin:8px 0 0;color:var(--muted);font-size:var(--fs-s);line-height:1.5}
.rq-about{display:flex;align-items:center;gap:8px;margin:0;color:var(--ink2);font-size:var(--fs-m)}
.rq-about b{font-weight:var(--w-medium);color:var(--ink);overflow-wrap:anywhere}
.it-find{position:relative;flex:1 1 200px;min-width:0}
.it-found{margin:4px 0 0;padding:4px;list-style:none;border:1px solid var(--line);border-radius:var(--r-m);background:var(--panel)}
.it-found button{display:flex;flex-direction:column;align-items:flex-start;gap:1px;width:100%;padding:6px 8px;border:0;border-radius:var(--r-s);background:none;color:var(--ink);font:inherit;font-size:var(--fs-m);text-align:left;cursor:pointer;overflow-wrap:anywhere}
.it-found button:hover{background:var(--hover)}
.it-found small{color:var(--muted);font-size:var(--fs-s)}
@media (max-width:900px){.thingpage{grid-template-columns:minmax(0,1fr);grid-template-rows:none;gap:28px}.th-side{grid-column:1;grid-row:auto;padding:0;border:0}.th-items{margin:0 -12px}}
`;
