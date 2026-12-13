import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RecordRow, RecordsList } from '../../../hub/src/web/records-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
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
  test('puts what waits on the reader first with Accept and Decline, and folds a category after six rows', () => {
    const c = draw();
    expect(c.querySelector('.rc-waits h2')?.textContent).toContain('You approve it');
    expect(c.querySelector('[aria-label="Rule on HBR-3001"] button.primary')?.textContent).toBe('Accept');
    expect(c.querySelector('.rc-waits .rc-who')?.getAttribute('title')).toBe('Waits on Avery Example');
    const group = c.querySelector('.rc-group')!;
    expect(group.querySelector('.ct')?.textContent).toBe('8');
    expect(group.querySelector('.rc-more summary')?.textContent).toBe('Show 2 more in Data');
    expect(group.querySelector('.rc-more')?.hasAttribute('open')).toBe(false);
  });

  test('narrows as the reader types, opens the fold to show a match, and Enter asks the hub with the filters it keeps', () => {
    history.replaceState(null, '', '/w/harbor/records?status=accepted');
    const c = draw();
    const q = c.querySelector<HTMLInputElement>('#rc-q')!;
    fireEvent.change(q, { target: { value: 'replicas' } });
    const shown = [...c.querySelectorAll('.rc-row:not([hidden]) .rc-t>a')].map((a) => a.textContent);
    expect(shown).toEqual(['Read replicas stay private']);
    expect(c.querySelector('.rc-more')?.hasAttribute('open')).toBe(true);
    expect(c.querySelector('[aria-label="Rule on HBR-3001"]')).toBeNull();
    fireEvent.change(q, { target: { value: 'nothing like it' } });
    expect(c.textContent).toContain('No record on this page matches. Press Enter to search every field.');
    fireEvent.change(q, { target: { value: 'replicas' } });
    fireEvent.submit(c.querySelector('form.rc-find')!);
    expect(location.pathname + location.search).toBe('/w/harbor/records?status=accepted&q=replicas');
  });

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

  test('Accept on a row sends the ruling, and Decline sends its note', async () => {
    const sent = wire();
    const c = draw();
    fireEvent.click(c.querySelector('[aria-label="Rule on HBR-3001"] button.primary')!);
    await settle();
    fireEvent.change(c.querySelector('input[name=note]')!, { target: { value: 'Too soon' } });
    fireEvent.submit(c.querySelector('form.dec-ruling')!);
    await settle();
    expect(sent.filter((s) => s.method === 'POST')).toEqual([
      { url: '/api/v1/decisions/HBR-3001/rule', method: 'POST', body: { accept: true } },
      { url: '/api/v1/decisions/HBR-3001/rule', method: 'POST', body: { decline: 'Too soon' } },
    ]);
  });

  test('says why nothing shows: no registry, nothing yet, or a filter that matched nothing', () => {
    expect(draw(null).querySelector('.none-here')?.textContent).toBe('No decision list yet. Ask an editor to add one.');
    expect(draw({ ...LIST, waiting: [], groups: [], empty: 'none' }).querySelector('.none-here')?.textContent).toBe('No decisions yet. Click New record.');
    expect(draw({ ...LIST, waiting: [], groups: [], empty: 'filtered' }).querySelector('.none-here')?.textContent).toBe('No record matches this filter.');
  });
});
