import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RecordRow, RecordsList } from '../../../hub/src/web/records-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { wire, withWire } from '../testing/wire.ts';
import { RecordsView } from './records.tsx';
import { normalAddress } from '../../../hub/src/auth/address.ts';

withDom();
withWire();

const row = (ref: string, title: string, over: Partial<RecordRow> = {}): RecordRow => ({
  ref,
  href: `/w/harbor/decisions/${ref}`,
  title,
  status: 'accepted',
  statusLabel: 'Accepted',
  words: `${ref} ${title}`.toLowerCase(),
  gone: false,
  tags: [],
  on: '2026-12-01T15:00:00.000Z',
  onTitle: 'Dec 1, 2026',
  day: 'Dec 1',
  rule: false,
  ...over,
});

const LIST: RecordsList = {
  title: 'Harbor decisions',
  prefix: 'HBR',
  prefixHref: '/w/harbor/records',
  count: '9 records',
  create: true,
  registries: [],
  statuses: [
    { label: 'All', href: '/w/harbor/records', on: true },
    { label: 'Accepted', href: '/w/harbor/records?status=accepted', on: false },
  ],
  categories: [],
  find: { action: '/w/harbor/records', keep: [['status', 'accepted']], q: '' },
  waiting: [row('HBR-3001', 'Queues stay in the region', { status: 'proposed', statusLabel: 'Proposed', rule: true, who: { title: 'Waits on Avery Example', faces: [normalAddress('user@example.com')!], text: 'Avery' } })],
  groups: [{ digit: 2, name: 'Data', rows: Array.from({ length: 8 }, (_, i) => row(`HBR-20${i}1`, i === 7 ? 'Read replicas stay private' : `Data rule ${i}`)) }],
};

const draw = (list: RecordsList | null = LIST) => drawIn(<RecordsView view={{ kind: 'records', slug: 'harbor', ...(list ? { list } : {}) } satisfies ViewOf<'records'>} />).container;

describe('a space\'s records', () => {

  test('J and K step through the rows that show, and never while the reader types', () => {
    const c = draw();
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(document.activeElement?.textContent).toBe('Queues stay in the region');
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(document.activeElement?.textContent).toBe('Data rule 0');
    fireEvent.keyDown(document.body, { key: 'k' });
    expect(document.activeElement?.textContent).toBe('Queues stay in the region');
    const q = c.querySelector<HTMLInputElement>('#rc-q')!;
    q.focus();
    fireEvent.keyDown(q, { key: 'j' });
    expect(document.activeElement).toBe(q);
  });

});
