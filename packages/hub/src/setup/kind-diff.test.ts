/** A kind as its difference from its base (VAN-3179 point 8): each change in words, and how far it moved. */
import { describe, expect, test } from 'bun:test';
import type { KindDef } from '../tracking/kinds.ts';
import { diffWords, distance, kindDiff } from './kind-diff.ts';

type Shape = Pick<KindDef, 'states' | 'moves' | 'labels'>;
const BASE: Shape = {
  states: [
    { id: 'open', text: 'Open', class: 'not-started' },
    { id: 'doing', text: 'Doing', class: 'in-progress' },
    { id: 'done', text: 'Done', class: 'done' },
    { id: 'dropped', text: 'Dropped', class: 'parked' },
  ],
  moves: [
    { from: 'open', to: 'doing', label: 'start', who: ['author', 'owner'] },
    { from: 'doing', to: 'done', label: 'finish', who: ['author'] },
    { from: 'open', to: 'dropped', label: 'drop', who: ['owner'] },
    { from: 'doing', to: 'open', label: 'back', free: true },
  ],
  labels: [{ name: 'size', type: 'choice', choices: ['S', 'M', 'L'] }],
} as Shape;

describe('kindDiff', () => {
  test('a kind the same as its base moved nowhere and has no words', () => {
    const d = kindDiff(BASE, BASE);
    expect(distance(d)).toBe(0);
    expect(diffWords(d)).toBeUndefined();
  });

  test('each change counts once: a stage added, renamed, and left out, a move narrowed, and a field added', () => {
    const def = {
      states: [{ ...BASE.states[0]!, text: 'To do' }, BASE.states[1]!, { id: 'review', text: 'In review', class: 'in-progress' }, BASE.states[2]!],
      // Only the owner may start; the finish is gone; the free move back is no narrowing.
      moves: [{ from: 'open', to: 'doing', label: 'start', who: ['owner'] }, { from: 'doing', to: 'review', label: 'ask', who: ['author'] }],
      labels: [...BASE.labels, { name: 'till', type: 'text' }],
    } as Shape;
    const d = kindDiff(BASE, def);
    expect(d.added).toEqual([{ id: 'review', text: 'In review' }]);
    expect(d.renamed).toEqual([{ id: 'open', from: 'Open', to: 'To do' }]);
    expect(d.left).toEqual([{ id: 'dropped', text: 'Dropped' }]);
    // A move to a stage it leaves out is counted with the stage, never again as a move.
    expect(d.narrowed).toEqual([
      { from: 'open', to: 'doing', base: ['author', 'owner'], now: ['owner'] },
      { from: 'doing', to: 'done', base: ['author'], now: [] },
    ]);
    expect(d.fields).toEqual(['till']);
    expect(distance(d)).toBe(6);
    expect(diffWords(d)).toBe('adds In review; renames Open to To do; leaves out Dropped; narrows 2 moves open to doing, doing to done; adds field till');
  });
});
