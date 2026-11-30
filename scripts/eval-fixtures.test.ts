import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { EVAL_FIXTURES } from './eval-fixtures';

// A layout or guide change that moves what a stand-in hub quotes fails here
// until `bun run goldens` rewrites the fixture.
describe('eval fixtures', () => {
  for (const { path, make } of EVAL_FIXTURES) {
    test(path, () => {
      expect(readFileSync(path, 'utf8')).toBe(make());
    });
  }
});
