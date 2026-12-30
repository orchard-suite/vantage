/** The flow editor edits who makes each move and which checks a stage reads (VAN-3063). */
import { expect, test } from 'bun:test';
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import { layActors } from '../tracking/kind-changes.ts';
import { editOf, lifecycleFrom, ownersOf, ownersText } from './lifecycle-edit.ts';

const states: LifecycleState[] = [
  { id: 'open', text: 'Open', class: 'not-started' },
  { id: 'tested', text: 'Tested', class: 'in-progress', evidence: [{ deployment: 'test' }, { check: 'signoff' }] },
  { id: 'done', text: 'Done', class: 'done' },
];
const moves: LifecycleMove[] = [
  { from: 'open', to: 'tested', label: 'tested', who: ['proof'] },
  { from: 'tested', to: 'done', label: 'accept', who: ['owner'], people: true, needs: ['note'] },
  { from: 'tested', to: 'open', label: 'send back', who: ['holder'], agents: true },
  { from: 'done', to: 'open', label: 'reopen', who: ['author'] },
];

test('a lifecycle read into the editor says who makes each move and which checks each stage reads', () => {
  const e = editOf(states, moves);
  expect(e.states.map((s) => s.checks)).toEqual([[], ['signoff'], []]);
  expect(e.moves.map((m) => [m.label, m.who, m.by])).toEqual([
    ['tested', ['proof'], 'both'],
    ['accept', ['owner'], 'people'],
    ['send back', ['holder'], 'agents'],
    ['reopen', ['author'], 'both'],
  ]);
});

test('an edit writes who in the file and the checks as evidence, keeping the evidence the form does not show', () => {
  const e = editOf(states, moves);
  const edited = {
    states: e.states.map((s) => (s.id === 'tested' ? { ...s, checks: ['smoke'] } : s)),
    moves: e.moves.map((m) => (m.label === 'accept' ? { ...m, by: 'agents' as const } : m.label === 'reopen' ? { ...m, by: 'people' as const } : m)),
  };
  const out = lifecycleFrom(edited, { states, moves });
  expect(out.states[1]?.evidence).toEqual([{ deployment: 'test' }, { check: 'smoke' }]);
  expect(out.moves.map((m) => m.who)).toEqual([['proof'], ['owner', 'agents'], ['holder', 'agents'], ['author', 'people']]);
  expect(out.moves.some((m) => m.people !== undefined || m.agents !== undefined)).toBe(false);
  // What it writes reads back as it was edited.
  expect(editOf(out.states, out.moves.map(layActors)).moves.map((m) => m.by)).toEqual(['both', 'agents', 'agents', 'people']);
});

test("a state's owners are the roles on the moves out of it, and proof alone answers for none (VAN-3064)", () => {
  const e = editOf(states, moves);
  expect(ownersText(ownersOf(e.moves, 'open'))).toBe('Proof moves it on');
  expect(ownersText(ownersOf(e.moves, 'tested'))).toBe('Answered for by owner, holder');
  expect(ownersText(ownersOf(e.moves, 'done'))).toBe('Answered for by author');
  expect(ownersText(ownersOf([], 'done'))).toBeUndefined();
});
