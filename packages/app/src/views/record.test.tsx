import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { RecordView } from './record.tsx';

withDom();
withWire();

type Rec = ViewOf<'record'>;

const REC: Rec = {
  kind: 'record',
  ref: 'HBR-2001',
  href: '/w/harbor/decisions/HBR-2001',
  title: 'Read replicas stay private',
  status: 'proposed',
  statusLabel: 'Proposed',
  category: 'Data',
  stale: [],
  ties: { href: '/w/harbor/decisions/HBR-2001/ties', leans: 7, by: 0, built: 1, breaks: { count: 0 }, excused: 0 },
  decision: [{ kind: 'prose', html: '<p>Replicas never get a public address.</p>', notes: [] }],
  moves: [],
  signed: [{ label: 'Waits on', people: [], lines: ['Nobody yet'] }],
  cite: { ref: 'HBR-2001', machine: 'harbor:2001' },
  context: { html: '<p>Reads <code>grow</code>.</p>' },
  consequences: [{ body: { html: '<p>Reports read a replica.</p>' } }],
  alternatives: [{ option: { html: '<p>Public replicas</p>' }, body: { html: '<p>Too open.</p>' } }],
  history: [{ id: 'r1', day: 'Dec 1', at: '2026-12-01T15:00:00.000Z', when: 'Dec 1, 9:00 AM', who: { name: 'Avery Example' }, what: 'created', surface: 'web' }],
  notes: { port: 'comments', api: '/api/v1/decisions/HBR-2001/comments', rows: [], write: { as: 'note' } },
  ruling: { bold: 'You decide this record.', what: 'Accept it or decline it with a note.', forOwner: true },
  steps: { at: 2, total: 9, prev: '/w/harbor/decisions/HBR-1009', next: '/w/harbor/decisions/HBR-2002' },
};

const draw = (over: Partial<Rec> = {}) => drawIn(<RecordView view={{ ...REC, ...over }} />).container;

describe('a record on its page', () => {

  test('the ruling bar rules for the owner when an admin rules, and Decline sends the note', async () => {
    const sent = wire();
    const c = draw();
    const bar = c.querySelector('[aria-label="Rule on HBR-2001"]')!;
    expect(bar.querySelector('p')?.textContent).toBe('You decide this record. Accept it or decline it with a note.');
    fireEvent.click(bar.querySelector('button.primary')!);
    await settle();
    fireEvent.change(bar.querySelector('input[name=note]')!, { target: { value: 'Not yet' } });
    fireEvent.submit(bar.querySelector('form.dec-ruling')!);
    await settle();
    expect(sent.filter((s) => s.method === 'POST')).toEqual([
      { url: '/api/v1/decisions/HBR-2001/rule', method: 'POST', body: { accept: true, forOwner: true } },
      { url: '/api/v1/decisions/HBR-2001/rule', method: 'POST', body: { decline: 'Not yet', forOwner: true } },
    ]);
    const { ruling: _, ...none } = REC;
    expect(drawIn(<RecordView view={none} />).container.querySelector('[aria-label="Rule on HBR-2001"]')).toBeNull();
  });

  test('J opens the next record and K the one before, never while the reader types', () => {
    history.replaceState(null, '', REC.href);
    const c = draw();
    fireEvent.keyDown(document.body, { key: 'j' });
    expect(location.pathname).toBe('/w/harbor/decisions/HBR-2002');
    fireEvent.keyDown(document.body, { key: 'k' });
    expect(location.pathname).toBe('/w/harbor/decisions/HBR-1009');
    const say = c.querySelector<HTMLTextAreaElement>('.nt-say textarea')!;
    say.focus();
    fireEvent.keyDown(say, { key: 'j' });
    expect(location.pathname).toBe('/w/harbor/decisions/HBR-1009');
  });

});
