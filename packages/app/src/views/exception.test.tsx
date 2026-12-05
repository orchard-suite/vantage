import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { ExceptionView, renewed, revoked } from './exception.tsx';

withDom();
withWire();

const TEXT = '---\nline: HBR-3001\nstate: granted\nends: 2099-05-01\n---\n\nThe signer is down for a week.\n';

const VIEW: ViewOf<'exception'> = {
  kind: 'exception',
  title: 'An exception to: Every release carries a signed proof',
  state: { text: 'In force, ends May 1', tone: 'warn' },
  sub: ['Exception 3, covers Harbor', 'Exception to rule 1'],
  line: { n: 1, binding: 'must', line: 'Every release carries a signed proof', marks: [{ key: 'HBR-3001', href: '/w/harbor/decisions/HBR-3001' }, { text: 'Applies to releases' }] },
  key: { ref: 'HBR-3001', href: '/w/harbor/decisions/HBR-3001' },
  why: { html: '<p>The signer is down for a week.</p>' },
  safeguard: 'A person checks each release by hand.',
  ends: { day: 'May 1', rest: ', and rule 1 applies again' },
  term: { pct: 40, label: '4 of 10 days gone', from: 'Granted Apr 21', to: 'Ends May 1', note: '6 days left.' },
  props: [
    { label: 'Asked by', person: 'nina' },
    { label: 'Granted by', person: null },
    { label: 'Rule', key: { ref: 'HBR-3001' }, note: 'rule 1' },
    { label: 'Rules', codes: [{ code: 'release-signed', stale: true }] },
  ],
  activity: [{ who: 'nina', text: 'asked for it, Apr 20' }, { text: 'Ended, May 1' }],
  acts: { number: 3, text: TEXT, version: 'v7', min: '2099-05-01', inForce: true },
};

describe('an exception', () => {
  test('draws the line it bends, why, its safeguard, its end, its term, and its facts', () => {
    const c = drawIn(<ExceptionView view={VIEW} />).container;
    expect(c.querySelector('.psub .pill.warn')?.textContent).toBe('In force, ends May 1');
    expect(c.querySelector('.ex-line .sd-n')?.textContent).toBe('1');
    expect(c.querySelector('.ex-line .bind.must')).not.toBeNull();
    expect(c.querySelector('[aria-labelledby=ex-w]')?.textContent).toBe('WhyThe signer is down for a week.');
    expect(c.querySelector('[aria-labelledby=ex-e] p')?.textContent).toBe('On May 1 it ends, and rule 1 applies again. The area lead can renew it before then.');
    expect(c.querySelector<HTMLElement>('.ex-track i')?.style.width).toBe('40%');
    expect(c.querySelector('.ex-props')?.textContent).toContain('RuleHBR-3001rule 1');
    expect(c.querySelector('.ex-props .pill.bad')?.textContent).toBe('No longer checks the line');
    expect(c.querySelectorAll('.ex-feed li')).toHaveLength(2);
  });

  test('withheld, it says why it is hidden and shows no safeguard, and with no steward no acts', () => {
    const { safeguard, acts, ...rest } = VIEW;
    expect([safeguard, acts]).not.toContain(undefined);
    const c = drawIn(<ExceptionView view={{ ...rest, why: null, withheld: 'Its details are read only to the scope.' }} />).container;
    expect(c.querySelector('[aria-labelledby=ex-w] p')?.textContent).toBe('Its details are read only to the scope.');
    expect(c.querySelector('[aria-labelledby=ex-g]')).toBeNull();
    expect(c.querySelector('.ex-acts')).toBeNull();
  });

  test('Renew writes the text with the new last day, and End now writes it revoked', async () => {
    const sent = wire(() => ({ results: [{ status: 'saved' }] }));
    const c = drawIn(<ExceptionView view={VIEW} />).container;
    fireEvent.change(c.querySelector('#ex-until')!, { target: { value: '2099-06-01' } });
    fireEvent.submit(c.querySelector('.ex-renew form')!);
    await settle();
    fireEvent.submit(c.querySelector('.ex-end form')!);
    await settle();
    expect(sent.filter((s) => s.method === 'POST')).toEqual([
      { url: '/api/v1/text/write', method: 'POST', body: { writes: [{ address: 'exceptions/3', text: TEXT.replace('ends: 2099-05-01', 'ends: 2099-06-01'), base: 'v7' }] } },
      { url: '/api/v1/text/write', method: 'POST', body: { writes: [{ address: 'exceptions/3', text: TEXT.replace('state: granted', 'state: revoked'), base: 'v7' }] } },
    ]);
  });

  test('a write the hub refuses shows its words', async () => {
    wire(() => ({ results: [{ status: 'refused', message: 'The exception changed since you read it.' }] }));
    const c = drawIn(<ExceptionView view={VIEW} />).container;
    fireEvent.submit(c.querySelector('.ex-end form')!);
    await settle();
    expect(c.querySelector('[role=alert]')?.textContent).toBe('The exception changed since you read it.');
  });

  test('a renewal adds an end day to text that had none', () => {
    expect(renewed('---\nline: HBR-3001\n---\n\nWhy.\n', '2099-06-01')).toBe('---\nends: 2099-06-01\nline: HBR-3001\n---\n\nWhy.\n');
    expect(revoked('---\nstate: granted\n---\n')).toBe('---\nstate: revoked\n---\n');
  });
});
