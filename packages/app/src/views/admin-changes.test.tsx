import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminChanges } from './admin-changes.tsx';

withDom();
withWire();

const view = (o: Partial<ViewOf<'admin-changes'>> = {}): ViewOf<'admin-changes'> => ({
  kind: 'admin-changes',
  filter: {},
  options: {
    who: [{ value: 'u-1', label: 'ada@example.com' }],
    kind: [{ value: 'Teams', label: 'Teams' }],
    workspace: [{ value: 'w-1', label: 'Harbor' }],
  },
  window: 'The last 7 days',
  people: [
    {
      day: '2026-12-10',
      label: 'Today',
      rows: [
        {
          id: 'a1',
          at: '2026-12-10T19:00:00.000Z',
          clock: '1:00 PM',
          who: 'ada@example.com',
          verb: 'added someone to',
          target: 'Floor crew',
          undo: {
            label: 'Undo',
            method: 'DELETE',
            url: '/api/v1/admin/teams/t-1/members/u-2',
            puts: 'Sam leaves Floor crew again, and loses what the team opens.',
          },
        },
        {
          id: 'a2',
          at: '2026-12-10T18:00:00.000Z',
          clock: '12:00 PM',
          who: 'ada@example.com',
          via: 'a token',
          verb: 'saved',
          target: 'Beacon map',
        },
      ],
    },
  ],
  machines: [
    {
      day: '2026-12-10',
      label: 'Today',
      rows: [
        {
          at: '2026-12-10T19:00:00.000Z',
          hour: '1:00 PM',
          source: 'Shop board',
          verb: 'read in',
          n: 12,
          failed: 1,
        },
      ],
    },
  ],
  more: false,
  ...o,
});

describe('the Changes room', () => {

  test('Undo says what it puts back before it runs, then calls the inverse', async () => {
    const sent = wire();
    const c = drawIn(<AdminChanges view={view()} />).container;
    const asked: string[] = [];
    const confirm = window.confirm;
    window.confirm = (q?: string) => (asked.push(q ?? ''), true);
    fireEvent.click(c.querySelector('.cg-undo button')!);
    await settle();
    window.confirm = confirm;
    expect(asked[0]).toBe('Sam leaves Floor crew again, and loses what the team opens.\n\nUndo?');
    expect(sent[0]).toMatchObject({
      url: '/api/v1/admin/teams/t-1/members/u-2',
      method: 'DELETE',
    });
  });
});
