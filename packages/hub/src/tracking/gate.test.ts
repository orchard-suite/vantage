/** The gate's rules about who makes a move: an approval never by whoever submitted it (VAN-2013), a move for people never by an agent (VAN-2009). */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { kindOf } from './kinds.ts';
import { checkMove, openMoves, type Caller } from './gate.ts';
import type { ItemState } from './state.ts';
import type { Ground } from './ground.ts';

/** Ground that asks nothing: no criteria, no unknowns, not stale. */
const ground: Ground = { criteria: 0, open: [], unknowns: [], stale: false };

const def = kindOf(parseDocumentText(`title: Payouts
kind: { prefix: PAY, name: Payouts, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a payout moves
    states:
      - { id: asked, text: Asked, class: not-started }
      - { id: paid, text: Paid, class: done }
      - { id: held, text: Held, class: parked }
    moves:
      - { from: asked, to: paid, label: pay, who: [author], people: true }
      - { from: asked, to: held, label: hold, who: [author] }
`).document!)!;

const item = (over: Partial<ItemState> = {}): ItemState => ({
  id: 'i1', orgId: 'o', kindId: 'k', workspaceId: 'w', number: 1, key: 'PAY-1', ref: null, title: 'Pay the vendor', state: 'asked', class: 'not-started',
  askerId: 'someone', askerAgent: null, submitted: null, enteredFrom: null, holders: [], labels: {}, revision: null, bodyId: null, links: [], claim: null, resume: null, owner: null, delegate: null, heldBack: false, live: null, scope: null, workedBy: [], workedIn: {}, watchers: [], rank: null, position: 1, events: 1, notes: 0, files: 0, runs: 0,
  stateSince: '2026-01-01T00:00:00.000Z', began: null, attested: null, grade: null, discarded: null, footing: null, ticks: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...over,
});

const person: Caller = { userId: 'ada', teamIds: [], role: 'author', agent: false };
const agentForAda: Caller = { ...person, agent: true };

describe('the gate judges the person, and a move for people refuses the agent', () => {
  test('people: true lets the person make the move and refuses an agent acting for them, naming the moves it may make', () => {
    expect(checkMove(def, item(), 'paid', person, new Map(), { ground }).ok).toBe(true);
    const refused = checkMove(def, item(), 'paid', agentForAda, new Map(), { ground });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.why).toContain('pay is for people only');
    expect(refused.say).toBe('Only a person can do this.');
    expect(refused.open.map((o) => o.to)).toEqual(['held']);
    expect(openMoves(def, item(), agentForAda, new Map()).map((o) => o.to)).toEqual(['held']);
    expect(openMoves(def, item(), person, new Map()).find((o) => o.to === 'paid')?.people).toBe(true);
  });
});

/** Who may approve (VAN-2013): never the agent that asked, never a person on their own submission unless it is allowed, and the person who asked on an agent's. */
const review = (selfApprove: boolean): ReturnType<typeof kindOf> =>
  kindOf(parseDocumentText(`title: Reviews
kind: { prefix: REV, name: Reviews, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a review moves
    states:
      - { id: doing, text: Doing, class: in-progress }
      - { id: review, text: In review, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: doing, to: review, label: submit, who: [author] }
      - { from: review, to: done, label: approve, who: [author], approval: true${selfApprove ? ', self_approve: true' : ''} }
      - { from: review, to: doing, label: send back, who: [author], approval: true, needs: [note] }
`).document!)!;

describe('who may approve (VAN-2013)', () => {
  const ada: Caller = { userId: 'ada', teamIds: [], role: 'author', agent: false };
  const adasAgent: Caller = { ...ada, agent: true, agentId: 'agent-1' };
  const bea: Caller = { userId: 'bea', teamIds: [], role: 'author', agent: false };
  const waiting = (submitted: ItemState['submitted'], over: Partial<ItemState> = {}): ItemState => item({ key: 'REV-1', state: 'review', class: 'in-progress', askerId: 'ada', submitted, ...over });

  test('the person who asked approves the work an agent submitted for them', () => {
    expect(checkMove(review(false)!, waiting({ userId: 'ada', agentId: 'agent-1', at: '2026-01-02T00:00:00.000Z' }), 'done', ada, new Map(), { ground }).ok).toBe(true);
  });

  test('the agent that asked never approves, even work another agent submitted', () => {
    const answer = checkMove(review(true)!, waiting({ userId: 'ada', agentId: 'agent-2', at: '2026-01-02T00:00:00.000Z' }, { askerAgent: 'agent-1' }), 'done', adasAgent, new Map(), { ground });
    expect(answer.ok).toBe(false);
    if (!answer.ok) expect(answer.why).toContain('the agent that asked for REV-1 never approves it');
  });

  test('a person never approves their own submission, unless the lane allows it; someone else always may', () => {
    const own = waiting({ userId: 'ada', agentId: null, at: '2026-01-02T00:00:00.000Z' });
    const refused = checkMove(review(false)!, own, 'done', ada, new Map(), { ground });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.why).toContain('nobody approves their own submission here');
      expect(refused.open.map((o) => o.to)).toEqual([]);
    }
    expect(checkMove(review(false)!, own, 'done', bea, new Map(), { ground }).ok).toBe(true);
    expect(checkMove(review(true)!, own, 'done', ada, new Map(), { ground }).ok).toBe(true);
  });

  test('a workspace that allows self approval lets a person approve their own submission on any lane', () => {
    const own = waiting({ userId: 'ada', agentId: null, at: '2026-01-02T00:00:00.000Z' });
    expect(checkMove(review(false)!, own, 'done', { ...ada, selfApprove: true }, new Map(), { ground }).ok).toBe(true);
  });

  test('an agent never approves what it submitted, and a send back is an approval too', () => {
    const byAgent = waiting({ userId: 'ada', agentId: 'agent-1', at: '2026-01-02T00:00:00.000Z' });
    expect(checkMove(review(false)!, byAgent, 'done', adasAgent, new Map(), { ground }).ok).toBe(false);
    expect(checkMove(review(false)!, byAgent, 'doing', adasAgent, new Map(), { note: 'redo it', ground }).ok).toBe(false);
    expect(checkMove(review(false)!, byAgent, 'doing', ada, new Map(), { note: 'redo it', ground }).ok).toBe(true);
  });

  test('work the hub submitted from a closing commit is no one person\'s own', () => {
    expect(checkMove(review(false)!, waiting({ userId: null, agentId: null, at: '2026-01-02T00:00:00.000Z' }), 'done', ada, new Map(), { ground }).ok).toBe(true);
  });
});

