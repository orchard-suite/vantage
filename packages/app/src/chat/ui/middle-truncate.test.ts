// upstream: t3code apps/web/src/components/ui/middle-truncate.test.ts@7c6d78336c9655ac43953bbe0d82c0fa165269a2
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
