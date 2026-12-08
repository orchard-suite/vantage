// upstream: t3code model.effort@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, test } from 'bun:test';
import { effortBarHeights } from './effort-glyph.tsx';
import { effortGlyph, effortOn, stepEffort } from './effort.ts';

describe('effortGlyph', () => {
  const claude = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

  test('fills bars up to the current level and leaves max off the scale', () => {
    expect(effortGlyph(claude, 'xhigh')).toEqual({ count: 4, filled: 4, special: null, label: 'Extra high' });
    expect(effortGlyph(claude, 'low')).toEqual({ count: 4, filled: 1, special: null, label: 'Low' });
    expect(effortGlyph(claude, 'max')).toEqual({ count: 4, filled: 4, special: 'Max', label: 'Max' });
  });

  test('draws nothing for the model default, a level the model lacks, or too few levels to scale', () => {
    expect(effortGlyph(claude, undefined)).toBeNull();
    expect(effortGlyph(['low', 'high'], 'max')).toBeNull();
    expect(effortGlyph(['high', 'max'], 'high')).toBeNull();
  });
});

test('bars rise by one whole-pixel step to the full height', () => {
  expect(effortBarHeights(4, 12)).toEqual([6, 8, 10, 12]);
  expect(effortBarHeights(1, 12)).toEqual([12]);
});

test('a level the new model does not take falls back to its default', () => {
  expect(effortOn(['low', 'high'], 'high')).toBe('high');
  expect(effortOn(['low', 'high'], 'max')).toBeUndefined();
  expect(effortOn([], 'low')).toBeUndefined();
});

describe('stepEffort', () => {
  const levels = ['low', 'medium', 'high'] as const;

  test('steps up and down, and goes round at either end', () => {
    expect(stepEffort(levels, 'low', 1)).toBe('medium');
    expect(stepEffort(levels, 'high', 1)).toBe('low');
    expect(stepEffort(levels, 'medium', -1)).toBe('low');
    expect(stepEffort(levels, 'low', -1)).toBe('high');
  });

  test('starts from the first level each way when none is set, and has nothing to step with one level', () => {
    expect(stepEffort(levels, undefined, 1)).toBe('low');
    expect(stepEffort(levels, undefined, -1)).toBe('high');
    expect(stepEffort(['high'], 'high', 1)).toBeUndefined();
  });
});
