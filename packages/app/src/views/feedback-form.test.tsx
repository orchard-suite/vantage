import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import type { FeedbackPlan } from '../../../hub/src/desk/feedback-words.ts';
import { sendLine } from './feedback-form.tsx';

withDom();

const PLAN: FeedbackPlan = {
  key: 'SW-1',
  title: 'Show the sale price',
  href: '/w/shop/work/SW-1',
  reopen: { to: 'doing', toText: 'Doing', line: 'SW-1 goes to Doing. Your note is kept on SW-1, and it waits in your agents\' queue.' },
  parts: { line: 'Each becomes its own new item, linked back to SW-1, and goes to your agents. No run starts now: each waits in your agents\' queue, and their next session takes it.' },
};

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

describe('the feedback form', () => {
  test('one problem reopens where the plan has a reopen; several, or none to reopen, each become a new item', () => {
    expect(sendLine(PLAN, 1)).toBe(`This reopens SW-1. ${PLAN.reopen!.line}`);
    expect(sendLine(PLAN, 2)).toBe(`Your 2 problems: ${PLAN.parts.line}`);
    expect(sendLine({ ...PLAN, reopen: null }, 1)).toBe(`Your problem: ${PLAN.parts.line}`);
  });

});
