/** The gate's rules about who makes a move: who approves and reviews (VAN-2031), and a move for people never by an agent (VAN-2009). */
import { describe, expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { builtinDef, kindOf } from './kinds.ts';
import { actsOf, checkMove, openMoves, type Caller } from './gate.ts';
import type { ItemState } from './state.ts';
import type { Ground } from './ground.ts';
import { isProofClose } from './proof-close.ts';

/** Ground that asks nothing: no criteria, no unknowns, not stale. */
const ground: Ground = { criteria: 0, open: [], unknowns: [], stale: false, held: [], outside: false, became: 0 };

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
  id: 'i1', orgId: 'o', kindId: 'k', workspaceId: 'w', series: 's', number: 1, key: 'PAY-1', ref: null, title: 'Pay the vendor', state: 'asked', class: 'not-started',
  askerId: 'someone', askers: [], next: null, play: null, auto: null, askerAgent: null, submitted: null, enteredFrom: null, failed: null, reached: null, holders: [], labels: {}, revision: null, bodyId: null, links: [], claim: null, resume: null, waiter: null, answer: null, showcase: null, owner: null, delegate: null, heldBack: false, live: null, scope: null, workedBy: [], workedIn: {}, watchers: [], rank: null, plan: null, go: null, tags: [], open: false, shares: {}, position: 1, events: 1, notes: 0, files: 0, runs: 0,
  stateSince: '2026-01-01T00:00:00.000Z', began: null, attested: null, grade: null, review: null, discarded: null, footing: null, ticks: [], questions: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', trackedAt: null, activeAt: '2026-01-01T00:00:00.000Z', ...over,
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

/** A move names who makes it (VAN-3063): people, agents, proof, or a mix, with roles narrowing who among them. */
const mixed = kindOf(parseDocumentText(`title: Mixed
kind: { prefix: MIX, name: Mixed, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: Who makes each move
    states:
      - { id: open, text: Open, class: not-started }
      - { id: doing, text: Doing, class: in-progress }
      - { id: tested, text: Tested, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: doing, label: start, who: [agents] }
      - { from: open, to: done, label: close, who: [owner, people], needs: [note] }
      - { from: doing, to: tested, label: pass, who: [people, agents] }
      - { from: tested, to: done, label: ship, who: [proof, people], needs: [note] }
`).document!)!;

describe('a move names people, agents, proof, or a mix (VAN-3063)', () => {
  test('a move for agents only refuses the person and says why, and lets their agent through', () => {
    const refused = checkMove(mixed, item({ key: 'MIX-1', state: 'open' }), 'doing', person, new Map(), { ground });
    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.why).toContain('start is for agents only; a person never makes it');
    expect(refused.say).toBe('Only an agent can do this.');
    expect(checkMove(mixed, item({ key: 'MIX-1', state: 'open' }), 'doing', agentForAda, new Map(), { ground }).ok).toBe(true);
    expect(openMoves(mixed, item({ state: 'open' }), agentForAda, new Map()).find((o) => o.to === 'doing')?.agents).toBe(true);
  });

  test('a role with people narrows the move to that person, never their agent', () => {
    const owned = item({ key: 'MIX-2', state: 'open', owner: { kind: 'user', id: 'ada' } });
    expect(checkMove(mixed, owned, 'done', person, new Map(), { ground, note: 'not needed' }).ok).toBe(true);
    expect(checkMove(mixed, owned, 'done', agentForAda, new Map(), { ground, note: 'not needed' }).ok).toBe(false);
    const other: Caller = { ...person, userId: 'bo' };
    const refused = checkMove(mixed, owned, 'done', other, new Map(), { ground, note: 'not needed' });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.why).toContain('close is for owner');
  });

  test('people and agents together is open to both', () => {
    expect(checkMove(mixed, item({ state: 'doing', class: 'in-progress' }), 'tested', person, new Map(), { ground }).ok).toBe(true);
    expect(checkMove(mixed, item({ state: 'doing', class: 'in-progress' }), 'tested', agentForAda, new Map(), { ground }).ok).toBe(true);
  });

  test('proof with people lets proof move it and a person attest it, never an agent', () => {
    const ship = mixed.moves.find((m) => m.to === 'done' && m.from === 'tested')!;
    expect(ship.who).toEqual(['proof', 'author']);
    expect(ship.people).toBe(true);
    const at = item({ state: 'tested', class: 'in-progress' });
    expect(checkMove(mixed, at, 'done', person, new Map(), { ground, note: 'tested by hand' }).ok).toBe(true);
    expect(checkMove(mixed, at, 'done', agentForAda, new Map(), { ground, note: 'tested by hand' }).ok).toBe(false);
  });

  test('a move for people only and agents only at once is refused when the kind is read', () => {
    expect(() =>
      kindOf(parseDocumentText(`title: Both
kind: { prefix: BTH, name: Both, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: Both
    states:
      - { id: open, text: Open, class: not-started }
      - { id: done, text: Done, class: done }
    moves:
      - { from: open, to: done, who: [agents], people: true }
`).document!),
    ).toThrow('for people only and for agents only');
  });
});

