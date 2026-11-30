import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { itemBody, type ItemPageModel } from './item-page.ts';
import type { Card } from '../tracking/read.ts';
import { setTimeZone } from '../day.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Related } from '../tracking/related.ts';

afterEach(() => {
  setSystemTime();
  setTimeZone('UTC');
});

const NONE: Related = { workspace: 'shop', chain: [], parts: [], partsTotal: 0, partsDone: 0, partsHidden: 0, links: [], linksHidden: 0 };

/** An outcome under SHOP-1, with two parts (one in another workspace) and links both ways. */
const TREE: Related = {
  workspace: 'shop',
  chain: [{ key: 'SHOP-1', title: 'Ship the shop', url: 'https://hub.example.com/w/shop/work/SHOP-1', workspace: 'shop' }],
  parts: [
    { key: 'SHOP-51', title: 'Write the kit', url: 'https://hub.example.com/w/shop/work/SHOP-51', workspace: 'shop', stateText: 'Done', class: 'done', owner: 'user@example.com' },
    { key: 'OPS-7', title: 'Run the kit in the cluster', url: 'https://hub.example.com/w/ops/work/OPS-7', workspace: 'ops', stateText: 'Planned', class: 'not-started', owner: null, forecast: { p50: '2026-12-08', p85: '2026-12-10' }, setsDate: true },
  ],
  partsTotal: 2,
  partsDone: 1,
  partsHidden: 1,
  links: [
    { label: 'Waits on', targets: [{ text: 'SHOP-49', url: 'https://hub.example.com/w/shop/work/SHOP-49', title: 'Build the pipeline kit' }] },
    { label: 'Blocks', targets: [{ text: 'SHOP-60', url: 'https://hub.example.com/w/shop/work/SHOP-60', title: 'Retire the old pipeline' }] },
    { label: 'Decisions', targets: [{ text: 'SHOP-5004', url: 'https://hub.example.com/w/shop/decisions/SHOP-5004', title: 'One pipeline kit' }] },
  ],
  linksHidden: 0,
};

const WS = { id: 'w1', slug: 'shop', name: 'Shop', role: 'author' } as unknown as AccessibleWorkspace;

const card = (over: Partial<Card> = {}): Card => ({
  key: 'SHOP-50',
  kind: 'SHOP',
  kindName: 'Shop roadmap',
  title: 'Move every shop app onto the shared pipeline',
  state: 'building',
  stateText: 'Building',
  class: 'in-progress',
  since: '2026-11-29',
  asker: 'user@example.com',
  owner: null,
  scope: null,
  holders: ['user@example.com'],
  watchers: [],
  watching: false,
  labels: { from: 'SHOP-5004', horizon: 'next' },
  ref: null,
  revision: null,
  parent: null,
  counts: { notes: 0, files: 0, links: 0, events: 1 },
  moves: [],
  version: 1,
  hasBody: true,
  runs: 0,
  related: NONE,
  ...over,
});

const page = (c: Card, ws?: AccessibleWorkspace): string => {
  const m: ItemPageModel = { card: c, body: 'Every app calls the kit.', moves: [], notes: [], history: [], files: [], author: true, held: true, watching: false, keys: { get: (k) => ({ url: `/w/shop/work/${k}` }) }, partKinds: ['SHOP', 'OPS'] };
  return itemBody(ws, 'Shop', m);
};

