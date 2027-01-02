import { describe, expect, test } from 'bun:test';
import { dayOf } from '../../../hub/src/day.ts';
import { stuck, type CardBtn, type ItemFacts } from '../../../hub/src/web/item-acts.ts';
import type { MoveModel } from '../../../hub/src/web/item-model.ts';
import type { Split, SplitAt } from '../../../hub/src/web/item-epic.ts';
import { api, item } from './item-fixture.ts';

type Part = Partial<ItemFacts>;
const none: Part = {};

/** The moves a kind's gate opens out of a state, as the page model words them; a move into work under way is by hand where agents can take it. */
const move = (to: string, button: string, way: MoveModel['way'], o: Partial<MoveModel> = {}): MoveModel => ({ to, label: `${button}, to ${to}`, button, note: 'none', way, ...o });
const MOVES: readonly (readonly MoveModel[])[] = [
  // Planned work on the agentic base: build it, say it is done, or drop it.
  [move('building', 'Start', 'on', { byHand: true }), move('reported', 'Report done', 'on', { done: true }), move('dropped', 'Drop', 'aside', { note: 'required' })],
  // A request at its front door: accept it or decline it.
  [move('accepted', 'Accept', 'on'), move('declined', 'Decline', 'aside', { note: 'required' })],
  // Work under way: hand it in, send it back, or set it aside.
  [move('review', 'Submit', 'on'), move('done', 'Finish', 'on', { done: true, note: 'required' }), move('shaping', 'Reshape', 'back'), move('parked', 'Set aside', 'aside')],
];

const question = { id: 'q1', header: 'Cache life', text: 'How long should a price stay in the cache?', choices: [], multi: false };
const runs = (o: Partial<NonNullable<ItemFacts['agents']>['runs']> = {}): Part => ({ agents: { runs: { api, rounds: [], total: 0, live: null, author: true, ...o } } });
const blockers = (o: Partial<NonNullable<ItemFacts['blockers']>> = {}): Part => ({ blockers: { head: 'Nothing stops it', ready: true, go: false, untouched: true, span: 'an hour', steps: [], ...o } });
const pick = { host: 'sandbox', template: 'builder', title: 'builder' };
const sheet: NonNullable<ItemFacts['run']> = { word: 'Not started', tone: 'quiet', done: 0, total: 3, left: '2h', shipped: [], earlier: 0, next: [{ key: 'SW-5', title: 'Show the prices' }], more: 2, free: 1, waits: [], waitedBy: [], whole: { title: 'Cache the price list', goals: ['SW-5'] } };
const planned: Part = { state: { text: 'Planned', yours: true, says: 'Filed by you today. Nobody has started it.', moves: MOVES[0]! }, track: [{ text: 'Planned', at: 'now' }, { text: 'Building', at: 'next' }] };
const tone = (t: string) => (b: CardBtn): boolean => 'tone' in b && b.tone === t;
/** The reader's own Start run of the item with Sprout, where its conversation stands. */
const started = (state: 'working' | 'waiting' | 'done'): Part => ({ sprout: { button: 'Continue in Sprout', lead: false, open: { id: 'cnv_1', state, works: 'start', ended: '2026-12-20T22:10:00Z' } } });
const proposal: NonNullable<ItemFacts['proposal']> = { view: { reason: 'Prices moved.', evidence: [], changes: [], cards: [], gone: [], stale: [], lenses: [] }, open: true, ask: 'Where do these changes go?', cards: [] };

/** An epic's parts, by how many stand in each group. */
const split = (n: Partial<Record<SplitAt, number>>, o: Partial<Split> = {}): Part => ({
  epic: true,
  split: { epic: true, total: 9, open: 5, shipped: 4, groups: Object.entries(n).map(([at, k]) => ({ at: at as SplitAt, title: at, n: k, rows: [] })), folds: [], follow: n.later ?? 0, unstarted: n.later ?? 0, agents: n.working ?? 0, people: false, last: [], ...o },
});