/** Who may approve (VAN-2031): a person on their own work and their agents' unless self approval is off, a session agent for its person, never a job or a background run. */
const review = (selfApprove: boolean | undefined): ReturnType<typeof kindOf> =>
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
      - { from: review, to: done, label: approve, who: [author], approval: true${selfApprove === undefined ? '' : `, self_approve: ${selfApprove}`} }
      - { from: review, to: doing, label: send back, who: [author], approval: true${selfApprove === undefined ? '' : `, self_approve: ${selfApprove}`}, needs: [note] }
`).document!)!;

describe('who may approve (VAN-2031)', () => {
  const ada: Caller = { userId: 'ada', teamIds: [], role: 'author', agent: false };
  const adasAgent: Caller = { ...ada, agent: true, agentId: 'agent-1' };
  const bea: Caller = { userId: 'bea', teamIds: [], role: 'author', agent: false };
  const waiting = (submitted: ItemState['submitted'], over: Partial<ItemState> = {}): ItemState => item({ key: 'REV-1', state: 'review', class: 'in-progress', askerId: 'ada', submitted, ...over });
  const own = waiting({ userId: 'ada', agentId: null, at: '2026-01-02T00:00:00.000Z' });
  const byAgent = waiting({ userId: 'ada', agentId: 'agent-1', at: '2026-01-02T00:00:00.000Z' });

  test('with no setting, a person approves their own submission and their agent\'s', () => {
    expect(checkMove(review(undefined)!, own, 'done', ada, new Map(), { ground }).ok).toBe(true);
    expect(checkMove(review(undefined)!, byAgent, 'done', ada, new Map(), { ground }).ok).toBe(true);
  });

  test('an agent in a session its person started approves for them, even what it asked for and submitted', () => {
    expect(checkMove(review(undefined)!, waiting(null, { askerAgent: 'agent-1' }), 'done', adasAgent, new Map(), { ground }).ok).toBe(true);
    expect(checkMove(review(undefined)!, byAgent, 'doing', adasAgent, new Map(), { note: 'redo it', ground }).ok).toBe(true);
  });

  test('a job and a background run never approve', () => {
    const job = checkMove(review(undefined)!, byAgent, 'done', { ...adasAgent, job: true }, new Map(), { ground });
    expect(job.ok).toBe(false);
    if (!job.ok) expect(job.why).toContain('a job never approves REV-1');
    const background = checkMove(review(undefined)!, byAgent, 'done', { ...adasAgent, background: true }, new Map(), { ground });
    expect(background.ok).toBe(false);
    if (!background.ok) expect(background.why).toContain('a background run never approves REV-1');
  });

  test('a lane that turns self approval off: nobody approves their own submission, someone else may, and the asker approves their agent\'s', () => {
    const refused = checkMove(review(false)!, own, 'done', ada, new Map(), { ground });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.why).toContain('the lane turns self approval off');
      expect(refused.open.map((o) => o.to)).toEqual([]);
    }
    expect(checkMove(review(false)!, own, 'done', bea, new Map(), { ground }).ok).toBe(true);
    expect(checkMove(review(false)!, byAgent, 'done', ada, new Map(), { ground }).ok).toBe(true);
  });

  test('where self approval is off, an agent never approves what it submitted or asked for, and a send back is an approval too', () => {
    expect(checkMove(review(false)!, byAgent, 'done', adasAgent, new Map(), { ground }).ok).toBe(false);
    expect(checkMove(review(false)!, byAgent, 'doing', adasAgent, new Map(), { note: 'redo it', ground }).ok).toBe(false);
    const asked = checkMove(review(false)!, waiting({ userId: 'ada', agentId: 'agent-2', at: '2026-01-02T00:00:00.000Z' }, { askerAgent: 'agent-1' }), 'done', adasAgent, new Map(), { ground });
    expect(asked.ok).toBe(false);
    if (!asked.ok) expect(asked.why).toContain('the agent that asked for REV-1 never approves it');
  });

  test('a space that turns self approval off holds on every lane, even one that says true', () => {
    const off: Caller = { ...ada, selfApproveOff: true };
    const refused = checkMove(review(true)!, own, 'done', off, new Map(), { ground });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.why).toContain('the space turns self approval off');
    expect(checkMove(review(undefined)!, own, 'done', off, new Map(), { ground }).ok).toBe(false);
  });

  test('work the hub submitted from a closing commit is no one person\'s own', () => {
    expect(checkMove(review(false)!, waiting({ userId: null, agentId: null, at: '2026-01-02T00:00:00.000Z' }), 'done', ada, new Map(), { ground }).ok).toBe(true);
  });
});

/** A review by someone other than the worker (VAN-3024, VAN-2031): the person passes their agents' work, no agent does. */
describe('who may review work', () => {
  const checked = (selfApprove: boolean | undefined): ReturnType<typeof kindOf> =>
    kindOf(parseDocumentText(`title: Checks