describe('an item page in plain words', () => {
  test('it says where the item stands, since when, and who works it until when, on the estate clock', () => {
    setSystemTime(new Date('2026-11-30T02:00:00Z'));
    setTimeZone('America/Chicago');
    const html = page(card({ working: { by: 'an agent for user@example.com', until: '2026-11-30T02:40:00Z' } }));
    expect(html).toContain('<b>Building</b> <span class="since">since today</span>');
    expect(html).toContain('Nobody owns it. user@example.com holds it. an agent for user@example.com is working on it until today, 8:40 PM CST.');
  });

  test('work it waits on that has not started is a warning, and the forecast reads as two dates', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const html = page(card({ outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 82 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the pipeline kit.', class: 'not-started' }] } }));
    expect(html).toContain('<b>Waits on <a href="/w/shop/work/SHOP-49">SHOP-49</a></b><a href="/w/shop/work/SHOP-49">SHOP-49</a>, Build the pipeline kit, has not started. This work is under way, but it cannot finish before that does.');
    expect(html).toContain('<small>Likely by</small><strong>Wed, Dec 2</strong>');
    expect(html).toContain('<small>Almost surely by</small><strong>Thu, Dec 3</strong>');
    expect(html).toContain('Based on how long 82 past items took. Counted from when <a href="/w/shop/work/SHOP-49">SHOP-49</a> finishes.');
  });

  test('work it waits on that is under way warns of nothing, and the raw forecast line is not repeated', () => {
    const html = page(card({ forecast: '50% by 2026-12-02', outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 3 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the kit', class: 'in-progress' }] } }));
    expect(html).not.toContain('item-wait');
    expect(html).not.toContain('50% by');
  });

  test('labels read as headings, a key in one is a link, and the body sits under its own heading', () => {
    const html = page(card());
    expect(html).toContain('<span class="caps">From</span><b><a href="/w/shop/work/SHOP-5004">SHOP-5004</a></b>');
    expect(html).toContain('<h2>About this work</h2>');
  });
});

describe("an item's place among the others (VAN-5011)", () => {
  test('the breadcrumb carries the parent chain down to the item', () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toMatch(/SHOP work<\/a>.*<a href="https:\/\/hub.example.com\/w\/shop\/work\/SHOP-1" title="Ship the shop">SHOP-1<\/a>.*<span aria-current="page">SHOP-50<\/span><\/nav>/);
  });

  test('parts list each part with its state, owner, forecast, and workspace, under a bar of done of total', () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toContain('<progress max="2" value="1" aria-label="1 of 2 parts done"></progress><span>1 of 2 done</span>');
    expect(html).toContain('<a class="k" href="https://hub.example.com/w/ops/work/OPS-7">OPS-7</a><span class="t">Run the kit in the cluster</span><span class="m">Planned</span><span class="m">No owner</span>');
    expect(html).toContain('85% by 2026-12-10 · sets the date');
    expect(html).toContain('<span class="pill">ops</span>');
    expect(html).not.toContain('<span class="pill">shop</span>');
    expect(html).toContain('1 more you may not see.');
  });

  test('a person who writes it adds a part by key and detaches one through the link verb', () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toContain('<form class="work-part" data-parent="SHOP-50">');
    expect(html).toContain('data-work="/api/v1/items/OPS-7/links" data-body="{&quot;rel&quot;:&quot;part-of&quot;,&quot;target&quot;:&quot;SHOP-50&quot;,&quot;remove&quot;:true}"');
  });

  test('links read by relation in both directions, each one a link', () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toContain('<h3>Waits on</h3><ul><li><a href="https://hub.example.com/w/shop/work/SHOP-49">SHOP-49</a> <span class="t">Build the pipeline kit</span></li></ul>');
    expect(html).toContain('<h3>Blocks</h3>');
    expect(html).toContain('<h3>Decisions</h3>');
  });

  test('a forecast from its parts links to them and names the part that sets the date', () => {
    const html = page(card({ related: TREE, outlook: { p50: '2026-12-08', p85: '2026-12-10', basis: 'It finishes when its last part does, 1 open part.', fromParts: true, waits: [] } }), WS);
    expect(html).toContain('It finishes when its last part does, <a href="#parts">1 open part</a>. <a href="https://hub.example.com/w/ops/work/OPS-7" title="Run the kit in the cluster">OPS-7</a>, Run the kit in the cluster, is the last to finish and sets the date.');
  });

  test("it opens its own plan and its parent's", () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toContain('<a href="/w/shop/work/SHOP-50/plan">Open in plan</a><a href="/w/shop/work/SHOP-1/plan">Open SHOP-1\'s plan</a>');
  });

  test('an item with no parts and no links says so, and offers no plan', () => {
    const html = page(card(), WS);
    expect(html).toContain('<p class="none">No links.</p>');
    expect(html).not.toContain('/plan');
  });
});
