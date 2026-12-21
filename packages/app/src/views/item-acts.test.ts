import { describe, expect, test } from 'bun:test';
import { cardActs, stuck, type ItemFacts } from '../../../hub/src/web/item-acts.ts';
import type { MoveModel } from '../../../hub/src/web/item-model.ts';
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
const sheet: NonNullable<ItemFacts['run']> = { word: 'Not started', tone: 'quiet', done: 0, total: 3, left: '2h', shipped: [], earlier: 0, next: [{ key: 'SW-5', title: 'Show the prices' }], more: 2, waits: [], waitedBy: [], order: { orders: 'shop/orders', title: 'Cache the price list', goals: ['SW-5'] } };
const proposal: NonNullable<ItemFacts['proposal']> = { view: { reason: 'Prices moved.', evidence: [], changes: [], cards: [], stale: [], lenses: [] }, open: true, ask: 'Where do these changes go?', cards: [] };

/** Every part that has a say in what the card offers, each with the ways it can stand. */
const PARTS: readonly (readonly Part[])[] = [
  [{ cls: 'not-started' }, { cls: 'in-progress' }],
  [{ builds: true }, none],
  [none, { start: { picks: [pick], default: pick } }, { start: { picks: [], says: 'This hub runs no shared host, and you named no machine of your own as a host.' } }],
  [none, blockers(), blockers({ head: 'Waits on 1 thing first', ready: false, steps: [{ id: 'd:x', html: 'SW-6 starts on Friday.', wait: true }] }), { ...blockers({ go: true }), run: sheet }],
  [none, runs({ question }), runs({ decides: ['reported'] }), runs({ live: { run: 'r1', runtime: 'claude', agent: 'vantage on laptop-1', stage: null, lane: null, round: 1, trigger: 'claim', startedAt: '2026-12-15T20:00:00Z', step: 'Reading the item', status: 'started', steps: 1, outcome: null, retry: null, endedAt: null, acted: null } })],
  [none, { proposal }],
  [none, { sprout: { button: 'Shape it with Sprout', lead: true } }],
  [none, { track: [{ text: 'Planned', at: 'now' }, { text: 'Building', at: 'next' }] }],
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
              const why = stuck(m, m.acts);
              if (why) found.push(`${why}: ${JSON.stringify({ moves: moves.map((o) => o.to), ask, yours, up, ...part, agents: part.agents ? Object.keys(part.agents.runs).join() : undefined, run: undefined })}`);
            }
    expect(found.slice(0, 5)).toEqual([]);
    expect(walked).toBeGreaterThan(5000);
  });

  test('new work whose card asks whether to do it leads with Start, beside the move that ends it and the one that drops it', () => {
    const a = cardActs(item({ cls: 'not-started', builds: true, track: [{ text: 'Planned', at: 'now' }, { text: 'Building', at: 'next' }], state: { text: 'Planned', yours: true, says: 'Filed by you today. Nobody has started it.', ask: 'Should we do this?', moves: MOVES[0]! } }));
    expect(a.ask).toBe('Should we do this?');
    expect(a.start).toEqual({ lead: true, waits: false });
    expect(a.bar).toEqual([{ to: 'reported', tone: 'plain' }, { to: 'dropped', tone: 'ghost' }]);
    expect(a.hand).toEqual(['building']);
  });

  test('a move that ends the work stays within reach while an answer is owed, and a run at work is the only thing that takes Start away', () => {
    const asked = cardActs(item({ cls: 'not-started', builds: true, ...runs({ question }), state: { text: 'Planned', yours: false, says: '', moves: MOVES[0]! } }));
    expect(asked.menu).toContain('reported');
    expect(asked.start).toEqual({ lead: false, waits: false });
    const live = PARTS[4]![3]!;
    expect(cardActs(item({ cls: 'not-started', builds: true, ...live, state: { text: 'Planned', yours: false, says: '', moves: MOVES[0]! } })).start).toBeUndefined();
  });
});
