import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { TimeDay } from '../../../hub/src/web/time-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { TimeView } from './time.tsx';
import { hoursOf } from './time-boxes.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

const DAYS = ['2026-11-15', '2026-11-16', '2026-11-17'];
const day = (d: string, i: number): TimeDay => ({ day: d, weekday: ['Sun', 'Mon', 'Tue'][i]!, date: 15 + i, long: `Day ${i}`, short: i === 2, today: i === 1, logged: i === 1 ? '7' : '0', expected: i ? '8' : '0' });

function week(o: Partial<ViewOf<'time'>> = {}): ViewOf<'time'> {
  return {
    kind: 'time',
    address: 'timesheet/2026-11-16',
    person: 'A User',
    week: '2026-11-15',
    period: 'Week of Sunday, Nov 15',
    total: '7',
    expectedTotal: '16',
    plannedTotal: '8',
    shortDays: 1,
    open: true,
    nav: { earlier: '/time/2026-11-08', now: '/time/2026-11-29', nowLabel: 'This week', later: '/time/2026-11-22', week: '/time/2026-11-15', month: '/time/2026-11' },
    days: DAYS.map(day),
    lead: 0,
    hrefs: [],
    lines: [
      {
        name: 'Harbor rebuild',
        task: 'Build / 4000',
        hours: ['', '7', ''],
        planned: ['', '8', ''],
        total: '7',
        plannedTotal: '8',
        entries: [
          { item: 'HBR-1', title: 'Chart the bay', cells: [{ hours: '' }, { hours: '6', note: 'charts', line: 'harbor/build' }, { hours: '' }], total: '6' },
          { category: 'meetings', label: 'Meetings', program: 'harbor', cells: [{ hours: '' }, { hours: '1' }, { hours: '' }], total: '1' },
        ],
      },
    ],
    suggestions: [{ day: '2026-11-17', long: 'Day 2', item: 'HBR-2', title: 'Dredge', why: 'held active 2h 0m', hours: '2' }],
    add: { day: '2026-11-16', categories: [{ id: 'meetings', name: 'Meetings' }] },
    copy: [{ value: '2026-11-08', label: 'Week of Nov 8' }],
    programs: [{ name: 'Harbor', hours: '7', share: 100 }],
    ...o,
  };
}