/** Every part that has a say in what the card offers, each with the ways it can stand. */
const PARTS: readonly (readonly Part[])[] = [
  [{ cls: 'not-started' }, { cls: 'in-progress' }],
  [{ builds: true }, none],
  [none, { start: { picks: [pick], default: pick } }, { start: { picks: [], says: 'This hub runs no shared host, and you named no machine of your own as a host.' } }],
  [none, blockers(), blockers({ head: 'Waits on 1 thing first', ready: false, steps: [{ id: 'd:x', html: 'SW-6 starts on Friday.', dot: 'wait', wait: true }] }), { ...blockers({ go: true }), run: sheet }],
  [none, runs({ question }), runs({ decides: ['reported'] }), runs({ live: { run: 'r1', runtime: 'claude', agent: 'vantage on laptop-1', stage: null, lane: null, round: 1, trigger: 'claim', startedAt: '2026-12-15T20:00:00Z', step: 'Reading the item', status: 'started', steps: 1, outcome: null, retry: null, endedAt: null, acted: null } })],
  [none, { proposal }],
  [none, { sprout: { button: 'Shape it with Sprout', lead: true } }, started('working'), started('waiting'), started('done'), { ...started('done'), waking: { mine: true, answer: true } }, { ...started('done'), back: { soon: true, on: 'job' } }, { ...started('done'), back: { soon: false, on: 'yes' } }],
  [none, { track: [{ text: 'Planned', at: 'now' }, { text: 'Building', at: 'next' }] }],
  [none, split({ ready: 2 }), split({ working: 1 }), split({ yours: 1 })],
];

function* walk(i = 0, acc: Part = {}): Generator<Part> {
  if (i === PARTS.length) return void (yield acc);
  for (const p of PARTS[i]!) yield* walk(i + 1, { ...acc, ...p });
}

