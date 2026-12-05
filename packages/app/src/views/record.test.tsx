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
  rails: [
    { id: 'rl-on', title: 'Builds on', rows: Array.from({ length: 7 }, (_, i) => ({ href: `/w/harbor/decisions/HBR-100${i}`, mark: { seal: 'accepted' as const }, key: `HBR-100${i}`, title: `Rule ${i}` })) },
    { id: 'rl-by', title: 'Cited by', rows: [], none: 'Nothing cites it yet.' },
  ],
  props: [
    ['Status', { text: 'Proposed', seal: 'proposed' }],
    ['Waiting for', { none: 'Nobody yet' }],
    ['ID', { id: { ref: 'HBR-2001', machine: 'harbor:2001' } }],
  ],
  history: [{ at: '2026-12-01T15:00:00.000Z', when: 'Dec 1, 9:00 AM', who: 'Avery Example', what: 'created', surface: 'web' }],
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
  test('draws the body, the rails folded after five, the properties in pairs, and the history', () => {
    const c = draw();
    expect(c.querySelector('h1')?.textContent).toBe('Read replicas stay private');
    expect(c.querySelector('.cs-lead')?.innerHTML).toBe('<p>Replicas never get a public address.</p>');
    expect([...c.querySelectorAll('.rec-body > h2')].map((h) => h.textContent)).toEqual(['Context', 'Consequences']);
    expect(c.querySelector('.cs-alts summary span')?.textContent).toBe('1 rejected');
    const on = c.querySelector('[aria-labelledby=rl-on]')!;
    expect(on.querySelector('.rl-more summary')?.textContent).toBe('Show 2 more');
    expect(c.querySelector('.rl-none')?.textContent).toBe('Nothing cites it yet.');
    expect([...c.querySelectorAll('.rec-props > *')].map((e) => e.tagName)).toEqual(['DT', 'DD', 'DT', 'DD', 'DT', 'DD']);
    expect(c.querySelector('.dec-history li')?.textContent).toContain('Avery Example: created');
    expect(c.querySelector('.rc-steps')?.textContent).toContain('2 of 9 in this list');
  });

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
    expect(drawIn(<RecordView view={none} />).container.querySelector('.cs-acts')).toBeNull();
  });

  test('a comment, a reply, and Resolve each post to the record', async () => {
    const sent = wire();
    const c = draw();
    expect(c.querySelector('.dec-replies')?.textContent).toContain('All of them.');
    expect(c.querySelector('#c-c1 br')).not.toBeNull();
    fireEvent.change(c.querySelector('#say-c1')!, { target: { value: 'Every one.' } });
    fireEvent.submit(c.querySelector('#say-c1')!.closest('form')!);
    await settle();
    fireEvent.change(c.querySelector('#say-new')!, { target: { value: 'One more thing.' } });
    fireEvent.submit(c.querySelector('#say-new')!.closest('form')!);
    await settle();
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Resolve')!);
    await settle();
    expect(sent.filter((s) => s.method === 'POST')).toEqual([
      { url: '/api/v1/decisions/HBR-2001/comments', method: 'POST', body: { text: 'Every one.', replyTo: 'c1' } },
      { url: '/api/v1/decisions/HBR-2001/comments', method: 'POST', body: { text: 'One more thing.' } },
      { url: '/api/v1/decisions/HBR-2001/comments/c1/resolve', method: 'POST', body: { resolved: true } },
    ]);
    expect(c.querySelector<HTMLTextAreaElement>('#say-new')?.value).toBe('');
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

  test('a superseded record says what replaced it', () => {
    const c = draw({ banner: { superseded: { ref: 'HBR-2009', href: '/w/harbor/decisions/HBR-2009', title: 'Replicas move' } } });
    expect(c.querySelector('.banner.warn')?.textContent).toContain('Superseded by');
    expect(c.querySelector('.banner.warn a[href="/w/harbor/decisions/HBR-2009"]')).not.toBeNull();
  });
});
