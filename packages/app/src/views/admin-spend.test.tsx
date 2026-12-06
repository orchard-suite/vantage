import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminRevisions, AdminSpend } from './admin-spend.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (root: ParentNode, sel: string): HTMLInputElement => root.querySelector(sel) as HTMLInputElement;

const spend: ViewOf<'admin-spend'> = {
  kind: 'admin-spend',
  range: 6,
  month: 'December 2026',
  months: { bars: [{ month: '2026-11', label: 'Nov', value: '$4', pct: 40, href: '?month=2026-11', aria: 'November 2026: $4', current: false }, { month: '2026-12', label: 'Dec', value: '$10', pct: 100, href: '?month=2026-12', aria: 'December 2026: $10', current: true }], total: '$14 in 6 months' },
  note: ': $10 over 3 runs.',
  none: 'No runs this month.',
  byAgent: [{ id: 'a1', name: 'harbor-bot', budgets: [{ text: 'Budget $20 a month', reached: false }], spent: '$10', pct: 100, runs: '3 runs' }],
  bySpace: [],
  byPerson: [],
  limits: { house: { used: '$10 used this month', over: false, amount: 50, currency: '$' }, people: [{ id: 'u1', name: 'user@example.com', used: '$10 used', over: true, amount: null, currency: '$' }] },
};

describe('admin Agent spend', () => {
  test('draws the months as links, the picked one current, and the range as links', () => {
    const c = drawIn(<AdminSpend view={spend} />).container;
    expect(c.querySelector('.st-month a[aria-current]')?.getAttribute('href')).toBe('?month=2026-12');
    expect((c.querySelector('.st-month a i') as HTMLElement).style.height).toBe('40%');
    expect(texts(c, '.st-mlab span')).toEqual(['Nov', 'Dec']);
    expect(c.querySelector('.st-sec .st-over')?.textContent).toBe('$10 used');
  });

  test('saves the house cap and every person limit together, an empty one as no limit', async () => {
    const sent = wire();
    const c = drawIn(<AdminSpend view={spend} />).container;
    expect(field(c, 'input[aria-label="House cap a month"]').value).toBe('50');
    fireEvent.change(field(c, 'input[aria-label="House cap a month"]'), { target: { value: '' } });
    fireEvent.change(field(c, 'input[aria-label^="Limit for"]'), { target: { value: '25' } });
    fireEvent.click(button(c, 'Save the limits'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/limits', method: 'PUT', body: { house: { amount: null, currency: '$' }, people: [{ person: 'u1', amount: 25, currency: '$' }] } }]);
  });
});

const use = (o: Partial<NonNullable<ViewOf<'admin-revisions'>['use']>> = {}): ViewOf<'admin-revisions'> => ({
  kind: 'admin-revisions',
  intro: 'The hub model revises diagrams from comments.',
  use: {
    month: 'December 2026',
    earlier: '?month=2026-11',
    csv: '/api/v1/admin/ai-usage.csv?month=2026-12',
    total: '$15.00 this month.',
    bars: [{ label: 'Dec', pct: 50, current: true, title: 'December 2026: $15.00' }],
    cap: { pct: 100, label: 'Monthly limit $30.00' },
    limits: { dailyUsd: 5, monthlyUsd: 20, orgMonthlyUsd: 30 },
    rows: [{ id: 'u1', name: 'user@example.com', what: '1 revision', models: [{ model: 'claude-test', kind: 'revise', total: '$0.15' }], pills: [{ text: '35 cached' }], url: '/api/v1/admin/ai-limits/users/u1', own: { dailyUsd: 2.5, monthlyUsd: null, blocked: false } }],
    none: 'No model use in December 2026.',
    others: [{ id: 'u2', name: 'Bo' }],
    ...o,
  },
});

describe('admin Model use', () => {
  test('draws the chart with its cap, each person and their models, and no Later in this month', () => {
    const c = drawIn(<AdminRevisions view={use()} />).container;
    expect(c.querySelector('svg.use-chart rect')?.getAttribute('class')).toBe('now');
    expect(c.querySelector('svg.use-chart text.cap')?.textContent).toBe('Monthly limit $30.00');
    expect(c.querySelector('.pub-what')?.textContent).toContain('claude-test revise $0.15');
    expect(texts(c, '.use-nav a')).toEqual(['Earlier', 'Download CSV']);
  });

  test("Sprout's keep-for-days saves as a number, and shows only while Sprout runs", async () => {
    const sent = wire();
    expect(drawIn(<AdminRevisions view={use()} />).container.querySelector('.use-keep')).toBeNull();
    const c = drawIn(<AdminRevisions view={use({ keep: { days: 90, hint: 'Deleted after this many days.' } })} />).container;
    fireEvent.change(field(c, '.use-keep input[name=days]'), { target: { value: '30' } });
    fireEvent.submit(c.querySelector('.use-keep')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/sprout/retention', method: 'PUT', body: { days: 30 } }]);
  });

  test('the organization limits save in dollars, an empty one as null', async () => {
    const sent = wire();
    const c = drawIn(<AdminRevisions view={use()} />).container;
    fireEvent.change(field(c, '.use-limits input[name=daily]'), { target: { value: '' } });
    fireEvent.submit(c.querySelector('.use-limits')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/ai-limits', method: 'PUT', body: { dailyUsd: null, monthlyUsd: 20, orgMonthlyUsd: 30 } }]);
  });

  test('a person own limits save, reset to the defaults, and limit someone with none yet', async () => {
    const sent = wire();
    const c = drawIn(<AdminRevisions view={use()} />).container;
    fireEvent.click(c.querySelector('.own input[name=blocked]')!);
    fireEvent.submit(c.querySelector('.own form')!);
    await settle();
    fireEvent.click(button(c, 'Use defaults'));
    await settle();
    fireEvent.change(field(c, '.use-add input[name=monthly]'), { target: { value: '12.5' } });
    fireEvent.submit(c.querySelector('.use-add')!);
    await settle();
    expect(sent).toEqual([
      { url: '/api/v1/admin/ai-limits/users/u1', method: 'PUT', body: { dailyUsd: 2.5, monthlyUsd: null, blocked: true } },
      { url: '/api/v1/admin/ai-limits/users/u1', method: 'DELETE', body: undefined },
      { url: '/api/v1/admin/ai-limits/users/u2', method: 'PUT', body: { dailyUsd: null, monthlyUsd: 12.5, blocked: false } },
    ]);
  });

  test('a month with no use says so', () => {
    const c = drawIn(<AdminRevisions view={use({ rows: [], others: [] })} />).container;
    expect(c.querySelector('.none-here')?.textContent).toBe('No model use in December 2026.');
    expect(c.querySelector('.use-add')).toBeNull();
  });
});
