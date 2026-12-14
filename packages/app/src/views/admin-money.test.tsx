import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { withWire } from '../testing/wire.ts';
import { AdminMoney } from './admin-money.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

const view = (): ViewOf<'admin-money'> => ({
  kind: 'admin-money',
  money: {
    month: 'Dec 2026',
    total: '$90.00',
    totalLine: 'Spent in Dec 2026, in US dollars, across agents, jobs, Sprout, and the hub model. 175 pieces of agent work reported no cost, so the total is short.',
    sources: [
      { id: 'agents', title: 'Agents', amount: '$0.00', share: 0, line: '0 priced pieces of work on items', href: '#spend' },
      { id: 'jobs', title: 'Jobs', amount: '$85.99', share: 95.5, line: 'Runs of installed jobs', href: '/admin/jobs' },
      { id: 'sprout', title: 'Sprout', amount: '$3.01', share: 3.3, line: "Sprout's turns", href: '/admin/sprout' },
      { id: 'model', title: 'The hub model', amount: '$1.00', share: 1.1, line: 'Revisions', href: '#mu' },
    ],
    budgets: [
      { id: 'model', title: 'Model limits', about: 'Monthly limits.', set: { label: 'Set in Model use', href: '#mu' }, meters: [{ name: 'The whole organization', used: '$4.01 of $50.00 this month', pct: 8, tone: 'ok' }], none: 'None.' },
      { id: 'caps', title: 'Agent and house caps', about: 'Caps.', set: { label: 'Set under Limits', href: '#limits' }, meters: [{ name: 'harbor-bot', used: '25 USD of 20 USD this month', pct: 100, tone: 'bad' }], none: 'None.' },
      { id: 'installs', title: 'Job budgets', about: 'Jobs.', set: { label: 'Set in Jobs', href: '/admin/jobs' }, meters: [], none: 'No job has a budget.' },
      { id: 'load', title: 'Load budgets', about: 'Load.', set: { label: 'Set in Health', href: '/admin/health#budgets' }, meters: [{ name: 'Calls: Every one', used: '850 of 1,000 calls this hour', pct: 85, tone: 'warn' }], none: 'None.' },
      { id: 'outcomes', title: 'Initiative budgets', about: 'Outcomes.', meters: [{ name: 'PLN-4', detail: 'Ship the shop', href: '/w/harbor/work/PLN-4', used: '$400 of $4,000', pct: 10, tone: 'ok' }], none: 'None.' },
    ],
    unpriced: { line: '175 pieces of work by 1 agent ended without saying what they cost.', agents: [{ agent: 'harbor-bot', runs: '175 pieces of work', last: 'Dec 10, 2:00 PM', key: 'PLN-9', href: '/w/harbor/work/PLN-9', people: 'user@example.com' }] },
  },
  spend: {
    range: 6,
    month: 'Dec 2026',
    months: { bars: [], total: 'No agent has reported a cost yet' },
    note: '.',
    none: 'No agent work in Dec 2026 reported what it cost.',
    byAgent: [],
    bySpace: [],
    byPerson: [],
    limits: { house: { used: 'No limit', over: false, amount: null, currency: 'USD' }, people: [] },
  },
  use: { intro: 'Sprout is off on this hub.' },
});

describe('the Money room', () => {
  test('one total with its four sources, each a link to where it is read', () => {
    const c = drawIn(<AdminMoney view={view()} />).container;
    expect(c.querySelector('.mn-total > b')?.textContent).toBe('$90.00');
    expect(texts(c, '.mn-src b')).toEqual(['Agents', 'Jobs', 'Sprout', 'The hub model']);
    expect([...c.querySelectorAll('.mn-split i')].map((i) => (i as HTMLElement).style.width)).toEqual(['95.5%', '3.3%', '1.1%']);
    expect(c.querySelector('.mn-src[href="/admin/jobs"] span:last-of-type')?.textContent).toBe('$85.99');
  });

  test('every budget system draws as meters in its tone, with where it is set', () => {
    const c = drawIn(<AdminMoney view={view()} />).container;
    expect(texts(c, '.mn-group h3').map((t) => t.split('Set')[0])).toEqual(['Model limits', 'Agent and house caps', 'Job budgets', 'Load budgets', 'Initiative budgets']);
    expect([...c.querySelectorAll('.mn-meters li')].map((l) => l.className)).toEqual(['ok', 'bad', 'warn', 'ok']);
    expect(c.querySelector('#mn-caps [role=meter]')?.getAttribute('aria-valuenow')).toBe('100');
    expect(c.querySelector('#mn-installs .mn-none')?.textContent).toBe('No job has a budget.');
    expect(c.querySelector('#mn-outcomes .mn-meters a')?.getAttribute('href')).toBe('/w/harbor/work/PLN-4');
  });

  test('agent work with no cost shows as defects, each with its agent and last item; Agent spend and Model use follow at their anchors', () => {
    const c = drawIn(<AdminMoney view={view()} />).container;
    expect(texts(c, '.mn-defects li b')).toEqual(['harbor-bot']);
    expect(c.querySelector('.mn-defects a')?.getAttribute('href')).toBe('/w/harbor/work/PLN-9');
    expect(c.querySelector('#spend h2')?.textContent).toBe('Agent spend');
    expect(c.querySelector('#mu h2')?.textContent).toBe('Model use');
  });
});
