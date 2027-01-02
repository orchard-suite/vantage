import { criteriaOf } from '../tracking/criteria.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { afterEach, describe, expect, setSystemTime, test } from 'bun:test';
import type { ItemPageModel } from './item-page.ts';
import { parentAsk } from './item-parent.ts';
import { itemModel, standsOf, type ItemModel, type PropValue } from './item-model.ts';
import type { Card } from '../tracking/read.ts';
import { calendarDay, setTimeZone } from '../day.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Related } from '../tracking/related.ts';
import type { TimelineEntry } from './item-timeline.ts';
import type { MoveOption } from '../tracking/gate.ts';
import type { OpenPart } from '../tracking/schedule.ts';
import { splitOf } from './item-epic.ts';
import { evidenceRows } from './work-evidence.ts';

afterEach(() => {
  setSystemTime();
  setTimeZone('UTC');
});

const NONE: Related = { workspace: 'shop', chain: [], parts: [], partsTotal: 0, partsDone: 0, partsSealed: [], partsHidden: 0, links: [], linksHidden: 0 };

/** An outcome under SHOP-1, with two parts (one in another workspace) and links both ways. */
const TREE: Related = {
  workspace: 'shop',
  chain: [{ key: 'SHOP-1', title: 'Ship the shop', url: 'https://hub.example.com/w/shop/work/SHOP-1', workspace: 'shop', state: { text: 'triage', cls: 'not-started' } }],
  parts: [
    { key: 'SHOP-51', title: 'Write the kit', url: 'https://hub.example.com/w/shop/work/SHOP-51', workspace: 'shop', since: '2026-12-20', stateText: 'Done', class: 'done', look: 'certified', owner: 'user@example.com' },
    { key: 'OPS-7', title: 'Run the kit in the cluster', url: 'https://hub.example.com/w/ops/work/OPS-7', workspace: 'ops', since: '2026-12-20', stateText: 'Planned', class: 'not-started', look: 'planned', owner: null, forecast: { p50: '2026-12-08', p85: '2026-12-10' }, setsDate: true },
  ],
  partsTotal: 2,
  partsDone: 1,
  partsSealed: [],
  partsHidden: 1,
  links: [
    { label: 'Waits on', targets: [{ text: 'SHOP-49', url: 'https://hub.example.com/w/shop/work/SHOP-49', title: 'Build the pipeline kit' }] },
    { label: 'Frees', targets: [{ text: 'SHOP-60', url: 'https://hub.example.com/w/shop/work/SHOP-60', title: 'Retire the old pipeline' }] },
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
  filed: '2026-11-20',
  asker: 'user@example.com',
  owner: null,
  scope: null,
  holders: ['user@example.com'],
  watchers: [],
  watching: false,
  labels: { from: 'SHOP-5004', horizon: 'next' },
  tags: [], shares: {},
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

const base = (c: Card, o: Partial<ItemPageModel> = {}): ItemPageModel => ({ card: c, body: 'Every app calls the kit.', moves: [], lifecycle: { states: [{ id: 'open', text: 'open', class: 'not-started' }, { id: 'doing', text: 'doing', class: 'in-progress' }, { id: 'done', text: 'done', class: 'done' }], at: 'open' }, talk: { threads: [], entries: [], older: 0, keys: [], said: new Set() }, files: [], author: true, held: true, watching: false, keys: { get: (k) => ({ url: `/w/shop/work/${k}` }) }, partKinds: ['SHOP', 'OPS'], ...o });

const page = (c: Card, ws?: AccessibleWorkspace, entries: readonly TimelineEntry[] = [], moves: readonly MoveOption[] = []): ItemModel => itemModel(ws, base(c, { talk: { threads: [], entries, older: 0, keys: [], said: new Set() }, moves }));

/** One property's value, by its label, from any group of the side column. */
const prop = (m: ItemModel, label: string): PropValue | undefined => [...m.side.who, ...m.side.plan, ...m.side.whence].find((p) => p.label === label)?.value;

const AGENT: AgentShown = { label: 'shop on laptop-1', person: { id: 'u1', name: 'user' }, ai: 'claude', place: { on: 'computer', text: 'laptop-1, in T3 Code' } };

describe('an item page in plain words', () => {
  test('its properties say where the item stands, since when, and who works it until when, on the estate clock, and Nobody where no one owns it', () => {
    setSystemTime(new Date('2026-11-30T02:00:00Z'));
    setTimeZone('America/Chicago');
    const m = page(card({ working: { by: 'shop on laptop-1 for user@example.com', agent: AGENT, until: '2026-11-30T02:40:00Z' } }));
    expect(prop(m, 'State')).toEqual({ kind: 'state', cls: 'in-progress', text: 'Building', since: 'today' });
    expect(prop(m, 'Owner')).toEqual({ kind: 'nobody' });
    expect(prop(m, 'Working on it')).toEqual({ kind: 'people', who: ['user@example.com'] });
    expect(prop(m, 'Working')).toEqual({ kind: 'agent', shown: AGENT, words: 'until today, 8:40 PM CST' });
  });

  test('it carries Start, beside what stops the item, so the page can offer both', () => {
    const pick = { host: 'sandbox', template: 'builder', title: 'builder' };
    const blockers = { head: 'Nothing stops it', ready: true, steps: [], go: false, untouched: true, span: 'an hour' };
    const m = itemModel(WS, base(card(), { start: { picks: [pick], default: pick }, blockers }));
    expect(m.start).toEqual({ picks: [pick], default: pick });
    expect(m.blockers).toEqual(blockers);
  });

  test('its head says where it stands and who works it in a sentence: the run at work, a paused run, the people on it, or nobody', () => {
    setSystemTime(new Date('2026-12-01T18:00:00Z'));
    setTimeZone('America/Chicago');
    const says = (over: Partial<Card>, me?: string): string => standsOf(card(over), me);
    expect(says({ working: { by: 'shop on laptop-1 for user@example.com', agent: AGENT, until: '2026-11-30T02:40:00Z', seen: '2026-11-30T01:59:00Z' } })).toBe('Building since Sun, Nov 29. Claude for user works on it now.');
    // Working for the reader, it says no "for": the page names the reader as you.
    expect(says({ working: { by: 'shop on laptop-1 for user@example.com', agent: AGENT, until: '2026-11-30T02:40:00Z', seen: '2026-11-30T01:59:00Z' } }, 'user@example.com')).toBe('Building since Sun, Nov 29. Claude works on it now.');
    expect(says({ resume: { agent: 'shop on laptop-1', shown: AGENT, until: '2026-12-01T21:00:00Z' } })).toBe('Building since Sun, Nov 29. Paused: Claude can pick it up again until today, 3:00 PM CST.');
    expect(says({})).toBe('Building since Sun, Nov 29. User is on it.');
    expect(says({}, 'user@example.com')).toBe('Building since Sun, Nov 29. You are on it.');
    expect(says({ holders: [], state: 'resting', stateText: 'started, paused', since: '2026-11-29' })).toBe('Started, paused since Sun, Nov 29. Nobody works on it now.');
    expect(says({ holders: [], state: 'planned', stateText: 'planned', class: 'not-started' })).toBe('Planned since Sun, Nov 29. Nobody has started it.');
    expect(says({ holders: [], state: 'shipped', stateText: 'shipped', class: 'done', since: '2026-11-29' })).toBe('Shipped on Sun, Nov 29.');
    expect(page(card({ holders: [] })).state.says).toBe('Building since Sun, Nov 29. Nobody works on it now.');
  });

  test('a done item shows a certificate only when proof or a second person made it done, never on someone\'s word alone (VAN-3079)', () => {
    const done = (over: Partial<Card>): ItemModel['hero'] => page(card({ holders: [], state: 'shipped', stateText: 'shipped', class: 'done', ...over })).hero;
    expect([done({ grade: 'proven' })?.look, done({ grade: 'approved' })?.look, done({ grade: 'attested' })?.look]).toEqual(['certified', 'certified', 'word']);
    // Only proof it named and has not landed stays amber; none named is done on a word, calmly (VAN-3207).
    expect([done({ grade: 'attested', awaitsProof: true })?.look, done({ grade: 'attested', awaitsProof: true })?.line]).toEqual(['unproven', 'The proof it names has not certified it yet.']);
    // A request is over when it is answered: nobody owes proof of an answer.
    const answered = itemModel(undefined, base(card({ holders: [], state: 'resolved', stateText: 'resolved', class: 'done', grade: 'attested' }), { root: 'request' })).hero;
    expect([answered?.head, `${answered?.eyebrow} ${answered?.line}`.includes('proof')]).toEqual(['Resolved.', false]);
    // A commit that landed is proof on its way: the page waits for its release, and never says nothing landed.
    const landed = evidenceRows([{ rel: 'proof', target: `commit:git.example.com/acme/shop@${'c'.repeat(40)}@2026-11-29T10:00:00Z` }]);
    const reported = itemModel(undefined, base(card({ holders: [], state: 'reported', stateText: 'reported done', class: 'done', grade: 'attested', awaitsProof: true }), { evidence: landed }));
    expect([reported.hero?.ships, reported.hero?.facts.at(-1)?.small, reported.folds.commits, reported.standing?.rows[0]?.text]).toEqual([true, 'landed, not released yet', '1 landed, none released yet', 'Landed']);
    // Work under way reads as building only while someone or a run is on it.
    expect([page(card({})).hero?.look, page(card({ holders: [] })).hero?.look, page(card({ holders: [], state: 'planned', class: 'not-started' })).hero]).toEqual(['building', 'paused', undefined]);
  });

  test('the forecast leads with its two dates and its range, counted from the work it waits on', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const m = page(card({ outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 82 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the pipeline kit.', class: 'not-started' }] } }));
    expect([m.forecast?.head, m.forecast?.sub, m.forecast?.review]).toEqual(['Likely Wed, Dec 2', 'almost surely by Thu, Dec 3', false]);
    expect(m.forecast?.range).toEqual({ likely: 0.6, surely: 0.8, likelyText: 'Wed, Dec 2', surelyText: 'Thu, Dec 3' });
    expect(m.forecast?.basis.html).toBe('Based on how long 82 past items took. Counted from when <a class="key" href="/w/shop/work/SHOP-49">SHOP-49</a> (Build the pipeline kit) finishes.');
  });

  test('an item in review is done when the reader approves it, and its range is only for a send back', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const outlook = { p50: '2026-11-30', p85: '2026-12-02', basis: 'Based on how long 45 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the kit', class: 'in-progress' as const }] };
    const m = page(card({ state: 'review', stateText: 'In review', outlook }));
    expect([m.forecast?.head, m.forecast?.sub, m.forecast?.review]).toEqual(['Done when it is approved', 'if sent back, likely tomorrow, almost surely by Wed, Dec 2', true]);
    expect(m.forecast?.basis.html).toBe('Based on how long 45 past items took.');
  });

  test('the history names who made each change, newest first, and says which kinds of writer it holds', () => {
    const m = page(card(), undefined, [
      { at: '2026-11-30T12:00:00Z', by: 'person', who: 'user@example.com', what: 'created it', changes: [{ field: 'Size', to: 'M' }] },
      { at: '2026-11-30T12:05:00Z', by: 'agent', who: 'shop on a laptop', for: 'user@example.com', what: 'moved it', changes: [{ field: 'State', from: 'planned', to: 'building' }] },
      { at: '2026-11-30T13:00:00Z', by: 'proof', who: 'Vantage', what: 'graded it proven', changes: [] },
    ]);
    expect(m.notes.history?.rows.map((r) => [r.by, r.name, r.what, r.more])).toEqual([
      ['proof', 'Vantage', 'graded it proven', []],
      ['agent', 'shop on a laptop', 'moved it', ['State: planned to building']],
      ['person', 'user', 'created it', ['Size: M']],
    ]);
    expect(m.notes.history?.kinds).toEqual(['person', 'agent', 'proof']);
  });

  test('the band offers the moves open to the reader, each with where it leads, and a move that needs a note asks for it', () => {
    const moves = [{ to: 'shipped', toText: 'Shipped', label: 'ship it', needs: [] }, { to: 'open', toText: 'Open', label: 'reopen', needs: [] }, { to: 'dropped', toText: 'Dropped', label: 'drop', needs: ['note'] }] as unknown as MoveOption[];
    const states = [{ id: 'open', text: 'open', class: 'not-started' as const }, { id: 'doing', text: 'doing', class: 'in-progress' as const }, { id: 'shipped', text: 'shipped', class: 'done' as const }, { id: 'dropped', text: 'dropped', class: 'parked' as const }];
    const m = itemModel(WS, base(card(), { moves, lifecycle: { states, at: 'doing' } }));
    expect(m.state.moves).toEqual([
      { to: 'shipped', label: 'Ship it, to Shipped', button: 'Ship it', note: 'none', way: 'on', done: true },
      { to: 'open', label: 'Reopen, to Open', button: 'Reopen', note: 'none', way: 'back' },
      { to: 'dropped', label: 'Drop, to Dropped', button: 'Drop', note: 'required', way: 'aside' },
    ]);
    // The road runs the states that lead to done; a parked one stands aside of it, and an item parked marks none.
    expect(m.track).toEqual([
      { text: 'Open', at: 'past' },
      { text: 'Doing', at: 'now' },
      { text: 'Shipped', at: 'next' },
    ]);
    expect(itemModel(WS, base(card(), { lifecycle: { states, at: 'dropped' } })).track?.map((x) => x.at)).toEqual(['next', 'next', 'next']);
  });

  test('it is the reader\'s move only when the one fold names them as who moves next (ORC-4026)', () => {
    const at = '2026-12-13T15:00:00.000Z';
    const of = (moving: Card['moving']) => itemModel(WS, base(card(moving ? { moving } : {}), { reader: 'u-ada' })).state.yours;
    expect(of({ kind: 'person', who: 'u-ada', since: at })).toBe(true);
    expect(of({ kind: 'person', who: 'u-bob', since: at })).toBe(false);
    expect(of({ kind: 'run', who: 'run-a', since: at })).toBe(false);
    expect(of(undefined)).toBe(false);
  });

  test('a body draws its Done when list once, a proposal block never as prose, and the agent notes apart', () => {
    const body = 'Every app calls the kit.\n\n```proposal\nreason: r\nchanges: []\n```\n\n## Done when\n\n- The kit answers\n\n## Notes\n\nLater.\n\n## For the agent\n\nRead the kit.';
    const m = itemModel(WS, base(card({ criteria: [{ n: 1, text: 'The kit answers', tick: null }] }), { body }));
    const b = m.body?.kind === 'work' ? m.body : undefined;
    expect(b?.lead?.html).toContain('Every app calls the kit.');
    expect(b?.sections.map((x) => [x.title, x.first])).toEqual([['Notes', 'Later']]);
    expect(b?.agent?.html).toContain('Read the kit.');
    expect(JSON.stringify(b)).not.toContain('Done when');
    expect(JSON.stringify(b)).not.toContain('reason: r');
    expect(m.criteria?.rows.map((r) => r.text)).toEqual(['The kit answers']);
  });

  test("a Done when line's link stays a link with its whole address, in the line and its proof, and markup in it never runs", () => {
    const [line] = criteriaOf('## Done when\n\n- [Prices as Built](https://docs.example.com/prices_as_built) says **so** <img src=x>.', []);
    const m = itemModel(WS, base(card({ criteria: [{ ...line!, tick: { text: line!.text, evidence: { check: '[the run](https://ci.example.com/run_8_8)' }, at: '2026-12-01T12:00:00Z' } }, { ...line!, n: 2 }] })));
    const row = m.criteria!.rows[0]!;
    expect(row.text).toBe('Prices as Built says so <img src=x>.');
    expect(row.line.html).toContain('href="https://docs.example.com/prices_as_built"');
    expect(row.line.html).toEndWith('Prices as Built</a> says <strong>so</strong> &lt;img src=x&gt;.');
    expect(row.met!.html).toContain('href="https://ci.example.com/run_8_8"');
    expect(m.move.open).toEqual([row.line]);
  });

  test('a forecast whose two dates agree says the day once', () => {
    setSystemTime(new Date('2026-11-29T18:00:00Z'));
    const m = page(card({ outlook: { p50: '2026-12-04', p85: '2026-12-04', basis: 'Based on how long 33 past items by user@example.com took.', fromParts: false, waits: [] } }));
    expect([m.forecast?.head, m.forecast?.sub]).toEqual(['Almost surely by Fri, Dec 4', undefined]);
    expect(m.forecast?.basis.html).toContain('33 past items by user took.');
  });

  test('the raw forecast line is not repeated beside the forecast', () => {
    const m = page(card({ forecast: '50% by 2026-12-02', outlook: { p50: '2026-12-02', p85: '2026-12-03', basis: 'Based on how long 3 past items took.', fromParts: false, waits: [{ key: 'SHOP-49', title: 'Build the kit', class: 'in-progress' }] } }));
    expect(prop(m, 'Forecast')).toBeUndefined();
  });

  test('a stale item carries what moved, and an item that is not stale carries nothing', () => {
    const rule = { tag: 'New rule', title: 'Refunds settle in a day', swaps: [{ now: [{ t: 'A refund settles in a day.' }] }], meta: 'user@example.com accepted it Dec 4.', says: 'A rule was added' };
    const said = (list: readonly (typeof rule)[], hidden = 0, mine = true) => {
      const m = itemModel(WS, { ...base(card()), changed: { list, hidden, read: 'mark', mine } });
      return [m.card.say, m.card.changes?.hidden, m.card.bar.find((b) => b.kind === 'holds')];
    };
    const holds = { kind: 'holds', read: 'mark' } as const;
    expect(said([rule])).toEqual(['A rule was added after you approved this.', undefined, holds]);
    expect(said([rule, { ...rule, title: 'Refunds are logged' }], 1, false)).toEqual(['Three things changed after this was approved.', 'One more changed where you cannot open it.', holds]);
    expect(page(card()).card.changes).toBeUndefined();
  });

  test('labels read as properties, a key in one is a link, and the body is the work', () => {
    const m = page(card());
    expect(prop(m, 'From')).toEqual({ kind: 'keyed', html: '<a class="key" href="/w/shop/work/SHOP-5004">SHOP-5004</a>' });
    expect(m.body?.kind === 'work' ? m.body.lead?.html : '').toContain('Every app calls the kit.');
  });
});

describe("an item's place among the others (VAN-5011)", () => {
  test('it names its parent with its state, and says when the move the parent waits on is the reader\'s', () => {
    const m = page(card({ related: TREE }), WS);
    expect(m.partOf).toEqual({ above: [], parent: { key: 'SHOP-1', url: 'https://hub.example.com/w/shop/work/SHOP-1', title: 'Ship the shop', state: { text: 'Triage', cls: 'not-started' } } });
    const asked = itemModel(WS, { ...base(card({ related: TREE }), { moves: [] }), parent: { word: 'Epic', around: { parts: [], partsSealed: [], partsHidden: 0 }, parts: { done: 0, total: 1 }, asks: 'answer its question' } });
    expect(asked.partOf?.parent).toMatchObject({ parts: { done: 0, total: 1 }, asks: 'answer its question' });
    // A parent that only waits to be started never takes a part's card over: the part keeps its own start.
    expect(parentAsk('not-started', 'Ada Example, to start it or hand it to agents: nobody holds it and it is not delegated')).toBeUndefined();
    expect(parentAsk('not-started', 'Ada Example, to answer its question: which shop')).toBe('answer its question');
  });

  test('parts list each part with its state, owner, forecast, and space, with done of total', () => {
    const p = page(card({ related: TREE }), WS).parts;
    expect([p?.done, p?.total, p?.hidden]).toEqual([1, 2, 1]);
    expect(p?.rows[1]).toEqual({ key: 'OPS-7', url: 'https://hub.example.com/w/ops/work/OPS-7', title: 'Run the kit in the cluster', cls: 'not-started', look: 'planned', state: 'Planned', owner: null, when: `By ${calendarDay('2026-12-10')}`, setsDate: true, away: 'ops' });
    expect(p?.rows[0]?.away).toBeUndefined();
  });

  test('a person who writes it adds a part; a reader does not', () => {
    expect(page(card({ related: TREE }), WS).parts?.add).toBe('Add a part by its key, like SHOP-12');
    expect(itemModel(WS, base(card({ related: TREE }), { author: false })).parts?.add).toBeUndefined();
  });

  test('links read by relation in both directions', () => {
    expect(page(card({ related: TREE }), WS).links?.groups.map((g) => g.label)).toEqual(['Blocked by', 'Frees', 'Decisions']);
  });

  test('a forecast from its parts links to them and names the part that sets the date', () => {
    const m = page(card({ related: TREE, outlook: { p50: '2026-12-08', p85: '2026-12-10', basis: 'It finishes when its last part does, 1 open part.', fromParts: true, waits: [] } }), WS);
    expect(m.forecast?.basis.html).toBe('It finishes when its last part does, <a href="#parts">1 open part</a>. The last to finish is <a href="https://hub.example.com/w/ops/work/OPS-7" title="Run the kit in the cluster">OPS-7</a> (Run the kit in the cluster), so it sets the date.');
  });

  test('an item with parts opens its parts; one with no parts and no links has neither', () => {
    expect(page(card({ related: TREE }), WS).plan).toBe('/w/shop/work/SHOP-50/parts');
    const bare = page(card(), WS);
    expect([bare.plan, bare.links]).toEqual([undefined, undefined]);
  });
});

describe('the parts of an epic, by what can start now (VAN-3181)', () => {
  const part = (n: number, o: Partial<OpenPart> = {}): OpenPart => ({ key: `SHOP-${n}`, title: `Part ${n}`, url: `/w/shop/work/SHOP-${n}`, size: 'm', priority: null, ready: 'ready', starts: null, builds: true, stands: false, asked: false, under: [], waits: [], held: false, ...o });
  const split = (parts: readonly OpenPart[], links: Related['links'] = []) =>
    splitOf({ card: card({ related: { ...NONE, parts: parts.map((p) => ({ key: p.key, title: p.title, url: p.url, workspace: 'shop', since: '2026-12-20', stateText: 'Ready', class: 'not-started', look: 'planned', owner: null })), partsTotal: parts.length, links } }), parts, schedule: { now: '2026-12-28T12:00:00Z', programs: [], moves: [], times: '' }, steps: [], starts: true, asks: false, whole: false })!;
  const at = (s: ReturnType<typeof split>) => Object.fromEntries(s.groups.map((g) => [g.at, g.rows.map((r) => [r.key, r.act?.kind === 'start' ? r.act.goals : undefined])]));

  test('a part that waits on parts starts them first, in order, and one that waits on work outside the epic offers no start', () => {
    expect(at(split([part(1), part(2, { waits: ['SHOP-1'] }), part(3, { waits: ['SHOP-2'] }), part(4, { waits: ['OPS-9'] }), part(5, { run: 'r1' }), part(6, { stands: true })]))).toEqual({
      working: [['SHOP-5', undefined]],
      next: [['SHOP-6', undefined]],
      ready: [['SHOP-1', ['SHOP-1']]],
      later: [['SHOP-2', ['SHOP-1', 'SHOP-2']], ['SHOP-3', ['SHOP-1', 'SHOP-2', 'SHOP-3']], ['SHOP-4', undefined]],
    });
  });

  test('open work the epic itself waits on is said on its card, though it holds no part', () => {
    const target = (text: string, cls: 'not-started' | 'done') => ({ text, title: `Title of ${text}`, url: `/w/shop/work/${text}`, state: { text: cls, cls } });
    expect(split([part(1)], [{ label: 'Waits on', targets: [target('SHOP-90', 'not-started'), target('SHOP-91', 'done')] }]).last.map((x) => x.key)).toEqual(['SHOP-90']);
  });
});

describe('the agents that work an item (VAN-3065, ORC-0060)', () => {
  test('its runs panel and its delegation sit on the case file', () => {
    const live = { run: 'g-7', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 1, trigger: 'person', startedAt: '2026-12-01T15:00:00Z', step: 'write the brief', status: 'started' as const, steps: 3, outcome: null, retry: null, endedAt: null, acted: null };
    const round = { run: 'g-7', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 1, trigger: 'person', at: '2026-12-01T15:00:00Z', position: 4, steps: [{ step: 'write the brief', status: 'started' as const, links: [], at: '2026-12-01T15:01:00Z' }], earlier: 2, end: null, acted: null };
    const agents = {
      runs: { api: '/api/v1/items/SHOP-50', rounds: [round], total: 1, live, author: true },
      delegation: { by: 'Ada Example', agent: 'brief-writer', href: '/agents/agt_1/delegations/3', may: ['link items', 'write a status update'], mayNot: ['close an item with no proof'] },
    };
    const m = itemModel(undefined, base(card(), { held: false, partKinds: [], agents, reader: 'u1' }));
    expect(m.agents?.runs.live?.step).toBe('write the brief');
    expect(m.side.delegation).toEqual(agents.delegation);
    // An item no agent works shows none of it.
    const quiet = itemModel(undefined, base(card(), { partKinds: [] }));
    expect([quiet.agents, quiet.side.delegation]).toEqual([undefined, undefined]);
  });
});

describe("the band says what the reader's move decides", () => {
  const AGENTIC = [
    { id: 'triage', text: 'Triage', class: 'not-started' },
    { id: 'shaping', text: 'Shaping', class: 'not-started' },
    { id: 'ready', text: 'Ready', class: 'not-started' },
    { id: 'building', text: 'Building', class: 'in-progress' },
    { id: 'declined', text: 'Declined', class: 'parked' },
  ] as const;
  const move = (to: string, label: string): MoveOption => ({ to, toText: to, label, needs: [], approval: true, people: false, agents: false, independent: false });
  const at = (state: string, moves: readonly MoveOption[]): ItemModel => itemModel(WS, base(card({ state }), { lifecycle: { states: AGENTIC, at: state }, moves }));

  test('work the team filed is never asked whether to do it, and a task that is the reader\'s says what Done frees (VAN-3214)', () => {
    expect(at('triage', [move('shaping', 'approve'), move('declined', 'decline')]).state.ask).toBeUndefined();
    expect(at('shaping', [move('ready', 'approve'), move('declined', 'decline')]).state.ask).toBeUndefined();
    // A task is an act, never a decision to take on: one that is the reader's says Done ends it and what Done frees, and Done leads.
    const step = (o: Partial<ItemPageModel>): ItemModel => itemModel(WS, base(card({ state: 'open', class: 'not-started', related: { ...NONE, links: TREE.links }, moving: { kind: 'person', who: 'u1', since: '2026-11-29T00:00:00.000Z' } }), { moves: [move('doing', 'start'), move('done', 'done')], task: true, doneTo: 'done', ...o }));
    expect(step({ reader: 'u1' }).state).toMatchObject({ ask: 'This step is yours. Do it, then press Done. That frees SHOP-60, Retire the old pipeline.', lead: 'done' });
    expect(step({ reader: 'u2' }).state.ask).toBeUndefined();
  });

  const shaping = (plan: NonNullable<Card['plan']>, o: Partial<ItemPageModel> = {}): ItemModel =>
    itemModel(WS, base(card({ state: 'shaping', plan }), { lifecycle: { states: AGENTIC, at: 'shaping' }, moves: [move('ready', 'approve'), move('declined', 'decline')], step: { state: 'shaping', step: 'Shaping', button: 'Shape it with Sprout' }, me: 'user@example.com', ...o }));

  test('a plan that lacks what its approval needs says what is missing, leads with Shape it with Sprout (VAN-5043), is the reader\'s move while their own agents sit idle, and names a declined item it waits on', () => {
    const m = shaping({ ready: false, missing: ['a Done when list', 'a size'], to: 'ready' });
    expect(m.shape).toEqual({ ready: false, missing: 'a Done when list and a size', to: 'ready' });
    expect(m.sprout).toEqual({ button: 'Shape it with Sprout', lead: true });
    expect(m.sendBack).toBeUndefined();
    // The reader's own agents hold the approval and none works it: no agent starts by itself, so the press is the reader's, never "Not your move".
    const idle = card({ state: 'shaping', stateText: 'Shaping', class: 'not-started', holders: [], plan: { ready: false, missing: ['a size'], to: 'ready' }, moving: { kind: 'queue', who: 'agents:u1', since: '2026-11-29T00:00:00.000Z' }, related: { ...NONE, links: [{ label: 'Waits on', targets: [{ text: 'SHOP-9', title: 'Build the home', state: { text: 'Declined', cls: 'parked', since: '2026-11-20' } }] }] } });
    const mine = shaping(idle.plan!, { card: idle, reader: 'u1' });
    expect(mine.state.yours).toBe(true);
    expect(mine.state.says).toEndWith('No agent is working on it, and none starts by itself.');
    expect(shaping(idle.plan!, { card: idle, reader: 'u2' }).state.yours).toBe(false);
    // Work it waits on that was declined is said, never passed over as a wait that ended.
    expect(mine.dropped).toMatchObject([{ key: 'SHOP-9', title: 'Build the home', state: 'declined' }]);
  });

  test('a ready plan says who wrote it, asks whether it is good enough to build, and offers Send back to its writer', () => {
    const m = shaping({ ready: true, missing: [], to: 'ready', by: 'runner on box-1 for writer@example.com', writer: 'writer@example.com' });
    expect(m.shape).toEqual({ ready: true, missing: '', by: 'runner on box-1 for writer@example.com', to: 'ready' });
    expect(m.state.moves.map((o) => o.to)).toEqual(['ready', 'declined']);
    expect(m.sprout).toEqual({ button: 'Shape it with Sprout', lead: false });
    expect(m.sendBack).toBe('writer@example.com');
    // A plan the reader wrote has nobody to send it back to.
    expect(shaping({ ready: true, missing: [], to: 'ready', by: 'user@example.com', writer: 'user@example.com' }).sendBack).toBeUndefined();
  });

  test('with no move on, or past planning, it asks nothing and the buttons speak', () => {
    expect(at('shaping', [move('declined', 'decline')]).state.ask).toBeUndefined();
    expect(at('building', [move('shaping', 'send back')]).state.ask).toBeUndefined();
  });
});
