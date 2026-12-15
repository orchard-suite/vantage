import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { AdminSpendModel } from '../../../hub/src/web/admin-spend.ts';
import type { AdminRevisionsModel } from '../../../hub/src/web/admin-revisions.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { SpendPart, UsePart } from './admin-spend.tsx';

withDom();
withWire();

const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;
const field = (root: ParentNode, sel: string): HTMLInputElement => root.querySelector(sel) as HTMLInputElement;

const spend: AdminSpendModel = {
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

describe('Agent spend in the Money room', () => {

  test('saves the house cap and every person limit together, an empty one as no limit', async () => {
    const sent = wire();
    const c = drawIn(<SpendPart m={spend} />).container;
    expect(field(c, 'input[aria-label="House cap a month"]').value).toBe('50');
    fireEvent.change(field(c, 'input[aria-label="House cap a month"]'), { target: { value: '' } });
    fireEvent.change(field(c, 'input[aria-label^="Limit for"]'), { target: { value: '25' } });
    fireEvent.click(button(c, 'Save the limits'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/limits', method: 'PUT', body: { house: { amount: null, currency: '$' }, people: [{ person: 'u1', amount: 25, currency: '$' }] } }]);
  });
});

const use = (o: Partial<NonNullable<AdminRevisionsModel['use']>> = {}): AdminRevisionsModel => ({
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

describe('Model use in the Money room', () => {

  test('the organization limits save in dollars, an empty one as null', async () => {
    const sent = wire();
    const c = drawIn(<UsePart m={use()} />).container;
    fireEvent.change(field(c, '.use-limits input[name=daily]'), { target: { value: '' } });
    fireEvent.submit(c.querySelector('.use-limits')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/ai-limits', method: 'PUT', body: { dailyUsd: null, monthlyUsd: 20, orgMonthlyUsd: 30 } }]);
  });

});
