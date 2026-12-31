// upstream: t3code model.effort@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, test } from 'bun:test';
import { effortOn, stepEffort } from './effort.ts';

test('a level that is not offered runs at the nearest one below it, never at a stronger one while a weaker is on', () => {
  expect(effortOn(['low', 'high'], 'high')).toBe('high');
  expect(effortOn(['low', 'medium', 'high'], 'max')).toBe('high');
  expect(effortOn(['low', 'max'], 'high')).toBe('low');
  expect(effortOn(['high'], 'low')).toBe('high');
  expect(effortOn(['low'], undefined)).toBeUndefined();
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