describe('what a person can do with an item', () => {
  test('open work the reader may change is never left with no way forward, in any state its parts can stand in', () => {
    const found: string[] = [];
    let walked = 0;
    for (const moves of MOVES)
      for (const ask of [undefined, 'Should we do this?'])
        for (const yours of [true, false])
          for (const up of [false, true])
            for (const part of walk()) {
              const m = item({ ...part, state: { text: 'Planned', yours, says: 'Filed by you today.', moves, ...(ask ? { ask } : {}) }, ...(up ? { partOf: { above: [], parent: { key: 'SW-2', url: '/w/shop/work/SW-2', title: 'Prices', state: { text: 'Shaping', cls: 'not-started' }, asks: 'answer its question' } } } : {}) });
              walked++;
              const why = stuck(m, m.card);
              if (why) found.push(`${why}: ${JSON.stringify({ moves: moves.map((o) => o.to), ask, yours, up, ...part, agents: part.agents ? Object.keys(part.agents.runs).join() : undefined, run: undefined })}`);
            }
    expect(found.slice(0, 5)).toEqual([]);
    expect(walked).toBeGreaterThan(5000);
  });

  test('a request leads with what its desk does, never with a start, and a start stays in its menu', () => {
    const desk = { who: 'Bob', take: true } as const;
    const bar = (c: ReturnType<typeof item>['card']) => c.bar.map((b) => ('label' in b ? b.label : b.kind));
    const found: string[] = [];
    for (const moves of MOVES)
      for (const part of walk()) {
        const m = item({ ...part, owner: null, asker: 'bob@example.com', state: { text: 'Accepted', yours: true, says: 'Accepted today.', moves }, desk });
        const why = stuck(m, m.card) ?? (m.card.bar.some((b) => ['start', 'chain', 'later', 'first', 'resume'].includes(b.kind)) ? 'it leads with a start' : undefined);
        if (why) found.push(`${why}: ${JSON.stringify(part)}`);
      }
    expect(found.slice(0, 5)).toEqual([]);

    const open = { cls: 'not-started', builds: true, start: { picks: [pick], default: pick }, owner: null, asker: 'bob@example.com', state: { text: 'Accepted', yours: true, says: 'Accepted today.', moves: [move('resolved', 'Resolve', 'on', { done: true })] } } as const;
    const c = item({ ...open, desk }).card;
    expect([c.at, c.say, c.say2, bar(c), c.menuStart]).toEqual(['desk', 'Bob asked for this yesterday.', 'Nobody has it yet.', ['Reply or ask', 'Take it', 'Resolve'], true]);
    expect(c.bar.filter(tone('primary')).length).toBe(1);
    // A question waits on its asker: the team reads what was asked and since when, and only its writer takes it back.
    const asked = { id: 'q1', text: 'Which shelf?', by: 'You', at: '2026-12-31T09:00:00Z' } as const;
    const waits = item({ ...open, desk: { ...desk, asked: [{ ...asked, mine: true }], clock: true } }).card;
    expect([waits.at, waits.say, waits.rows[0]?.html, bar(waits)]).toEqual(['asker', 'It waits on Bob to answer.', 'Which shelf?', ['Take it', 'Reply or ask', 'Take the question back']]);
    expect(bar(item({ ...open, desk: { ...desk, asked: [asked] } }).card)).not.toContain('Take the question back');
  });

  test('blocked work says what blocks it on one line, and its main button starts all of it in order, with the item last (VAN-5084)', () => {
    const root = { id: 'w:SW-6', html: '<a href="/w/shop/work/SW-6">Read the price feed</a>', dot: 'go', key: 'SW-6', start: { key: 'SW-6', api: '/api/v1/items/SW-6' }, open: { href: '/w/shop/work/SW-6', label: 'Open SW-6' } } as const;
    const waits = { id: 'waits', why: 'It waits on SW-6.', head: 'Waits on', about: { key: 'SW-6', title: 'Read the price feed' }, fixes: [] } as const;
    const on = (steps: readonly unknown[], chain?: readonly string[], o: Part = {}) => item({ cls: 'not-started', builds: true, ...planned, ...blockers({ ready: false, steps: steps as typeof root[] }), ahead: { warnings: [waits], ...(chain ? { chain } : {}), go: { label: 'Start anyway' } }, ...o }).card;
    const anyway = { kind: 'start', label: 'Start this one anyway', tone: 'ghost', waits: true, bare: true };
    const c = on([root], ['SW-6', 'SW-4']);
    expect([c.at, c.pill.word, c.line?.html, c.line?.count]).toEqual(['blocked', 'Blocked', 'Waits on <a href="/w/shop/work/SW-6">Read the price feed</a>', undefined]);
    expect(c.bar).toEqual([{ kind: 'chain', goals: ['SW-6', 'SW-4'], label: 'Start both, in order', tone: 'primary' }, anyway] as typeof c.bar);
    expect(c.more).toEqual([{ kind: 'first', key: 'SW-6', api: '/api/v1/items/SW-6', label: 'Start only SW-6', tone: 'plain' }]);
    // Several: the first by name, and a count whose press lists every one.
    const three = on([root, { ...root, id: 'w:SW-7', key: 'SW-7' }, { ...root, id: 'w:SW-8', key: 'SW-8' }], ['SW-6', 'SW-7', 'SW-8', 'SW-4']);
    expect([three.line?.count, three.rows.map((r) => r.key), three.bar.map((b) => ('label' in b ? b.label : b.kind))]).toEqual([' and 2 more', ['SW-6', 'SW-7', 'SW-8'], ['Start all 4, in order', 'Start this one anyway']]);
    // A builder is on it already: the press starts this one after it.
    const { start: _start, ...built } = { ...root, dot: 'work' as const };
    const after = on([built]);
    expect([after.line?.dot, after.line?.html.endsWith(', being built now')]).toEqual(['work', true]);
    expect(after.bar).toEqual([{ kind: 'later', label: 'Start after it', tone: 'primary' }, anyway] as typeof after.bar);
  });

  test('what a start should know is on the card before the press, and no two buttons start it the same way (VAN-5084)', () => {
    const about = { key: 'SW-7', title: 'Read the price feed', href: '/w/shop/work/SW-7' };
    const parent = { id: 'parent', why: 'A builder is on SW-7 (Read the price feed), another part of SW-2 (Prices).', head: 'A builder is on another part of its epic', about, says: 'A builder is on it now.', fixes: [] } as const;
    const ready = { cls: 'not-started', builds: true, ...planned, ...blockers(), start: { picks: [pick, { ...pick, host: 'laptop-1' }], default: pick } } as const;
    const beside = item({ ...ready, ahead: { warnings: [parent], after: { label: 'Start after SW-7' }, go: { label: 'Start' } } }).card;
    expect([beside.line?.html, beside.line?.under]).toEqual(['Ready to start', ['A builder is on <a href="/w/shop/work/SW-7">Read the price feed</a>.']]);
    expect(beside.bar).toEqual([{ kind: 'start', label: 'Start', tone: 'primary', waits: true }, { kind: 'after', label: 'Start after SW-7' }]);
    expect(beside.menuPlaces).toBe(true);
    const full = item({ ...ready, ahead: { warnings: [], queue: { limit: 'builders', why: 'All 10 builders are busy. It goes first in line.' }, go: { label: 'Start when a builder is free' } } }).card;
    expect([full.line?.html, full.line?.under, full.bar.map((b) => ('label' in b ? b.label : b.kind))]).toEqual(['Ready to start', ['All 10 builders are busy. It goes first in line.'], ['Start when a builder is free']]);
    // Its work landed though nobody started it: the main press checks it, and building more is the other choice.
    const landed = item({ ...ready, ahead: { warnings: [], landed: '2 commits are released', go: { label: 'Start' } } }).card;
    expect([landed.line?.html, landed.line?.under[0]?.startsWith('2 commits are released.')]).toEqual(['Its work has landed. An agent can check if it is done.', true]);
    expect(landed.bar).toEqual([{ kind: 'start', label: 'Check it for me', tone: 'primary', waits: false }, { kind: 'start', label: 'Build more', tone: 'ghost', waits: false, more: true, bare: true }]);
    // Started already, and held only by a builder's work or a limit: it says so, and offers no second start.
    const go = { by: 'you', at: '2026-12-28T12:23:00Z', says: 'It runs on your machine.' };
    const line = item({ ...ready, go, ahead: { warnings: [], queue: { limit: 'builders', why: 'All 10 builders are busy. It goes first in line.' }, go: { label: 'Start when a builder is free' } } }).card;
    expect([line.line?.html, line.bar]).toEqual(['Starts by itself when a builder is free', []]);
    // Nothing holds it and its builder is on its way: it never reads as if the press did nothing, and one that could not open says why.
    const says = (starting: NonNullable<ItemFacts['starting']>) => {
      const c = item({ ...ready, go, starting, ahead: { warnings: [], go: { label: 'Start' } } }).card;
      return [c.at, c.line?.dot, c.line?.html, c.line?.under, c.bar.map((b) => ('label' in b ? b.label : b.kind)), c.menuStart];
    };
    expect(says({ step: 'opening', on: 'the shared host' })).toEqual(['starting', 'work', 'Starting', ['A builder is on its way. You can move on.'], [], false]);
    expect(says({ step: 'asleep', on: 'laptop-1' })).toEqual(['starting', 'work', 'Starts when laptop-1 is awake', [], [], false]);
    const { ahead: _, ...told } = ready;
    expect(item({ ...told, go: { ...go, move: 'run' } }).card.at).toBe('starting');
    expect(says({ step: 'failed', why: 'The laptop has no agent signed in' })).toEqual(['start-failed', 'stop', 'Could not start: The laptop has no agent signed in', [], ['Start again'], false]);
    const root = { id: 'w:SW-7', html: 'Read the price feed', dot: 'work', key: 'SW-7' } as const;
    const held = item({ cls: 'not-started', ...planned, ...blockers({ ready: false, steps: [root] }), builds: true, go, ahead: { warnings: [], go: { label: 'Start after SW-7' } } }).card;
    expect([held.at, held.line, held.bar, held.more.map((b) => ('label' in b ? b.label : b.kind))]).toEqual(['in-line', { dot: 'work', html: 'Starts by itself when Read the price feed is done', under: [] }, [], ['Start ahead of its turn']]);
    // Held by work nobody started, it never says there is nothing to do: that work's own Start leads.
    const idle = { ...root, dot: 'go', start: { key: 'SW-7', api: '/api/v1/items/SW-7' } } as const;
    const stuck = item({ cls: 'not-started', ...planned, ...blockers({ ready: false, steps: [idle] }), builds: true, go, ahead: { warnings: [], go: { label: 'Start after SW-7' } }, heldUp: { by: ['SW-7'] } }).card;
    expect([stuck.at, stuck.line?.dot, stuck.line?.under, stuck.bar.map((b) => ('label' in b ? [b.label, 'tone' in b ? b.tone : ''] : b.kind))]).toEqual(['blocked', 'blocked', ['Nobody started SW-7.', 'It is started, and goes on by itself when that is done.'], [['Start SW-7', 'primary']]]);
  });

  test('a card never says a part is in line when nobody started it, and never pushes a start past a line or a plan', () => {
    const ready = { cls: 'not-started', builds: true, ...planned, start: { picks: [pick], default: pick }, ahead: { warnings: [], go: { label: 'Start' } } } as const;
    const handout = { title: 'Prices', href: '/w/shop/work/SW-2' };
    const part = item({ ...ready, ...blockers({ handout }) }).card;
    expect([part.pill.word, part.line?.html, part.bar.filter(tone('primary')).map((b) => b.kind)]).toEqual(['Ready', 'Ready to start', ['start']]);
    // In a plan nobody has run: the plan leads, and only one button is the main one.
    const root = { id: 'w:SW-7', html: 'Read the price feed', dot: 'go', key: 'SW-7', yours: true, start: { key: 'SW-7', api: '/api/v1/items/SW-7' } } as const;
    const draftPlan = { key: 'SWP-1', title: 'Faster checkout', url: '/w/shop/work/SWP-1' };
    const drafted = item({ ...ready, ...blockers({ handout, steps: [root] }), draftPlan }).card;
    expect([drafted.pill.word, drafted.line?.html, drafted.bar]).toEqual(['In a plan', 'Its plan has not started', [{ kind: 'link', href: draftPlan.url, label: 'Open the plan', tone: 'primary' }, { kind: 'start', label: 'Start only this one', tone: 'ghost', waits: true, bare: true }]]);
    // The plan runs: it is in line behind that work, and nothing asks the reader to start either.
    const go = { by: 'you', at: '2026-12-28T12:23:00Z', says: 'It is about to start.', plan: draftPlan };
    const line = item({ ...ready, ...blockers({ handout, steps: [root] }), go, ahead: { warnings: [], go: { label: 'Start after SW-7' } } }).card;
    expect([line.line?.html, line.todo, line.bar]).toEqual(['Starts by itself when Read the price feed is done', 'Nothing right now.', []]);
    // Started past that work already: there is nothing left to go past.
    const past = item({ ...ready, ...blockers({ steps: [root] }), go: { ...go, past: true }, ahead: { warnings: [], go: { label: 'Start after SW-7' } } }).card;
    expect([past.line?.html, past.more]).toEqual(['Starts by itself when its turn comes', []]);
    // An answer in the way is still the reader's move, in line or not.
    const answer = { ...root, id: 'q:SW-7', dot: 'ask' } as const;
    expect(item({ ...ready, ...blockers({ steps: [answer] }), go, ahead: { warnings: [], go: { label: 'Start after SW-7' } } }).card.at).toBe('blocked');
  });

  test('an agent that stopped to wait on a person is never said to be working, and the way to its conversation is on the card, beside an approval too (VAN-5085)', () => {
    const run = { id: 'run-1', agent: { name: 'shop', host: 'laptop-1', shown: { label: 'shop on laptop-1', ai: 'claude' } }, person: { id: 'u1', name: 'Ada' }, state: 'working', claimed: true, asks: null, waits: '2026-12-15T20:32:00Z', started: '2026-12-15T18:00:00Z' } as unknown as NonNullable<NonNullable<ItemFacts['agents']>['floor']>;
    const on = (floor: typeof run, o: Partial<NonNullable<ItemFacts['agents']>['runs']> = {}): Part => ({ agents: { runs: runs(o).agents!.runs, floor } });
    const talk = { kind: 'link', href: '/runs/run-1', label: 'Open the conversation' } as const;
    const mine = item(on(run)).card;
    expect([mine.at, mine.pill.word, mine.say, mine.bar[0]]).toEqual(['agent-waits', 'Needs you', 'Its agent has stopped, and waits for you.', { ...talk, tone: 'primary' }]);
    const theirs = item(on({ ...run, person: { ...run.person, id: 'u2' } })).card;
    expect([theirs.pill.word, theirs.say]).toEqual(['Waiting', 'Its agent has stopped, and waits for Ada.']);
    expect(item(on({ ...run, waits: null })).card.at).toBe('building');
    // While its run holds it no move is the reader's (VAN-3064), so the card says when the design's approval is.
    const held = { cls: 'not-started', fenced: { approves: true }, shape: { ready: true, missing: '', to: 'ready' } } as const;
    expect(item({ ...held, ...on({ ...run, waits: null }) }).card.say2).toEndWith(' You can approve the design when it stops.');
    expect(item({ ...held, ...on(run) }).card.say2).toEndWith(' To approve the design first, stop the agent.');
    expect(item(held).card.at).toBe('building');
    const approval = { ...question, kind: 'approval', id: 'move:shaping', api, header: 'Approve the design?', text: '**Is the design good enough to build?**', why: 'Nobody builds it until its design has a yes.' } as unknown as NonNullable<NonNullable<ItemFacts['agents']>['runs']['approvals']>[number];
    const both = item(on(run, { approvals: [approval] })).card;
    expect([both.at, both.say2?.includes('Its agent has stopped, and waits for you'), both.bar]).toEqual(['approval', true, [{ ...talk, tone: 'plain' }]]);
  });

  test('a Start run that rests between turns is never said to be building: the card says Paused, and Resume is its one main button (VAN-5085)', () => {
    const ours = { cls: 'not-started', builds: true, ...planned, ...blockers() } as const;
    // With open parts a builder takes, Resume is the Start that orders them; with none, it wakes the run where it rests.
    const parts = item({ ...ours, run: { ...sheet, done: 1 }, ...started('done') }).card;
    expect([parts.at, parts.pill.word, parts.say]).toEqual(['rests', 'Paused', 'Paused. 1 of its 3 parts is done, and nobody is on it now.']);
    expect(parts.bar).toEqual([{ kind: 'start', label: 'Resume', tone: 'primary', waits: false }, { kind: 'talk', id: 'cnv_1', label: 'Open the conversation', tone: 'plain' }]);
    const alone = item({ ...ours, ...started('done') }).card;
    expect([alone.at, alone.say, alone.bar[0]]).toEqual(['rests', 'Paused. It will not start again until you press Resume.', { kind: 'start', label: 'Resume', tone: 'primary', waits: false, own: true }]);
    // An agent already on its way back to it: no start stands beside the one that is coming, on the card or in the menu.
    const waking = item({ ...ours, ...started('done'), waking: { mine: true, answer: true } }).card;
    expect([waking.at, waking.pill.word, waking.say, waking.bar, waking.menuStart]).toEqual(['waking', 'Building', 'Your answer is in. The agent is picking it up.', [{ kind: 'talk', id: 'cnv_1', label: 'Open the conversation', tone: 'primary' }], false]);
    // Its message taken, it is building; one that waits for a machine to be back is not.
    const taken = (away?: true) => item({ ...ours, ...started('working'), waking: { mine: true, answer: true, ...(away ? { away } : {}) } }).card.at;
    expect([taken(), taken(true)]).toEqual(['building', 'waking']);
    // Its run waits on a job the reader said yes to: the hub brings the agent back, so nothing asks them to resume it, in the menu either.
    const back = (b: NonNullable<ItemFacts['back']>) => item({ ...ours, cls: 'in-progress', ...started('done'), back: b }).card;
    const soon = back({ soon: true, on: 'job', what: 'Apply on shop network' });
    expect([soon.at, soon.pill.word, soon.say, soon.say2, soon.bar, soon.menuStart]).toEqual(['back', 'Building', 'The agent is starting back up.', 'It goes on when Apply on shop network finishes. Nothing for you to do.', [{ kind: 'talk', id: 'cnv_1', label: 'Open the conversation', tone: 'plain' }], false]);
    const later = back({ soon: false, on: 'yes', what: 'Apply on shop network' });
    expect([later.pill.word, later.say, later.say2, later.bar.some((b) => b.kind === 'start'), later.menuStart]).toEqual(['Waits on an approval', 'Waits on an approval.', "Apply on shop network needs someone else's yes. It starts again by itself.", false, true]);
    // It waits on other work and comes back by itself: no Resume, a start past the wait is in the menu alone, and it says when.
    const w = (x: object) => ({ id: 'w:1', key: 'SW-6', html: '<a href="/w/shop/work/SW-6">Cache the prices</a>', dot: 'work', open: { href: '/w/shop/work/SW-6', label: 'Open SW-6' }, ...x }) as NonNullable<ItemFacts['blockers']>['steps'][number];
    const waits = (b: Partial<NonNullable<ItemFacts['back']>>, ...steps: ReturnType<typeof w>[]) => item({ ...ours, cls: 'in-progress', ...blockers({ ready: false, steps }), ...started('done'), back: { soon: false, on: 'work', ...b } }).card;
    const other = waits({ by: dayOf(), now: ['SW-6'] }, w({}));
    expect([other.pill, other.say, other.say2, other.bar.map((b) => b.kind), other.more.map((b) => 'label' in b && b.label), other.menuStart]).toEqual([{ word: 'Waiting on other work', look: 'blocked' }, 'Waiting on other work. It starts again by itself.', 'Likely to start again today.', [], ['Open the conversation', 'Start it anyway'], false]);
    // What it waits on is stuck: the one main button opens that, whether its agent is gone or it waits on the reader.
    for (const c of [waits({ stopped: ['SW-6'] }, w({})), waits({}, { id: 'q:1', about: 'SW-6', html: 'Answer the question on SW-6', dot: 'ask', yours: true, open: { href: '/w/shop/work/SW-6', label: 'Answer on SW-6' } })]) expect([c.at, c.pill.word, c.bar.filter(tone('primary')).map((b) => b.kind === 'link' && b.href)]).toEqual(['back-stuck', 'Stuck behind other work', ['/w/shop/work/SW-6']]);
    // While its turn runs it is building, in its word too, whatever step the item stands in; while it waits on a reply, the reply is the one main button, and no Start is offered beside either.
    const [works, asks] = [item({ ...ours, ...started('working') }).card, item({ ...ours, ...started('waiting') }).card];
    expect([works.at, works.pill.word, works.say, asks.at, asks.pill.word]).toEqual(['building', 'Building', 'A builder is on it. You can move on.', 'sprout-asks', 'Needs your answer']);
    expect([works, asks].map((c) => [c.bar.filter(tone('primary')).map((b) => b.kind), c.bar.some((b) => b.kind === 'start'), c.menuStart])).toEqual([[[], false, false], [['talk'], false, false]]);
    // Its steps show live only while it works, and a look at it is offered, never asked for.
    expect([works.live?.chat, works.bar[0], asks.live]).toEqual(['cnv_1', { kind: 'talk', id: 'cnv_1', label: 'Watch it work', tone: 'plain' }, undefined]);
  });

  test('several open asks are each on the card, and its sentence counts them, never one as if it were all', () => {
    const step = { ...question, id: 's1', header: 'Step', text: '**Shut the rack door**', step: true as const, steps: [{ id: 's1', text: '**Shut the rack door**' }, { id: 's2', text: '**Plug it in**' }] };
    const m = item({ ...planned, ...runs({ question: step, more: [question] }) });
    expect([m.card.pill.word, m.card.say, m.card.embed]).toEqual(['Needs you', 'It waits on an answer and two steps.', 'question']);
    expect(m.card.todo).toContain('Cache life');
    expect(m.card.todo).toContain('plug it in');
  });

  test("an epic's card offers a start only while a part can start, and a part's question never hides that agents are at work (VAN-3181)", () => {
    const theirs = blockers({ ready: false, steps: [{ id: 'q:SW-9', html: 'Answer the question on SW-9.', dot: 'ask', key: 'SW-9', yours: true, open: { href: '/w/shop/work/SW-9', label: 'Answer' }, card: { ...question, api } }] });
    const paused = item({ builds: true, ...planned, ...theirs, ...split({ ready: 2, later: 1, yours: 1 }) }).card;
    expect([paused.at, paused.pill.word, paused.bar.filter(tone('primary'))]).toEqual(['epic', 'Epic paused', [{ kind: 'start', label: 'Start 2 parts', tone: 'primary', waits: false }]]);
    const moving = item({ builds: true, ...planned, ...theirs, ...split({ working: 3, next: 5, yours: 1 }) }).card;
    expect([moving.at, moving.pill.word, moving.say, moving.bar.some((b) => b.kind === 'start')]).toEqual(['epic', 'Epic moving', 'Agents are on 3 parts. 5 more are next.', false]);
    // Held by the spend limit, it never says a free builder would start it.
    expect(item({ builds: true, ...planned, ...split({ next: 5 }, { spend: true }) }).card.note).toBe('Nothing to press. The next part starts when spend allows.');
  });

  test('only a request from outside the team is asked whether to do it; work the team filed is offered its Start (VAN-3214)', () => {
    const door = { text: 'Triage', yours: true, says: 'Filed today.', moves: MOVES[1]! };
    const asked = item({ cls: 'not-started', incoming: true, state: door }).card;
    expect([asked.at, asked.say]).toEqual(['request', 'Should we do this?']);
    // Its Accept waits on a check against the program, so the card offers the check, until it stands.
    const align = { button: 'Align it with Sprout', lead: false };
    const checks = (o: Part): boolean => item({ cls: 'not-started', incoming: true, state: door, sprout: align, ...o }).card.more.some((b) => b.kind === 'sprout');
    expect([checks({ weighs: true }), checks({})]).toEqual([true, false]);
    expect(asked.bar.map((b) => (b.kind === 'move' ? [b.to, b.tone] : b.kind))).toEqual([['accepted', 'primary'], ['declined', 'plain']]);
    const ours = item({ cls: 'not-started', builds: true, ...planned, ...blockers() }).card;
    expect([ours.at, ours.line?.html]).toEqual(['ready', 'Ready to start']);
    expect(ours.bar.filter(tone('primary'))).toEqual([{ kind: 'start', label: 'Start', tone: 'primary', waits: false }]);
  });
});
