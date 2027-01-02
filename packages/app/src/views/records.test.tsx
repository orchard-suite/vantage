import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RecordRow, RecordsList } from '../../../hub/src/web/records-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { withWire } from '../testing/wire.ts';
import { RecordsView } from './records.tsx';

withDom();
withWire();

const row = (ref: string, title: string, over: Partial<RecordRow> = {}): RecordRow => ({
  ref,
  href: `/w/harbor/decisions/${ref}`,
  title,
  status: 'accepted',
  gone: false,
  on: '2026-12-01',
  onTitle: 'Dec 1, 2026',
  day: 'Dec 1, 2026',
  by: 0,
  breaks: 0,
  rule: false,
  ...over,
});

const LIST: RecordsList = {
  title: 'Harbor decisions',
  create: true,
  registries: [],
  facets: [{ label: 'Status', links: [{ label: 'All', href: '/w/harbor/records', on: true, count: 9 }, { label: 'Accepted', href: '/w/harbor/records?status=accepted', on: false, count: 8 }] }],
  orders: [{ label: 'By category', href: '/w/harbor/records', on: true }, { label: 'Newest', href: '/w/harbor/records?order=newest', on: false }],
  find: { action: '/w/harbor/records', keep: [['status', 'accepted']], q: '', of: 9 },
  marks: [],
  says: { count: '9 records', rest: 'in 1 category' },
  waiting: [row('HBR-3001', 'Queues stay in the region', { status: 'proposed', state: 'Proposed', rule: true })],
  groups: [{ name: 'Data', rows: Array.from({ length: 8 }, (_, i) => row(`HBR-20${i}1`, i === 7 ? 'Read replicas stay private' : `Data rule ${i}`)) }],
};

const draw = () => drawIn(<RecordsView view={{ kind: 'records', slug: 'harbor', list: LIST } satisfies ViewOf<'records'>} />).container;

describe("a space's records", () => {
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
