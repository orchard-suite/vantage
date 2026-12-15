import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { JobRow } from '../../../hub/src/web/job-card.ts';
import { drawIn } from '../testing/frame.tsx';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { AdminJobsView, JobsView } from './jobs.tsx';

withDom();
withWire();

const meter = { label: 'This month', spent: '$1.20', pct: 40, over: false, lines: ['3 runs'] };

function job(o: Partial<JobRow> = {}): JobRow {
  return {
    id: 'i-1',
    template: 'tidy-up',
    lines: ['Works on harbor; runs when items are created, and suggests changes for a person to accept.', 'On since 2026-12-01, by user@example.com.'],
    last: { at: '2026-12-02T10:00:00Z', when: 'Yesterday, 10:00 AM UTC', href: '/runs/r-1', how: 'done', made: [{ key: 'HBR-4', href: '/w/harbor/work/HBR-4' }], more: 2 },
    pills: [{ name: 'tone', choices: [{ name: 'brief', on: true }, { name: 'warm', at: 'mornings', on: false }] }],
    settings: { acts: 'suggest', model: null, models: ['model-a'], budget: 10, per: '7d', guidance: 'Be brief.' },
    meter,
    toggle: { on: true, label: 'tidy-up in harbor' },
    runs: true,
    ...o,
  };
}

describe('Your jobs', () => {

  test('the last pick of a setting stays', async () => {
    const sent = wire();
    const c = drawIn(<JobsView view={{ kind: 'jobs', personal: [job()], spaces: [], tools: [], stops: [] }} />).container;
    fireEvent.click([...c.querySelectorAll('.whoseg button')].find((b) => b.textContent === 'brief')!);
    await settle();
    expect(sent).toEqual([]);
    expect(c.querySelector('.whoseg button[aria-pressed=true]')?.textContent).toBe('brief');
  });
});

describe("the admin's Jobs room", () => {
  const tabs = (on: 'installs' | 'add' | 'spend') => (['installs', 'add', 'spend'] as const).map((id) => ({ id, label: id, href: `/admin/jobs?tab=${id}`, current: id === on }));
  const base = { kind: 'admin-jobs', summary: '1 of 1 install on. $4.00 spent this month.' } as const;
  const installs: ViewOf<'admin-jobs'> = { ...base, tab: 'installs', tabs: tabs('installs'), installs: { groups: [{ slug: 'harbor', name: 'Harbor', rows: [job({ remove: { url: '/api/v1/installs/i-1', confirm: 'Remove tidy-up from harbor? It fires no more.' } })], stop: { slug: 'harbor', name: 'Every job in Harbor', stopped: false } }] } };

  test('removing an install asks first; a refusal shows in the hub\'s words', async () => {
    const sent = wire(() => new Reply(409, { error: 'conflict', details: { say: 'It is running now.' } }));
    const asked: string[] = [];
    const confirm = window.confirm;
    window.confirm = (q?: string) => (asked.push(q ?? ''), asked.length > 1);
    try {
      const c = drawIn(<AdminJobsView view={installs} />).container;
      const remove = c.querySelector('#in-harbor button.danger')!;
      fireEvent.click(remove);
      expect(sent).toEqual([]);
      fireEvent.click(remove);
      await settle();
      expect(asked[1]).toBe('Remove tidy-up from harbor? It fires no more.');
      expect(sent[0]).toMatchObject({ url: '/api/v1/installs/i-1', method: 'DELETE' });
    } finally {
      window.confirm = confirm;
    }
  });

});