describe('a week', () => {
  test('draws each charge line, its entries, the days that ran short, and the totals', () => {
    const c = drawIn(<TimeView view={week()} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('Timesheet');
    expect(texts(c, '.psub > span')).toEqual(['A User', 'Week of Sunday, Nov 15', '7 of 16 h', '1 short day', 'timesheet/2026-11-16']);
    expect(c.querySelector('.ts-line .ts-p')?.textContent).toBe('Harbor rebuildBuild / 4000');
    expect(texts(c, '.ts-line td.n')).toEqual(['', '7of 8', '', '7', '8']);
    expect(texts(c, '.ts-entry .ts-t')).toEqual(['Chart the bay', 'Meetings on harbor']);
    expect((c.querySelector('input[aria-label="HBR-1 on Day 1"]') as HTMLInputElement).value).toBe('6');
    expect(c.querySelector('th.today b')?.textContent).toBe('16');
    expect(texts(c, '.ts-sum td.short small')).toEqual(['short']);
    expect(texts(c, '.ts-pr span')).toEqual(['Harbor', '7 h']);
  });

  test("a cell's change logs that day's hours on its item and line; a word that is not hours stays here", async () => {
    const sent = wire();
    const c = drawIn(<TimeView view={week()} />).container;
    const cell = c.querySelector('input[aria-label="HBR-1 on Day 1"]') as HTMLInputElement;
    fireEvent.change(cell, { target: { value: '6:30' } });
    fireEvent.blur(cell);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/time/entries', method: 'POST', body: { entries: [{ day: '2026-11-16', hours: 6.5, item: 'HBR-1', line: 'harbor/build' }] } });
    const meet = c.querySelector('input[aria-label="meetings on Day 2"]') as HTMLInputElement;
    fireEvent.change(meet, { target: { value: 'lots' } });
    fireEvent.keyDown(meet, { key: 'Enter' });
    expect(sent).toHaveLength(1);
    expect(c.querySelector('.work-error')?.textContent).toBe('Hours are a number, such as 7.5 or 7:30.');
  });

  test('confirming a suggestion logs it; adding time on a category sends its program and note', async () => {
    const sent = wire();
    const c = drawIn(<TimeView view={week()} />).container;
    fireEvent.change(c.querySelector('input[aria-label="Hours for HBR-2 on Day 2"]')!, { target: { value: '1.5' } });
    fireEvent.click([...c.querySelectorAll('.ts-sug button')].find((b) => b.textContent === 'Confirm')!);
    await settle();
    expect(sent[0]?.body).toEqual({ entries: [{ day: '2026-11-17', item: 'HBR-2', hours: 1.5 }] });
    const add = c.querySelector('form.ts-add') as HTMLFormElement;
    fireEvent.click([...add.querySelectorAll('[role=menuitemradio]')].find((b) => b.textContent === 'Meetings')!);
    expect(add.querySelector('input[name=item]')).toBeNull();
    fireEvent.change(add.querySelector('input[name=program]')!, { target: { value: 'harbor' } });
    fireEvent.change(add.querySelector('input[name=hours]')!, { target: { value: '2' } });
    fireEvent.change(add.querySelector('input[name=note]')!, { target: { value: 'planning' } });
    fireEvent.submit(add);
    await settle();
    expect(sent[1]?.body).toEqual({ entries: [{ day: '2026-11-16', hours: 2, category: 'meetings', program: 'harbor', note: 'planning' }] });
  });

  test('submitting sends the week; a copy that finds nothing to fill says so', async () => {
    const sent = wire((url) => (url === '/api/v1/time/copy' ? { logged: [] } : {}));
    const c = drawIn(<TimeView view={week({ status: { state: 'rejected', words: 'Rejected', reason: 'Missing Friday', history: [{ status: 'rejected', at: '2026-11-21T10:00:00Z', clock: '2026-11-21 10:00 UTC', reason: 'Missing Friday' }], act: 'Submit again' } })} />).container;
    expect(texts(c, '.ts-hist li')).toEqual(['2026-11-21 10:00 UTC rejected: Missing Friday']);
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Submit again')!);
    await settle();
    expect(sent[0]).toMatchObject({ url: '/api/v1/time/submit', body: { day: '2026-11-15' } });
    fireEvent.click([...c.querySelectorAll('[role=menuitem]')].find((b) => b.textContent === 'Week of Nov 8')!);
    await settle();
    expect(sent[1]).toMatchObject({ url: '/api/v1/time/copy', body: { from: '2026-11-08', to: '2026-11-15' } });
    expect(c.querySelector('.work-error')?.textContent).toBe('Nothing to copy: every line of that week is already filled here.');
  });

  test("someone else's week, or a submitted one, is read only", () => {
    const c = drawIn(<TimeView view={week({ open: false, suggestions: [], copy: [] })} />).container;
    expect(c.querySelector('.ts-grid input')).toBeNull();
    expect(texts(c, '.ts-entry td.n span')).toContain('6');
    expect(c.querySelector('[aria-label="View"] a[aria-current=page]')?.textContent).toBe('Week');
  });
});

test('a month draws a calendar of its days and totals by line', () => {
  const { week: _, ...month } = week({ lead: 3, hrefs: DAYS.map((d) => `/time/${d}`), lines: [{ name: 'Leave', program: 'Harbor', hours: [], planned: [], total: '4', plannedTotal: '', entries: [] }] });
  const c = drawIn(<TimeView view={month} />).container;
  expect(c.querySelectorAll('.ts-cal-x')).toHaveLength(3);
  expect(c.querySelector('a.ts-cal-d.today')?.getAttribute('href')).toBe('/time/2026-11-16');
  expect(texts(c, '.an-table tbody td')).toEqual(['Leave', 'Harbor', '4', '']);
});

test('hours read as a person types them', () => {
  expect([hoursOf('7.5'), hoursOf('7,5'), hoursOf('7:30'), hoursOf(''), Number.isNaN(hoursOf('soon'))]).toEqual([7.5, 7.5, 7.5, 0, true]);
});
