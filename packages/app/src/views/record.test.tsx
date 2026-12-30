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
  pill: { text: 'Proposed', tone: 'warn' },
  category: 'Data',
  day: 'Dec 1',
  lead: { html: '<p>Replicas never get a public address.</p>' },
  context: { html: '<p>Reads <code>grow</code>.</p>' },
  consequences: { html: '<p>Reports read a replica.</p>' },
  alternatives: [{ option: 'Public replicas', body: { html: '<p>Too open.</p>' } }],
  connects: {
    leans: Array.from({ length: 7 }, (_, i) => ({ href: `/w/harbor/decisions/HBR-100${i}`, mark: { seal: 'accepted' as const }, key: `HBR-100${i}`, title: `Rule ${i}` })),
    used: [{ href: '/w/harbor/map#net', mark: { icon: 'diagram' as const }, key: 'box db', title: 'Harbor map' }],
  },
  changes: {
    title: 'What changes if you accept',
    said: 'Adds a rule to',
    standard: '/w/harbor/standard',
    line: { binding: 'must', text: 'Every replica sits on a private network.', add: true, binds: 'Applies to systems' },
    work: [{ href: '/w/harbor/work/HW-4', mark: { ring: 'in-progress' as const }, key: 'HW-4', title: 'Move the replicas', note: 'Building' }],
  },
  rails: [{ id: 'rl-by', title: 'Cited by', rows: [], none: 'Nothing cites it yet.' }],
  props: [
    ['Status', { text: 'Proposed', seal: 'proposed' }],
    ['Waiting for', { none: 'Nobody yet' }],
    ['ID', { id: { ref: 'HBR-2001', machine: 'harbor:2001' } }],
  ],
  history: [{ at: '2026-12-01T15:00:00.000Z', when: 'Dec 1, 9:00 AM', who: { name: 'Avery Example' }, what: 'created', surface: 'web' }],
  comments: {
    api: '/api/v1/decisions/HBR-2001/comments',
    threads: [
      {
        root: { id: 'c1', who: 'Avery Example', at: '2026-12-01T15:00:00.000Z', when: 'Dec 1', resolved: false, text: 'Which regions?\nAll of them?' },
        replies: [{ id: 'c2', who: 'Bob Example', at: '2026-12-01T16:00:00.000Z', when: 'Dec 1', resolved: false, text: 'All of them.' }],
        resolve: '/api/v1/decisions/HBR-2001/comments/c1/resolve',
      },
    ],
  },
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
    const say = c.querySelector<HTMLTextAreaElement>('#say-new')!;
    say.focus();
    fireEvent.keyDown(say, { key: 'j' });
    expect(location.pathname).toBe('/w/harbor/decisions/HBR-1009');
  });

});
