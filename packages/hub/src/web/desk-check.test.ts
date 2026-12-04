/** A check card asks its one question, shows the title once with what done means, and folds its proof (VAN-0006). */
import { describe, expect, test } from 'bun:test';
import { criteriaLines, criteriaOf } from '../tracking/criteria.ts';
import type { Stage } from '../desk/stage.ts';
import { stageHtml } from './desk-stage.ts';
import { NO_WEIGHT } from '../desk/weight.ts';

const BODY = `From SHOP-2001.

## Done when

- The cache warms on deploy.
- Pages load in under a **second**.

## Notes

- not a done line
`;

const check = (form: 'unreported' | 'unproven'): Stage => ({
  form: 'check',
  row: { id: `check:SW-5`, lane: 'check', form, key: 'SW-5', keyHref: '/w/shop/work/SW-5', title: 'Cache the prices', what: 'check', who: { kind: 'hub' }, where: 'Shop', at: '2026-11-27T08:00:00Z', href: '/w/shop/work/SW-5', weight: NO_WEIGHT },
  item: { key: 'SW-5', title: 'Cache the prices', state: 'Building', href: '/w/shop/work/SW-5', owner: 'A user', holders: [], excerpt: 'From SHOP-2001.', done: criteriaOf(BODY, [{ text: 'The cache warms on deploy.', evidence: { commit: 'abc1234' }, at: '2026-11-27T08:00:00Z' }]), history: null },
  run: { summary: 'The cache is in. Pages load faster.', proof: ['commit abc1234', 'https://ci.example/runs/88'] },
  proof: ['commit abc1234'],
  acts: [],
});

describe('a check card', () => {
  test('reads the Done when bullets and nothing after them', () => {
    expect(criteriaLines(BODY)).toEqual(['The cache warms on deploy.', 'Pages load in under a second.']);
    expect(criteriaLines('No sections here.')).toEqual([]);
  });

  test('asks if shipped work is done, shows the title once and what done means, and folds the proof', () => {
    const html = stageHtml(check('unreported'), { at: 1, of: 1 });
    expect(html).toContain('It shipped. Is it done?');
    expect(html.split('Cache the prices</').length - 1).toBe(1);
    // Each criterion shows with what met it, or open (VAN-0007).
    expect(html).toContain('Done when <span class="ct">1 of 2 met</span>');
    expect(html).toContain('<span class="crit-t">The cache warms on deploy.</span><span class="crit-ev">commit abc1234, 2026-11-27</span>');
    expect(html).toContain('<span class="crit-t">Pages load in under a second.</span><span class="crit-ev">open</span>');
    expect(html).not.toContain('owner A user');
    expect(html).toContain('<b>Proof</b><span>2 links</span>');
    expect(html).toContain('href="https://ci.example/runs/88"');
    expect(html).not.toContain('Links: ');
  });
});
