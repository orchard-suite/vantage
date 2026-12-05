import { describe, expect, test } from 'bun:test';
import { planCount, reasonHtml } from './approval-why.ts';

const plan = (lines: number): string => ['The whole plan:', '', '```', ...Array.from({ length: lines }, (_, i) => `  \x1b[32m+\x1b[0m line ${i}`), '\x1b[1mPlan:\x1b[0m 3 to add, 1 to change, 0 to destroy.', '```'].join('\n');

describe('why an approval was asked', () => {
  test('reads the counts off a colored plan', () => {
    expect(planCount(plan(2))).toEqual({ import: 0, add: 3, change: 1, destroy: 0 });
    expect(planCount('Plan: 2 to import, 0 to add, 0 to change, 1 to destroy.')).toEqual({ import: 2, add: 0, change: 0, destroy: 1 });
    expect(planCount('Just a reason.')).toBeUndefined();
  });

  test('a long plan leads with its counts and folds the rest', () => {
    const html = reasonHtml('t', plan(40));
    expect(html).toMatch(/^<p class="ap-plan"[^>]*><span class="ap-n add"><b>3<\/b> to add<\/span><span class="ap-n move"><b>1<\/b> to change<\/span><span class="ap-n"><b>0<\/b> to destroy<\/span><\/p><details class="ap-fold">/);
    expect(html).toContain('Show the whole plan');
    expect(html).not.toContain('\x1b');
  });

  test('a short reason shows whole, with no counts when it holds no plan', () => {
    const html = reasonHtml('t', 'Rotate the key.');
    expect(html).toBe('<div class="ap-body"><p>Rotate the key.</p>\n</div>');
  });
});
