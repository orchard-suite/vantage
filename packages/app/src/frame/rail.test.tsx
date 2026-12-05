import { describe, expect, test } from 'bun:test';
import { railOf } from './rail.tsx';

describe('the rail', () => {
  test('a search lights Search, whatever place it is', () => {
    expect(railOf({ kind: 'other' }, true)).toBe('search');
    expect(railOf({ kind: 'home' }, true)).toBe('search');
  });

  test('each rail place lights its own button, and a page in a space lights none', () => {
    expect(railOf({ kind: 'home' }, false)).toBe('desk');
    expect(railOf({ kind: 'runs' }, false)).toBe('floor');
    expect(railOf({ kind: 'library' }, false)).toBe('library');
    expect(railOf({ kind: 'workspace', slug: 'harbor' }, false)).toBeUndefined();
  });
});
