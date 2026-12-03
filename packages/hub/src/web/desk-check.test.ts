/** A check card asks its one question, shows the title once with what done means, and folds its proof (VAN-0006). */
import { describe, expect, test } from 'bun:test';
import { doneOf } from '../desk/stage.ts';
import type { Stage } from '../desk/stage.ts';
import { stageHtml } from './desk-stage.ts';

const BODY = `From SHOP-2001.

## Done when

- The cache warms on deploy.
- Pages load in under a **second**.

## Notes

- not a done line
`;

const check = (form: 'unreported' | 'unproven'): Stage => ({
  form: 'check',
  row: { id: `check:SW-5`, lane: 'check', form, key: 'SW-5', keyHref: '/w/shop/work/SW-5', title: 'Cache the prices', what: 'check', who: { kind: 'hub' }, where: 'Shop', at: '2026-11-27T08:00:00Z', href: '/w/shop/work/SW-5' },
  item: { key: 'SW-5', title: 'Cache the prices', state: 'Building', href: '/w/shop/work/SW-5', owner: 'A user', holders: [], excerpt: 'From SHOP-2001.', done: doneOf(BODY), history: null },
  run: { summary: 'The cache is in. Pages load faster.', proof: ['commit abc1234', 'https://ci.example/runs/88'] },
  proof: ['commit abc1234'],
  acts: [],
});

describe('a check card', () => {
  test('reads the Done when bullets and nothing after them', () => {
    expect(doneOf(BODY)).toEqual(['The cache warms on deploy.', 'Pages load in under a second.']);
    expect(doneOf('No sections here.')).toEqual([]);
  });

  test('asks if shipped work is done, shows the title once and what done means, and folds the proof', () => {
    const html = stageHtml(check('unreported'), { at: 1, of: 1 });
    expect(html).toContain('It shipped. Is it done?');
    expect(html.split('Cache the prices</').length - 1).toBe(1);
    expect(html).toContain('<li>The cache warms on deploy.</li>');
    expect(html).not.toContain('owner A user');
    expect(html).toContain('<b>Proof</b><span>2 links</span>');
    expect(html).toContain('href="https://ci.example/runs/88"');
    expect(html).not.toContain('Links: ');
  });
});
