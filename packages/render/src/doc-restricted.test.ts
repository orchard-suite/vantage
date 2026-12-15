import { expect, test } from 'bun:test';
import { hasRestricted, withoutRestricted } from './doc-restricted.ts';

const PAGE = '# Week 49\n\nShipped the board filter.\n\n::: restricted\nThe raise is **4 percent**.\n\n- told to nobody\n:::\n\nNext: the plan.\n';

test('an open copy of a page leaks no restricted block, closed, unclosed, or holding a fence', () => {
  expect(withoutRestricted(PAGE)).toBe('# Week 49\n\nShipped the board filter.\n\nNext: the plan.\n');
  expect(hasRestricted(PAGE)).toBe(true);
  expect(hasRestricted('# Plain\n\n\n\nThree blank lines stay.\n')).toBe(false);
  // A block nobody closed runs to the end.
  expect(withoutRestricted('Open.\n\n::: restricted\nPay.\n\nMore pay.\n')).toBe('Open.\n');
  // A marker shown in code is not a block, and a fence inside a block does not end it.
  const shown = 'How to mark:\n\n```\n::: restricted\nwords\n:::\n```\n';
  expect(withoutRestricted(shown)).toBe(shown);
  expect(withoutRestricted('::: restricted\n```\n:::\n```\nstill in\n:::\nOut.\n')).toBe('Out.\n');
});
