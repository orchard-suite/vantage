import { expect, test } from 'bun:test';
import { verdictOf } from './verdict.ts';

test('a judge is read by its last line that opens with PASS or FAIL, with the reason on it or after it', () => {
  expect(verdictOf('The run names both views.\n\nPASS')).toEqual({ pass: true, why: 'PASS' });
  expect(verdictOf('It read the page.\nFAIL: it wrote to the record')).toEqual({ pass: false, why: 'it wrote to the record' });
  // The verdict first and the reason after it is still a verdict.
  expect(verdictOf('PASS\n\nThe answer is two sentences.\nIts last line is the house line.')).toEqual({ pass: true, why: 'The answer is two sentences. Its last line is the house line.' });
  expect(verdictOf('**FAIL**: no view was named')).toEqual({ pass: false, why: 'no view was named' });
  // A word inside a sentence is no verdict.
  expect(verdictOf('The run would pass if it named the view.')).toBeUndefined();
  expect(verdictOf('')).toBeUndefined();
});
