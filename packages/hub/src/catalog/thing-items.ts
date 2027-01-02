/**
 * Every item about one thing of the catalog (VAN-3160) that the reader may
 * read, in every space, open ones first, then newest first; and the thing
 * as text, for an agent and for Sprout, who read what its page shows. The
 * catalog showed the reader the thing before this list is asked for, so a
 * request whose public view alone they read is listed as that view says it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { atText, nearDay } from '../day.ts';
import { sha256 } from '../crypto.ts';
import { itemHref } from '../web/item-href.ts';
import { titledLink, thingLink } from '../text/links.ts';
import type { TextThing } from '../text/things.ts';
import { aboutThing, thingPath, type ThingRef } from '../tracking/thing-ref.ts';
import { find, type Row } from '../tracking/read.ts';
import { kindNamed, stateOf } from '../tracking/kinds.ts';
import type { FindQuery } from '../tracking/where.ts';
import { spaces } from '../shared/facts.ts';
import { customerStory } from '../service-desk/customers/story.ts';
import { customerKinds } from '../service-desk/customers/whose.ts';
import { worked } from '../service-desk/queue.ts';
import { catalogThing, type CatalogThing } from './thing.ts';

/** How many items one page of the list holds. */
export const THING_ITEMS = 30;

export interface ThingItem {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly cls: Row['class'];
  readonly state: string;
  /** Its kind and its space, by name. */
  readonly kind: string;
  readonly space: string;
  readonly owner?: string;
  readonly filed: string;
}

export interface ThingItems {
  readonly rows: readonly ThingItem[];
  readonly open: number;
  readonly closed: number;
  readonly page: number;
  readonly pages: number;
}

/** One page of the items about a thing, which the caller has just read as this reader. */
export async function itemsAbout(ctx: AppContext, p: Principal, t: ThingRef, page = 1): Promise<ThingItems> {
  const at = Math.max(1, Math.floor(page) || 1);
  const offset = (at - 1) * THING_ITEMS;
  const about: FindQuery = { about: { thing: `${t.kind}:${t.key}`, seen: true }, publicly: true, sort: { by: 'created', desc: false } };
  const open = await find(ctx, p, { ...about, open: true, limit: THING_ITEMS, offset });
  // The closed ones follow the open ones on the same pages.
  const room = THING_ITEMS - open.rows.length;
  const closed = await find(ctx, p, { ...about, classes: ['done', 'parked'], limit: Math.max(1, room), offset: Math.max(0, offset - open.total) });
  const rows = [...open.rows, ...closed.rows.slice(0, room)];
  const named = new Map((await spaces(ctx.db, p.orgId)).rows.map((w) => [w.slug, w.name]));
  const kinds = new Map(await Promise.all([...new Set(rows.map((r) => r.kind))].map(async (k) => [k, (await kindNamed(ctx.dbRead, p.orgId, k))?.definition] as const)));
  return {
    rows: rows.map((r) => {
      const def = kinds.get(r.kind);
      return { key: r.key, title: r.title, href: itemHref(r.workspace, r.key), cls: r.class, state: (def && stateOf(def, r.state)?.text) ?? r.state, kind: r.kindName, space: named.get(r.workspace) ?? r.workspace, ...(r.owner ? { owner: r.owner } : {}), filed: r.created };
    }),
    open: open.total,
    closed: closed.total,
    page: at,
    pages: Math.max(1, Math.ceil((open.total + closed.total) / THING_ITEMS)),
  };
}

/** `#items:2` is the second page of the list. */
const ITEMS_PART = /^items:(\d{1,4})$/;

const link = (ctx: AppContext, title: string, href: string): string => `[${title.replace(/[[\]]/g, '')}](${ctx.config.PUBLIC_URL}${href})`;

function itemsText(ctx: AppContext, t: ThingRef, items: ThingItems): string[] {
  return [
    '## Items',
    '',
    `${items.open} open and ${items.closed} closed are about it, open ones first:`,
    '',
    ...(items.rows.length ? items.rows.map((r) => `- ${titledLink(r.key, r.title, `${ctx.config.PUBLIC_URL}${r.href}`)}: ${r.state}, ${r.kind} in ${r.space}, filed ${nearDay(r.filed)}`) : ['None that your person may read.']),
    ...(items.page < items.pages ? ['', `More: vantage_read ${thingPath(t)}#items:${items.page + 1}`] : []),
    '',
  ];
}

