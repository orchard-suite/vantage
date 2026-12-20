import { describe, expect, test } from 'bun:test';
import { within } from './cold-eval.ts';

// A step of the cold reader that never ends faults its case at a deadline, never holding the eval run open.
describe('the cold reader', () => {
  test('a step that ends in time answers as it did', async () => {
    expect(await within(1_000, 'reading the page', Promise.resolve('words'))).toBe('words');
  });

  test('a step that never ends fails at its deadline, naming the step', async () => {
    const never = new Promise<string>(() => undefined);
    await expect(within(20, 'reading the page', never)).rejects.toThrow('reading the page did not end within 0 s');
  });
});
