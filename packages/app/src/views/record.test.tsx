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
  test('opens with what it decides, the rule it adds, and the work it owes with each state', () => {
    const c = draw();
    expect(c.querySelector('h1')?.textContent).toBe('Read replicas stay private');
    expect(c.querySelector('.rc-says .rc-lead')?.innerHTML).toBe('<p>Replicas never get a public address.</p>');
    expect(c.querySelector('.rc-rule p')?.textContent).toBe('Every replica sits on a private network.');
    expect(c.querySelector('.rc-rule a')?.getAttribute('href')).toBe('/w/harbor/standard');
    expect(c.querySelector('.rc-owes')?.textContent).toContain('The work it would owe');
    expect([...c.querySelectorAll('.rc-owes li')].map((l) => [l.querySelector('.key')?.textContent, l.querySelector('.rc-st')?.textContent])).toEqual([['HW-4', 'Building']]);
    expect([...c.querySelectorAll('.rec-props > *')].map((e) => e.tagName)).toEqual(['DT', 'DD', 'DT', 'DD', 'DT', 'DD']);
    expect(c.querySelector('.rc-steps')?.textContent).toContain('2 of 9 in this list');
  });

  test('draws what it leans on and what uses it as a picture, and as a list for a phone', () => {
    const c = draw();
    const pic = c.querySelector('svg.rm-pic')!;
    expect(pic.getAttribute('aria-label')).toBe('HBR-2001 leans on 7 records, and 1 place uses it.');
    // Four nodes fit a side: three records and a count of the rest.
    expect([...pic.querySelectorAll('.rm-k')].map((t) => t.textContent)).toEqual(['HBR-1000', 'HBR-1001', 'HBR-1002', '4 more', 'box db', 'HBR-2001']);
    expect(pic.querySelector('a[href="/w/harbor/map#net"]')).not.toBeNull();
    expect(c.querySelectorAll('.rm-list li')).toHaveLength(8);
    // A side that overflows folds every link under the picture.
    expect(c.querySelectorAll('.rm-all li')).toHaveLength(8);
    expect(draw({ connects: { leans: [], used: [] } }).querySelector('.rm-all')).toBeNull();
    const empty = draw({ connects: { leans: [], used: [] } });
    expect(empty.querySelectorAll('.rm-none')).toHaveLength(2);
  });

  test('names every section beside the text, and every section it names is drawn', () => {
    const c = draw();
    const toc = [...c.querySelectorAll('.rc-toc a')];
    expect(toc.map((a) => a.textContent)).toEqual(['Context', 'Consequences', 'Alternatives', 'Cited by', 'History', 'Comments']);
    for (const a of toc) expect(c.querySelector(a.getAttribute('href')!)).not.toBeNull();
    expect(c.querySelector('#rc-alternatives h2')?.textContent).toBe('Alternatives 1 rejected');
    expect(c.querySelector('#rc-cited .rl-none')?.textContent).toBe('Nothing cites it yet.');
    expect(c.querySelector('.dec-history li')?.textContent).toContain('Avery Example: created');
    expect([...draw({ decision: { html: '<p>More.</p>' } }).querySelectorAll('.rc-toc a')].map((a) => a.textContent)).toContain('Decision');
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