/** The most of a customer's time one read says. */
const STORY_SAID = 20;

/** What the desks its reader works know of a customer: what waits, and what happened, the newest first. */
async function customerText(ctx: AppContext, p: Principal, t: ThingRef): Promise<string[]> {
  if (!customerKinds(ctx).includes(t.kind)) return [];
  const s = await customerStory(ctx, p, await worked(ctx, p), `${t.kind}:${t.key}`);
  if (!s) return [];
  return [
    '## With the desk',
    '',
    ...(s.again ? [`They called ${s.again} times${s.last ? ' since anyone was in touch' : ''}, and nobody answered.`] : []),
    ...(s.last ? [`Last in touch: ${s.last.me ? 'your person' : s.last.who}, by ${s.last.how}, ${atText(s.last.at)}.`] : []),
    ...s.open.map((r) => `- Open: ${r.href ? link(ctx, r.title, r.href) : r.title}${r.says ? `. ${r.says}` : ''}`),
    ...s.past.slice(0, STORY_SAID).map((x) => `- ${atText(x.at)}: ${x.href ? link(ctx, x.title, x.href) : x.title}${x.says ? `. ${x.says}` : ''}`),
    ...(s.past.length > STORY_SAID ? [`- ${s.past.length - STORY_SAID} more in the last ${s.days} days, on its page`] : []),
    '',
  ];
}

function thingText(ctx: AppContext, t: CatalogThing, items: ThingItems, desk: readonly string[]): string {
  return [
    `# ${t.title}`,
    '',
    `${t.kindTitle} in the catalog, read now as your person. The hub keeps none of this.${t.page ? ` Its page in the catalog: ${t.page}` : ''}`,
    ...(t.health ? ['', `Health: ${t.health.level}${t.health.reasons.length ? `, ${t.health.reasons.join('; ')}` : ''}`] : []),
    ...(t.missing ? ['', 'The catalog no longer finds it where it came from.'] : []),
    '',
    ...desk,
    ...itemsText(ctx, t, items),
    `An item says it is about this thing with a link: vantage_item {"actions":[{"item":"<key>","link":{"rel":"about","target":"${aboutThing(t)}"}}]}`,
    '',
    '## Facts',
    '',
    ...(t.facts.length ? t.facts.map((f) => `- ${f.label}: ${f.at ? atText(f.at) : f.text}`) : ['None it holds that this page can say.']),
    ...(t.drawnThere ? [`- ${t.drawnThere} more, drawn only on its page in the catalog`] : []),
    '',
    ...(t.ties.length ? ['## Tied to', '', ...t.ties.map((x) => `- ${x.label}: ${x.things.map((y) => link(ctx, y.title, y.href)).join(', ')}${x.more ? ` and ${x.more} more` : ''}`), ''] : []),
    '## History',
    '',
    ...(t.history.length ? t.history.map((h) => `- ${atText(h.at)}: ${h.what}${h.by ? `, by ${h.by}` : ''}${h.times ? `, ${h.times} times since ${atText(h.since!)}` : ''}`) : ['Nothing yet.']),
    ...(t.older ? ['- Older changes are on its page in the catalog.'] : []),
    '',
  ].join('\n');
}

/** A thing as text: its items, its facts, what it is tied to, and its history. */
export async function catalogThingText(ctx: AppContext, p: Principal, t: ThingRef): Promise<Omit<TextThing, 'kind'>> {
  const thing = await catalogThing(ctx, p, t);
  const [items, desk] = await Promise.all([itemsAbout(ctx, p, t), customerText(ctx, p, t)]);
  const text = thingText(ctx, thing, items, desk);
  return { address: thingPath(t), version: (await sha256(text)).slice(0, 16), text, link: thingLink(ctx, t) };
}

/** `#items:<n>`: one page of the items alone. The catalog is asked first, as for the page: a thing it does not show the reader has no list. */
export async function thingItemsText(ctx: AppContext, p: Principal, t: ThingRef, part: string): Promise<string | undefined> {
  const page = ITEMS_PART.exec(part)?.[1];
  if (!page) return undefined;
  await catalogThing(ctx, p, t);
  return itemsText(ctx, t, await itemsAbout(ctx, p, t, Number(page))).join('\n');
}
