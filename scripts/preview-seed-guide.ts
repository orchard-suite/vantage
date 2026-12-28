/**
 * The preview hub's program guide (preview-hub.ts calls it): Beacon's
 * features as the catalog answers them, and a guide in its space that
 * covers most of them. Some pages are behind, one feature is gone, and
 * three have no page, so the Guide tab shows each of its lists.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { DOMAIN_KIND, FEATURE_KIND } from '../packages/hub/src/catalog/features.ts';
import { coveredFeatures } from '../packages/hub/src/guide/coverage.ts';
import { spaceGuide } from '../packages/hub/src/guide/of.ts';
import { markPage, seePages } from '../packages/hub/src/guide/seen.ts';
import { accessibleWorkspaces } from '../packages/hub/src/authz.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Each domain, and the features in it that have a page. */
const DOMAINS: Readonly<Record<string, readonly string[]>> = {
  Orders: ['Order filters', 'New order', 'Order history', 'Order notes', 'Split an order', 'Gift orders', 'Order search'],
  Payments: ['Refunds', 'Take a payment', 'Store credit', 'Receipts', 'Payment holds', 'Daily totals', 'Tips'],
  'The floor': ['Shift plan', 'Floor map', 'Clock in', 'Handover notes', 'Break times', 'Task board', 'Store hours'],
  Pricing: ['Price list', 'Price tags', 'Price history', 'Sales', 'Coupons', 'Bundles', 'Price rules'],
};
/** Released, and nobody has written a page yet. */
const NO_PAGE: readonly (readonly [title: string, domain: string, days: number])[] = [['Price tags by season', 'Pricing', 10], ['Morning digest', 'The floor', 17], ['Store maps', 'The floor', 28]];
/** A page whose feature the program took out. */
const GONE = 'Old price notes';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();

const FEATURES = [
  ...Object.entries(DOMAINS).flatMap(([domain, list]) => list.map((title) => ({ title, domain, since: daysAgo(200).slice(0, 10) }))),
  ...NO_PAGE.map(([title, domain, days]) => ({ title, domain, since: daysAgo(days).slice(0, 10) })),
];

/** A stand-in for the catalog's answer about a program's domains and features; anything else goes to the next stand-in. */
export function guideEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const asked = String(init?.body ?? '');
      const kind = [DOMAIN_KIND, FEATURE_KIND].find((k) => asked.includes(`"blueprint":"${k}"`));
      if (!kind) return next(input, init);
      const beacon = asked.includes('"target":"beacon"');
      const rows =
        kind === DOMAIN_KIND
          ? Object.keys(DOMAINS).map((d) => [`beacon/${slug(d)}`, d, 'Platform'])
          : FEATURES.map((f) => [`beacon/${slug(f.title)}`, f.title, 'released', f.since, [`pages: /${slug(f.title)}`], `beacon/${slug(f.domain)}`, f.domain, 'Platform', 'beacon']);
      return Response.json({ rows: beacon ? rows.map((values) => ({ key: values[0], values })) : [] });
    },
    { preconnect: () => undefined },
  );
}

const look = (title: string): string => `## What each part does\n\n| Part | |\n|---|---|\n| **The list** | Newest first. |\n| **The button at the top** | Starts a new one. |\n\n## Who can use it\n\nEvery clerk in the store.\n`;
const CHAPTERS: readonly { readonly title: string; readonly before: string; readonly after: string; readonly uses: readonly string[]; readonly text: string }[] = [
  { title: 'What Beacon is', before: 'Nothing. Start here.', after: 'Say what Beacon is for.', uses: [], text: 'Beacon runs a store from the till to the shelf.' },
  { title: 'Your first day', before: 'What Beacon is.', after: 'Find your shift and your store.', uses: ['Clock in', 'Floor map'], text: '## Start\n\nOpen [Clock in](view:clock-in) and press **Start**.' },
  { title: 'Find a price', before: 'Your first day.', after: 'Answer a shopper who asks what a thing costs.', uses: ['Price list'], text: '## Look it up\n\nThe [Price list](view:price-list) holds every price.' },
  { title: 'Take an order', before: 'Find a price.', after: 'Take an order and find it again.', uses: ['New order', 'Order filters'], text: '## Take it\n\nPress **New order** in [New order](view:new-order).\n\n## Find it again\n\n[Order filters](view:order-filters) narrow the list to one shopper.' },
];

