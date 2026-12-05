import { describe, expect, test } from 'bun:test';
import { forWhom, named, noticeParts } from './marks.ts';
import { withNames } from './people.ts';

describe('the marks lists share', () => {
  test('an agent reads without the person it works for', () => {
    expect(forWhom('shop on a laptop for user@example.com gave you SHOP-4.')).toBe('shop on a laptop gave you SHOP-4.');
  });

  test('a time inside a sentence reads lower case when it is near', async () => {
    const { spoken } = await import('./marks.ts');
    const { dayOf } = await import('../day.ts');
    expect(spoken(`claimed until ${dayOf()} 18:29 CST`)).toBe('claimed until today, 6:29 PM CST');
    expect(spoken(`${dayOf()} 18:29 CST`)).toBe('Today, 6:29 PM CST');
  });

  test('a notice splits at the key it is about', () => {
    expect(noticeParts('shop on a laptop gave you SHOP-4: Ship the cart')).toEqual({ outcome: 'Ship the cart', said: 'shop on a laptop gave you', key: 'SHOP-4' });
    expect(noticeParts('Your token expires soon')).toEqual({ outcome: 'Your token expires soon', said: '', key: '' });
    expect(noticeParts('SHOP-4: a run stopped before it finished: Ship the cart')).toEqual({ outcome: 'Ship the cart', said: 'a run stopped before it finished', key: 'SHOP-4' });
  });

  test('on a page, a sentence shows the name each address goes by', () => {
    withNames(new Map([['user@example.com', 'Ada Example']]), () => {
      expect(named('moved by user@example.com, asked by other@example.com')).toBe('moved by Ada Example, asked by other');
    });
  });
});
