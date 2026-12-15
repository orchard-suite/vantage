/** The frame's scope path (VAN-5017): the tree keeps only the scopes on the way to a space. */
import { describe, expect, test } from 'bun:test';
import { scopesAbove } from './shell-data.ts';

describe('the frame', () => {
  test('the tree keeps only the scopes on the way to a space', () => {
    const all = [{ id: 'a', name: 'A', kind: 'organization' }, { id: 'b', name: 'B', kind: 'team', parent: 'a' }, { id: 'c', name: 'C', kind: 'program', parent: 'b' }, { id: 'd', name: 'D', kind: 'team', parent: 'a' }];
    expect(scopesAbove(all, ['c']).map((s) => s.id)).toEqual(['a', 'b', 'c']);
    expect(scopesAbove(all, []).map((s) => s.id)).toEqual([]);
  });
});
