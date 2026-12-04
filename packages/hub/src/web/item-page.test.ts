import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import { itemBody, type ItemPageModel } from './item-page.ts';
import type { Card } from '../tracking/read.ts';
import { setTimeZone } from '../day.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Related } from '../tracking/related.ts';
import type { TimelineEntry } from './item-timeline.ts';
import type { MoveOption } from '../tracking/gate.ts';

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

const page = (c: Card, ws?: AccessibleWorkspace, timeline: readonly TimelineEntry[] = [], moves: readonly MoveOption[] = []): string => {
  const m: ItemPageModel = { card: c, body: 'Every app calls the kit.', moves, timeline, older: 0, files: [], author: true, held: true, watching: false, keys: { get: (k) => ({ url: `/w/shop/work/${k}` }) }, partKinds: ['SHOP', 'OPS'] };
  return itemBody(ws, m);
};

describe('an item page in plain words', () => {
  test('its properties say where the item stands, since when, and who works it until when, on the estate clock, and Nobody where no one owns it', () => {
    setSystemTime(new Date('2026-11-30T02:00:00Z'));
    setTimeZone('America/Chicago');
    const html = page(card({ working: { by: 'an agent for user@example.com', until: '2026-11-30T02:40:00Z' } }));
    expect(html).toContain('<b>Building</b><span class="since">since today</span>');
    expect(html).toMatch(/<dt>Owner<\/dt><dd><span class="who-line"><span class="face-none sm"[^>]*><\/span><span class="nobody">Nobody<\/span><\/span><\/dd>/);
    expect(html).toMatch(/<dt>Working on it<\/dt><dd><span class="who-line"><span class="avatar face [^"]*"[^>]*><span aria-hidden="true">US<\/span><\/span><span>user<\/span><\/span><\/dd>/);
    expect(html).toContain('<span>an agent for user, until today, 8:40 PM CST</span>');
  });

  test('work it waits on that has not started is a warning, and the forecast reads as two dates', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const html = page(card({ outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 82 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the pipeline kit.', class: 'not-started' }] } }));
    expect(html).toContain('<b>Waits on <a class="key" href="/w/shop/work/SHOP-49">SHOP-49</a></b><a class="key" href="/w/shop/work/SHOP-49">SHOP-49</a>, Build the pipeline kit, has not started. This work is under way, but it cannot finish before that does.');
    expect(html).toContain('<small>Likely by</small><strong>Wed, Dec 2</strong>');
    expect(html).toContain('<small>Almost surely by</small><strong>Thu, Dec 3</strong>');
    expect(html).toContain('Based on how long 82 past items took. Counted from when <a class="key" href="/w/shop/work/SHOP-49">SHOP-49</a> finishes.');
  });

  test('the timeline names who wrote each entry, tags it, and reads each field change old to new', () => {
    const html = page(card(), undefined, [
      { at: '2026-11-30T12:00:00Z', by: 'person', who: 'user@example.com', what: 'created it', changes: [{ field: 'Size', to: 'M' }] },
      { at: '2026-11-30T12:05:00Z', by: 'agent', who: 'shop on a laptop', for: 'user@example.com', what: 'moved it', changes: [{ field: 'State', from: 'planned', to: 'building' }] },
      { at: '2026-11-30T13:00:00Z', by: 'proof', who: 'Vantage', what: 'graded it proven', changes: [] },
    ]);
    expect(html).toContain('</b><span class="tl-what">created it</span>');
    expect(html).toContain('<dt>Size</dt><dd><s>not set</s>');
    expect(html).toContain('<b>shop on a laptop</b><span class="tl-for">for user</span><span class="tl-tag agent">agent</span>');
    expect(html).toMatch(/<dt>State<\/dt><dd><s>planned<\/s><svg[\s\S]*?<\/svg><span>building<\/span>/);
    expect(html).toContain('data-by="proof"');
    expect(html).toContain('data-name="timeline"');
  });

  test('the state button opens the moves open to the reader, and a move that needs a note asks for it first', () => {
    const moves = [{ to: 'shipped', toText: 'Shipped', label: 'ship it', needs: [] }, { to: 'dropped', toText: 'Dropped', label: 'drop', needs: ['note'] }] as unknown as MoveOption[];
    const html = page(card(), WS, [], moves);
    expect(html).toContain('<div class="cs-statebtn" data-moves>');
    expect(html).toContain('data-value="shipped">Ship it, to Shipped</button>');
    expect(html).toContain('<form class="work-move cs-note" data-api="/api/v1/items/SHOP-50/move" data-to="dropped" hidden>');
    expect(html).toContain('<form class="work-move" data-api="/api/v1/items/SHOP-50/move" data-to="shipped" hidden>');
  });

  test('a forecast whose two dates agree says the day once', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const html = page(card({ outlook: { p50: '2026-12-04', p85: '2026-12-04', basis: 'Based on how long 33 past items by user@example.com took.', fromParts: false, waits: [] } }));
    expect(html).toContain('<small>Almost surely by</small><strong>Fri, Dec 4</strong>');
    expect(html).not.toContain('Likely by</small>');
    expect(html).toContain('33 past items by user took.');
  });

  test('work it waits on that is under way warns of nothing, and the raw forecast line is not repeated', () => {
    const html = page(card({ forecast: '50% by 2026-12-02', outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 3 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the kit', class: 'in-progress' }] } }));
    expect(html).not.toContain('item-wait');
    expect(html).not.toContain('50% by');
  });

  test('a stale item names each thing that moved as a link, counts the rest, and says who decides', () => {
    const html = page(card({ stale: { moved: [{ name: 'SHOP-2001', url: '/w/shop/decisions/SHOP-2001', change: 'changed: orders queue first' }, { name: 'standard/shop@5', url: null, change: 'lines moved since edition 4: checkout-3 changed' }], more: 2, hidden: 1 } }));
    expect(html).toContain('<b>Stale: what it was approved against moved</b>');
    expect(html).toContain('<li><a href="/w/shop/decisions/SHOP-2001">SHOP-2001</a> changed: orders queue first</li>');
    expect(html).toContain('<li>standard/shop@5 lines moved since edition 4: checkout-3 changed</li>');
    expect(html).toContain('<li>2 more moved</li><li>1 more moved where you cannot open</li>');
    expect(html).toContain('until its owner says it still holds');
    expect(page(card())).not.toContain('Stale:');
  });

  test('labels read as properties, a key in one is a link, and the body sits under its own heading', () => {
    const html = page(card());
    expect(html).toContain('<dt>From</dt><dd><a class="key" href="/w/shop/work/SHOP-5004">SHOP-5004</a></dd>');
    expect(html).toContain('<h2>What the work is</h2>');
  });
});

describe("an item's place among the others (VAN-5011)", () => {
  test('it says what it is part of, naming the parent item, never a kind', () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toContain('<span>Part of</span><a class="key" href="https://hub.example.com/w/shop/work/SHOP-1" data-card-title="Ship the shop">SHOP-1</a><a href="https://hub.example.com/w/shop/work/SHOP-1">Ship the shop</a>');
    expect(html).toContain('<dt>Parent</dt>');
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

  test('an item with parts opens its own plan', () => {
    const html = page(card({ related: TREE }), WS);
    expect(html).toContain('<a href="/w/shop/work/SHOP-50/plan">Open in plan</a>');
  });

  test('an item with no parts and no links draws no empty sections, and offers no plan', () => {
    const html = page(card(), WS);
    expect(html).not.toContain('id="links"');
    expect(html).not.toContain('/plan');
  });
});

describe('the agents that work an item (VAN-3065, ORC-0060)', () => {
  test('its live run, its runs panel, the templates its owner may hand it to, and its delegation sit on the case file', () => {
    const live = { run: 'g-7', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 1, trigger: 'person', startedAt: '2026-12-01T15:00:00Z', step: 'write the brief', status: 'started' as const, steps: 3, outcome: null, retry: null, endedAt: null, acted: null };
    const round = { run: 'g-7', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 1, trigger: 'person', at: '2026-12-01T15:00:00Z', position: 4, steps: [{ step: 'write the brief', status: 'started' as const, links: [], at: '2026-12-01T15:01:00Z' }], earlier: 2, end: null, acted: null };
    const agents = {
      runs: { api: '/api/v1/items/SHOP-50', rounds: [round], total: 1, live, author: true },
      offer: { templates: [{ name: 'brief-writer', title: 'brief-writer', discipline: 'work', version: 3, owner: null, model: null, tested: 'passed', agentId: 'agt_1' }], mayHand: true },
      delegation: { by: 'Ada Example', agent: 'brief-writer', href: '/agents/agt_1/delegations/3', may: ['link items', 'write a status update'], mayNot: ['close an item with no proof'] },
    };
    const m: ItemPageModel = { card: card(), body: 'Every app calls the kit.', moves: [], timeline: [], older: 0, files: [], author: true, held: false, watching: false, keys: { get: (k) => ({ url: `/w/shop/work/${k}` }) }, partKinds: [], agents, reader: 'u1' };
    const html = itemBody(undefined, m);
    expect(html).toContain('Step 3: write the brief, started');
    expect(html).toContain('<h2 id="w-runs">Agent runs</h2>');
    expect(html).toContain('Hand to an agent');
    expect(html).toContain('data-work="/api/v1/items/SHOP-50/hand"');
    expect(html).toContain('<b>Ada Example</b> delegated it to <b>brief-writer</b>.');
    expect(html).toContain('<span class="chip">close an item with no proof</span>');
    expect(html).toContain('href="/agents/agt_1/delegations/3"');
    expect(html.indexOf('Step 3')).toBeLessThan(html.indexOf('Agent runs'));
    // An item no agent works shows none of it.
    const quiet = itemBody(undefined, { ...m, agents: undefined });
    expect(quiet).not.toContain('Agent runs');
    expect(quiet).not.toContain('Hand to an agent');
  });
});
