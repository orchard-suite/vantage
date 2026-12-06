// upstream: t3code apps/web/src/components/ui/middle-truncate.test.ts@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
import { describe, expect, it } from 'bun:test';
import { splitForMiddleTruncate } from './middle-truncate.tsx';

describe('splitForMiddleTruncate', () => {
  it('splits at the final separator so the meaningful suffix stays visible', () => {
    expect(splitForMiddleTruncate('feature/ui-polish')).toEqual({
      head: 'feature/',
      tail: 'ui-polish',
    });
  });
});