function guide(): { readonly yaml: string; readonly files: Record<string, string> } {
  const pages = [...Object.values(DOMAINS).flat(), GONE];
  const files = Object.fromEntries([...CHAPTERS.map((c) => [`pages/learn/${slug(c.title)}.md`, `${c.text}\n`]), ...pages.map((p) => [`pages/look/${slug(p)}.md`, look(p)])] as [string, string][]);
  const yaml = [
    'title: How to use Beacon',
    'description: How to run a store with Beacon.',
    'guide:',
    '  line: Beacon runs a store from the till to the shelf. Start at the top.',
    '  parts:',
    `    - {name: 'Start', line: 'What it is, and your first day.', chapters: [${CHAPTERS.slice(0, 2).map((c) => slug(c.title)).join(', ')}]}`,
    `    - {name: 'At the till', line: 'Prices and orders.', chapters: [${CHAPTERS.slice(2).map((c) => slug(c.title)).join(', ')}]}`,
    '  shelf:',
    ...Object.entries(DOMAINS).map(([d, list]) => `    - {name: '${d}', pages: [${[...list, ...(d === 'Pricing' ? [GONE] : [])].map(slug).join(', ')}]}`),
    'views:',
    ...CHAPTERS.map((c) => `  - {id: ${slug(c.title)}, title: '${c.title}', kind: doc, file: pages/learn/${slug(c.title)}.md, line: '${c.after}', chapter: {before: '${c.before}', after: '${c.after}'${c.uses.length ? `, uses: [${c.uses.map(slug).join(', ')}]` : ''}}}`),
    ...pages.map((p) => `  - {id: ${slug(p)}, title: '${p}', line: '${p} on one page, for a clerk who needs it in a hurry.', kind: doc, file: pages/look/${slug(p)}.md, features: [${slug(p)}]}`),
  ].join('\n');
  return { yaml: `${yaml}\n`, files };
}

/** Writes Beacon's guide, reads it as of two weeks ago, and moves what the drawing shows as moved. `drafts` are items that hold a page's draft. */
export async function seedGuide(t: TestApp, call: Call, p: Principal, space: string, drafts: readonly string[]): Promise<void> {
  const { yaml, files } = guide();
  await call('POST', `/workspaces/${space}/documents`, { name: 'How to use Beacon', yaml, pages: files });
  const ws = (await accessibleWorkspaces(t.ctx.db, p)).find((w) => w.slug === space)!;
  const book = (await spaceGuide(t.ctx, p, ws))!;
  const features = (await coveredFeatures(t.ctx, p, ws))!;
  await seePages(t.ctx.db, p.orgId, book, new Map(features.map((f) => [f.id, f])));
  await t.ctx.db.query('update guide_pages set since = $3 where org_id = $1 and guide = $2', [p.orgId, book.key, daysAgo(14)]);
  await t.ctx.db.query("update guide_pages set doors_moved = $3 where org_id = $1 and guide = $2 and page = 'shift-plan'", [p.orgId, book.key, daysAgo(6)]);
  await t.ctx.db.query("update guide_pages set pictures_moved = $3 where org_id = $1 and guide = $2 and page = 'refunds'", [p.orgId, book.key, daysAgo(3)]);
  await t.ctx.db.query("update guide_pages set doors_moved = $3 where org_id = $1 and guide = $2 and page = 'old-price-notes'", [p.orgId, book.key, daysAgo(8)]);
  await t.ctx.db.query(
    `update item_rows set labels = labels || '{"feature": "beacon/order-filters"}', state_since = now() - interval '2 days', began = now() - interval '4 days'
      where id in (select id from item_rows where workspace_id = $1 and class = 'done' and coalesce(labels ->> 'type', '') not in ('problem', 'bug', 'question') order by key limit 2)`,
    [ws.id],
  );
  for (const [i, page] of ['order-filters', 'refunds', 'shift-plan', 'take-an-order'].entries()) await markPage(t.ctx.db, p, book, page, 'draft', drafts[i]!);
}
