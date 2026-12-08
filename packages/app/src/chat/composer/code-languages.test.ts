// upstream: t3code apps/web/src/composer-code-languages.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { expect, test } from 'bun:test';

import { CODE_BLOCK_LANGUAGES, filterCodeLanguages } from './code-languages.ts';

test('ranks the language an alias names first when filtering the picker', () => {
  const firstIds = ['ts', 'yml', 'TXT'].map((query) => filterCodeLanguages(CODE_BLOCK_LANGUAGES, query)[0]?.id);

  expect(firstIds).toEqual(['typescript', 'yaml', '']);
});