/** The owner stands in for a holder nobody is (VAN-3117), and a close made that way says why. */
describe('the owner closes work nobody holds', () => {
  const work = kindOf(parseDocumentText(`title: Work
kind: { prefix: WK, name: Work, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How work moves
    states:
      - { id: doing, text: Doing, class: in-progress }
      - { id: review, text: In review, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: doing, to: review, label: ask for review, who: [holder], needs: [note] }
      - { from: doing, to: done, label: finish, who: [holder] }
      - { from: review, to: done, label: approve, who: [owner], approval: true, independent: true }
`).document!)!;
  const owned = (over: Partial<ItemState> = {}): ItemState => item({ key: 'WK-1', state: 'doing', class: 'in-progress', owner: { kind: 'user', id: 'ada' }, ...over });

  test('the owner finishes an item nobody holds with a note, and is refused without one', () => {
    expect(openMoves(work, owned(), person, new Map()).find((o) => o.to === 'done')?.needs).toEqual(['note']);
    const bare = checkMove(work, owned(), 'done', person, new Map(), { ground });
    expect(bare.ok).toBe(false);
    if (!bare.ok) expect(bare.say).toBe('Say why it is done.');
    expect(checkMove(work, owned(), 'done', person, new Map(), { note: 'The check is green and the alert is live.', ground }).ok).toBe(true);
  });

  test('a move short of done needs only what it always needs', () => {
    expect(openMoves(work, owned(), person, new Map()).find((o) => o.to === 'review')?.needs).toEqual(['note']);
  });

  test('a holder finishes with no note, and a held item is never the owner\'s to finish', () => {
    expect(checkMove(work, owned({ holders: ['ada'] }), 'done', person, new Map(), { ground }).ok).toBe(true);
    expect(checkMove(work, owned({ holders: ['grace'] }), 'done', person, new Map(), { note: 'done', ground }).ok).toBe(false);
  });

  test('someone who is not the owner never stands in', () => {
    expect(checkMove(work, owned({ owner: { kind: 'user', id: 'grace' } }), 'done', person, new Map(), { note: 'done', ground }).ok).toBe(false);
  });

  test('standing in opens no approval the owner may not make', () => {
    const reviewed = owned({ state: 'review', workedBy: ['ada'], workedIn: { ada: 'doing' } });
    expect(checkMove(work, reviewed, 'done', person, new Map(), { note: 'looks right', ground }).ok).toBe(false);
  });
});

describe('ready has a contract the gate holds (VAN-0007)', () => {
  const ready = kindOf(parseDocumentText(`title: Shop work
kind: { prefix: SW, name: Shop work, lifecycle: flow, labels: [{ name: size, type: choice, choices: [S, M, L] }] }
views:
  - id: flow
    kind: lifecycle
    title: How shop work moves
    states:
      - { id: shaping, text: Shaping, class: not-started }
      - { id: ready, text: Ready, class: not-started }
      - { id: building, text: Building, class: in-progress }
    moves:
      - { from: shaping, to: ready, label: approve, needs: [criteria, 'label:size', answered] }
      - { from: ready, to: building, label: start }
`).document!)!;
  const shaped = (over: Partial<ItemState> = {}): ItemState => item({ key: 'SW-1', state: 'shaping', labels: { size: 'M' }, ...over });
  const with2 = { ...ground, criteria: 2, open: ['1. The cache warms on deploy.', '2. Pages load in under a second.'] };

  test('approval needs a Done when, a size, and every unknown it waits on answered, and says which is missing', () => {
    const none = checkMove(ready, shaped(), 'ready', person, new Map(), { ground });
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.why).toContain('approve needs a Done when list first');
    const unsized = checkMove(ready, shaped({ labels: {} }), 'ready', person, new Map(), { ground: with2 });
    if (!unsized.ok) expect(unsized.why).toContain('approve needs label size set first');
    const waiting = checkMove(ready, shaped(), 'ready', person, new Map(), { ground: { ...with2, unknowns: ['SWU-3', 'SWU-4'] } });
    expect(waiting.ok).toBe(false);
    if (!waiting.ok) expect(waiting.why).toContain('every unknown it waits on answered or dropped first (SWU-3, SWU-4)');
    expect(checkMove(ready, shaped(), 'ready', person, new Map(), { ground: with2 }).ok).toBe(true);
  });

  test('a stale item cannot start, and says how to clear it', () => {
    const stale = checkMove(ready, shaped({ state: 'ready' }), 'building', person, new Map(), { ground: { ...with2, stale: true } });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.why).toContain('SW-1 is stale: what its approval rests on moved since (read SW-1#footing)');
    expect(checkMove(ready, shaped({ state: 'ready' }), 'building', person, new Map(), { ground: with2 }).ok).toBe(true);
  });
});
