import { describe, expect, test } from 'bun:test';
import { markdownRange } from '@vantage/mcp';
import { place } from './place.ts';

const PAGE = '# Orders\n\nIntro.\n\n## Checkout\n\nPay here.\n\n- card\n- cash\n\n## Returns\n\nSend it back.\n';

describe('place', () => {
  test('after a section puts a block at its end, a blank line from its neighbours', () => {
    const out = place(PAGE, { address: 'x', op: 'after', new: 'Gift cards too.' }, markdownRange(PAGE, 'checkout'));
    expect(out).toBe('# Orders\n\nIntro.\n\n## Checkout\n\nPay here.\n\n- card\n- cash\n\nGift cards too.\n\n## Returns\n\nSend it back.\n');
  });

  test('a list entry after a list joins the list', () => {
    const out = place(PAGE, { address: 'x', op: 'after', new: '- voucher' }, markdownRange(PAGE, 'checkout'));
    expect(out).toContain('- card\n- cash\n- voucher\n\n## Returns');
  });

  test('before a heading puts the block above it', () => {
    const out = place(PAGE, { address: 'x', op: 'before', new: '## Shipping\n\nTwo days.' }, markdownRange(PAGE, 'returns'));
    expect(out).toContain('- cash\n\n## Shipping\n\nTwo days.\n\n## Returns');
  });

  test('after with no part appends to the text', () => {
    expect(place(PAGE, { address: 'x', op: 'after', new: 'The end.' }, undefined)).toBe(`${PAGE.trimEnd()}\n\nThe end.\n`);
  });

  test('before with no part puts it at the top', () => {
    expect(place('Body.\n', { address: 'x', op: 'before', new: 'Lead.' }, undefined)).toBe('Lead.\n\nBody.\n');
  });

  test('old is refused, and so is no text', () => {
    expect(() => place(PAGE, { address: 'x', op: 'after', old: 'Pay', new: 'x' }, undefined)).toThrow('not old');
    expect(() => place(PAGE, { address: 'x', op: 'after', new: '' }, undefined)).toThrow('give the text');
  });
});
