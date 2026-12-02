import { describe, expect, test } from 'bun:test';
import { forWhom, historyLine, named, noticeParts, person } from './marks.ts';
import { withNames } from './people.ts';

describe('the marks lists share', () => {
  test('an agent reads without the person it works for', () => {
    expect(forWhom('shop on a laptop for user@example.com gave you SHOP-4.')).toBe('shop on a laptop gave you SHOP-4.');
  });

  test('a history line splits into its time and its words', () => {
    expect(historyLine('2025-11-30 18:02 CST shop on a laptop for user@example.com: claimed')).toEqual({ at: 'Nov 30, 2025, 6:02 PM CST', text: 'shop on a laptop: claimed' });
    expect(historyLine('created')).toEqual({ at: '', text: 'created' });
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

  test('a person shows the name part of an address, the whole of it on hover', () => {
    expect(person('user@example.com')).toContain('title="user@example.com"');
    expect(person('user@example.com')).toContain('<span>user</span>');
    expect(person('Ada Example')).toContain('<span>Ada Example</span>');
  });

  test('on a page, a person and a sentence show the name each address goes by', () => {
    withNames(new Map([['user@example.com', 'Ada Example']]), () => {
      expect(person('User@Example.com')).toContain('<span>Ada Example</span>');
      expect(person('User@Example.com')).toContain('title="User@Example.com"');
      expect(named('moved by user@example.com, asked by other@example.com')).toBe('moved by Ada Example, asked by other');
    });
  });
});

describe('space monograms', () => {
  test('no two spaces share two letters', async () => {
    const { monograms } = await import('./people-faces.ts');
    const m = monograms([
      { slug: 'shop', name: 'Shop House' },
      { slug: 'shop-platform', name: 'Shop House platform' },
      { slug: 'ops', name: 'Orders' },
      { slug: 'ops2', name: 'Orrery' },
    ]);
    expect(m.get('shop')).toBe('SH');
    expect(m.get('shop-platform')).toBe('SP');
    expect(m.get('ops')).toBe('OR');
    expect(m.get('ops2')).not.toBe('OR');
    expect(new Set(m.values()).size).toBe(4);
  });
});
