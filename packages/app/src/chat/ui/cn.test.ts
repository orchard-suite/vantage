import { describe, expect, test } from 'bun:test';
import { cn } from './cn.ts';

describe('cn', () => {
  test("a caller's size replaces the control's own, and the color stays", () => {
    expect(cn('text-m text-ink', 'text-s')).toBe('text-ink text-s');
  });

  test("a caller's radius and shadow replace the control's own", () => {
    expect(cn('rounded-m shadow-1', 'rounded-pill shadow-bevel')).toBe('rounded-pill shadow-bevel');
  });

  test('a false or missing part adds nothing', () => {
    expect(cn('flex', false, undefined, null, ['gap-2'])).toBe('flex gap-2');
  });
});
