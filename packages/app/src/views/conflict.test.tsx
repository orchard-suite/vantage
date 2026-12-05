import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { ConflictView } from './conflict.tsx';

withDom();
withWire();

const VIEW: ViewOf<'conflict'> = {
  kind: 'conflict',
  eyebrow: 'Conflict 4, open, waits on you',
  headline: ['Change ', { k: 'HBR-3001', href: '/w/harbor/decisions/HBR-3001' }, ' so it agrees with ', { k: 'HBR-3002', href: '/w/harbor/decisions/HBR-3002' }],
  sure: 'leaning',
  filed: { day: '2099-04-02', by: 'nina' },
  fixTitle: 'The fix',
  cards: [
    { key: 'HBR-3001', href: '/w/harbor/decisions/HBR-3001', status: 'accepted', title: 'Outbox only', day: 'Accepted 2026-03-02', role: { kind: 'changes', words: 'changes' }, body: { kind: 'redline', field: 'decision', prose: { html: '<p><del>Old words</del> <ins>New words</ins></p>' } }, whole: { html: '<p>Old words</p>' } },
    { key: 'HBR-3002', href: '/w/harbor/decisions/HBR-3002', status: 'accepted', title: 'Broker events', day: 'Accepted', role: { kind: 'stands', words: 'stands' }, body: { kind: 'quotes', quotes: [{ html: 'Events go on the broker' }] }, whole: { html: '<p>Events go on the broker</p>' } },
  ],
  sections: [
    { title: 'Why they clash', prose: { html: '<p>One says each, one says some.</p>' } },
    { title: 'The case against', prose: { html: '<p>Maybe not.</p>' }, against: true },
  ],
  dock: { api: '/api/v1/conflicts/4/rule', accept: 'Use this fix', decline: { label: 'Decline', ask: 'What is wrong with this fix?' }, notConflict: true, other: true },
};

describe('a conflict', () => {
  test('draws the fix as its headline, how sure, the cards with the change in place, and why', () => {
    const c = drawIn(<ConflictView view={VIEW} />).container;
    expect(c.querySelector('.cf-lead a.key')?.textContent).toBe('HBR-3001');
    expect(c.querySelectorAll('.cf-steps i.on')).toHaveLength(2);
    expect(c.querySelector('.cf-fix del')?.textContent).toBe('Old words');
    expect([...c.querySelectorAll('.cf-rec')].map((r) => r.getAttribute('aria-label'))).toEqual(['HBR-3001', 'HBR-3002']);
    expect(c.querySelector('.cf-is-changes .cf-in')?.textContent).toBe('In its decision');
    expect(c.querySelector('.cf-is-stands .cf-tag')?.textContent).toBe('stands');
    expect(c.querySelector('.cf-is-stands .cf-quote')?.textContent).toBe('Events go on the broker');
    expect(c.querySelector('.cf-whole summary')?.textContent).toBe('Read all of HBR-3001');
    expect([...c.querySelectorAll('.cf-sec h2')].map((h) => h.textContent)).toEqual(['The fix', 'Why they clash', 'The case against']);
    expect(c.querySelector('.cf-against')).not.toBeNull();
  });

  test('Use this fix sends the accept; Decline opens its note and sends it', async () => {
    const sent = wire();
    const c = drawIn(<ConflictView view={VIEW} />).container;
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Use this fix')!);
    await settle();
    expect(c.querySelector('#cf-decline')).toBeNull();
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Decline')!);
    fireEvent.change(c.querySelector('#cf-decline input')!, { target: { value: 'Name the outbox' } });
    fireEvent.submit(c.querySelector('#cf-decline')!);
    await settle();
    expect(sent.filter((s) => s.method === 'POST').map((s) => s.body)).toEqual([{ accept: true }, { decline: 'Name the outbox' }]);
  });

  test('a reader who does not rule it reads who it waits on', () => {
    const c = drawIn(<ConflictView view={{ ...VIEW, dock: { waits: 'Only the people who approve HBR-3001 and HBR-3002 settle it:', people: [] } }} />).container;
    expect(c.querySelector('.cf-waits')?.textContent).toBe('Only the people who approve HBR-3001 and HBR-3002 settle it:nobody yet.');
    expect(c.querySelector('.cf-acts')).toBeNull();
  });

  test('a settled conflict says how, and has no dock', () => {
    const { dock, ...rest } = VIEW;
    expect(dock).toBeDefined();
    const c = drawIn(<ConflictView view={{ ...rest, outcome: { declined: false, text: 'Settled on 2099-04-03: one record was changed to agree by', by: 'nina', note: 'Agreed.' } }} />).container;
    expect(c.querySelector('.cf-outcome q')?.textContent).toBe('Agreed.');
    expect(c.querySelector('.cf-dock')).toBeNull();
  });
});