kind: { prefix: CHK, name: Checks, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How a check moves
    states:
      - { id: building, text: Building, class: in-progress }
      - { id: verifying, text: Verifying, class: in-progress }
      - { id: done, text: Done, class: done }
    moves:
      - { from: building, to: verifying, label: ask for a check, who: [author] }
      - { from: verifying, to: done, label: pass, who: [author], independent: true${selfApprove === undefined ? '' : `, self_approve: ${selfApprove}`} }
`).document!)!;
  const built = item({ key: 'CHK-1', state: 'verifying', class: 'in-progress', workedBy: ['ada'], workedIn: { ada: 'building' } });
  const ada: Caller = { userId: 'ada', teamIds: [], role: 'author', agent: false };

  test('the person passes work their agents built', () => {
    expect(checkMove(checked(undefined)!, built, 'done', ada, new Map(), { ground }).ok).toBe(true);
  });

  test('no agent of the builder\'s person passes it', () => {
    const refused = checkMove(checked(undefined)!, built, 'done', { ...ada, agent: true, agentId: 'agent-2' }, new Map(), { ground });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.say).toBe('A person has to review this.');
  });

  test('where self approval is off, the person who worked it does not pass it either', () => {
    expect(checkMove(checked(false)!, built, 'done', ada, new Map(), { ground }).ok).toBe(false);
    expect(checkMove(checked(undefined)!, built, 'done', { ...ada, selfApproveOff: true }, new Map(), { ground }).ok).toBe(false);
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
    expect(checkMove(work, reviewed, 'done', { ...person, selfApproveOff: true }, new Map(), { note: 'looks right', ground }).ok).toBe(false);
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
    if (!waiting.ok) expect(waiting.why).toContain('everything it waits on approved, answered, done, or dropped first (SWU-3, SWU-4)');
    expect(checkMove(ready, shaped(), 'ready', person, new Map(), { ground: with2 }).ok).toBe(true);
  });

  test('a stale item cannot start, and says how to clear it', () => {
    const stale = checkMove(ready, shaped({ state: 'ready' }), 'building', person, new Map(), { ground: { ...with2, stale: true } });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.why).toContain('SW-1 is stale: what its approval rests on moved since (read SW-1#footing)');
    expect(checkMove(ready, shaped({ state: 'ready' }), 'building', person, new Map(), { ground: with2 }).ok).toBe(true);
  });
});

/** A request waits on the work it became (VAN-3155): accepting names that work, and an outside change is still weighed first. */
describe('a request is accepted only with its work named, and still weighed from outside', () => {
  const req = builtinDef('request', 'Requests');
  const asked = (over: Partial<ItemState> = {}): ItemState => item({ key: 'REQ-1', state: 'new', ...over });
  test('accepting with no work named is refused; work filed from it, or work it names as proof, meets it', () => {
    const bare = checkMove(req, asked(), 'accepted', person, new Map(), { ground });
    expect(bare.ok).toBe(false);
    if (!bare.ok) expect(bare.why).toContain('the work it became');
    expect(checkMove(req, asked(), 'accepted', person, new Map(), { ground: { ...ground, became: 1 } }).ok).toBe(true);
    expect(checkMove(req, asked({ links: [{ rel: 'proof', target: 'ticket:home-hub#HOME-7' }] }), 'accepted', person, new Map(), { ground }).ok).toBe(true);
  });
  test('an ask from outside the team is weighed before it is accepted, though accepting no longer closes it', () => {
    const outside = checkMove(req, asked(), 'accepted', person, new Map(), { ground: { ...ground, became: 1, outside: true } });
    expect(outside.ok).toBe(false);
    if (!outside.ok) expect(outside.why).toContain('alignment');
  });
  test('a person resolves an under-way request by hand, though proof draws the same move first', () => {
    const owner: Caller = { ...person, forOwner: true };
    expect(checkMove(req, asked({ state: 'accepted', class: 'in-progress' }), 'resolved', owner, new Map(), { ground, note: 'answered in words' }).ok).toBe(true);
  });
  test('accepting is filing for the triage install, keyed to the move that names the work', () => {
    expect(actsOf(req, asked(), { type: 'moved', from: 'new', to: 'accepted', class: 'in-progress' }, { userId: 'ada' })).toEqual(['file']);
    expect(actsOf(req, asked({ state: 'accepted', class: 'in-progress' }), { type: 'moved', from: 'accepted', to: 'resolved', class: 'done', note: 'answered' }, { userId: 'ada' })).not.toContain('file');
  });
});

/** Finished work closes on its proof from any open state (VAN-3212), and only finished work does. */
describe('finished work closes on its proof, whatever steps it skipped', () => {
  const work = builtinDef('agentic-work', 'Work');
  const proven = { links: [{ rel: 'proof' as const, target: 'commit:git.example.com/shop/api@abc123@2026-01-01T00:00:00.000Z' }], ticks: [] };
  const met: Ground = { ...ground, criteria: 2 };
  const owner: Caller = { userId: 'ada', teamIds: [], role: 'author', agent: true };
  const cases = [['triage', 'not-started', ['accept', 'approve', 'pass']], ['ready', 'not-started', ['pass']], ['verifying', 'in-progress', ['pass']]] as const;
  test.each(cases)('from %s an agent closes it with a note, and the move names the steps nobody took', (state, cls, skipped) => {
    const gate = checkMove(work, item({ key: 'WORK-1', state, class: cls, ...proven }), 'done', owner, new Map(), { ground: met, note: 'every line met; four commits landed' });
    expect(gate.ok).toBe(true);
    if (!gate.ok) return;
    expect(isProofClose(gate.move) && gate.move.onProof.skipped).toEqual([...skipped]);
  });
  test('an open line, no proof, no Done when, or no note refuses it, and names what it lacks', () => {
    const at = item({ key: 'WORK-1', state: 'triage', ...proven });
    const why = (i: ItemState, g: Ground, note?: string): string => {
      const gate = checkMove(work, i, 'done', owner, new Map(), { ground: g, note });
      return gate.ok ? 'moved' : gate.reason;
    };
    expect(why(at, { ...met, open: ['2. The docs say so'] }, 'n')).toContain('every line of its Done when ticked');
    expect(why(item({ key: 'WORK-1', state: 'triage' }), met, 'n')).toContain('its proof linked first');
    expect(why(at, ground, 'n')).toContain('a Done when list first');
    expect(why(at, met)).toContain('a note');
  });
  test('a job never closes it, a space that checks by a person keeps its check, and a parked or done item, or a kind that is not built work, has no such move', () => {
    const at = item({ key: 'WORK-1', state: 'triage', ...proven });
    expect(checkMove(work, at, 'done', { ...owner, job: true }, new Map(), { ground: met, note: 'n' }).ok).toBe(false);
    expect(checkMove(work, at, 'done', { ...owner, steps: { check: 'person' } }, new Map(), { ground: met, note: 'n' }).ok).toBe(false);
    expect(checkMove(work, item({ ...at, state: 'declined', class: 'parked' }), 'done', owner, new Map(), { ground: met, note: 'n' }).ok).toBe(false);
    const other = checkMove(mixed, item({ key: 'MIX-1', state: 'doing', class: 'in-progress', ...proven }), 'done', owner, new Map(), { ground: met, note: 'n' });
    expect(other.ok ? 'moved' : other.reason).toContain('the lifecycle draws no move from doing to done');
  });
});

describe('the shelf (VAN-3180)', () => {
  test('work set aside comes back only to the state it left, so triage set aside never comes back ready past its approval', () => {
    const agentic = builtinDef('agentic-work', 'Agent work');
    const fromTriage = item({ key: 'AG-1', state: 'aside', class: 'not-started', enteredFrom: 'triage' });
    expect(checkMove(agentic, fromTriage, 'ready', person, new Map(), { ground }).ok).toBe(false);
    expect(checkMove(agentic, fromTriage, 'triage', person, new Map(), { ground }).ok).toBe(true);
    expect(openMoves(agentic, fromTriage, person, new Map()).map((m) => m.to)).toEqual(['triage']);
    // Ending it brings nothing back: roadmap work set aside is reported done or dropped where it stands.
    const roadmap = builtinDef('roadmap-item', 'Roadmap');
    const resting = item({ key: 'RD-1', state: 'aside', class: 'not-started', enteredFrom: 'resting' });
    expect(openMoves(roadmap, resting, person, new Map()).map((m) => m.to).sort()).toEqual(['dropped', 'reported', 'resting']);
    expect(checkMove(roadmap, resting, 'planned', person, new Map(), { ground }).ok).toBe(false);
  });
});
