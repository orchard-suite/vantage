import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { RequestView } from './request.tsx';

withDom();
withWire();

describe("a space's front door", () => {
  // A slow machine outlasts the form's pause, so its look for what answers the words may be among the calls.
  const near = { pages: [], requests: [], jobs: [] };
  const filed = <T extends { readonly url: string }>(sent: readonly T[]): T[] => sent.filter((s) => s.url === '/api/v1/items');
  const v: ViewOf<'request'> = { kind: 'request', form: { asks: { address: 'harbor/requests', name: 'Harbor requests' }, workspace: 'harbor', scope: 'Harbor, a team', types: [
    { name: 'question', title: 'Question', hint: 'You want an answer.', asks: [] },
    { name: 'berth', title: 'A berth', asks: [{ name: 'boats', title: 'Boats', type: 'number' }, { name: 'dock', title: 'Dock', type: 'choice', choices: [{ value: 'north' }, { value: 'south' }] }] },
  ] } };

  test('files the type picked with the labels it asks and only those, then opens it', async () => {
    const sent = wire((url) => (url.endsWith('/answers') ? near : { key: 'REQ-4' }));
    const c = drawIn(<RequestView view={v} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('Ask Harbor requests');
    expect(c.querySelector('.phead')?.textContent).toContain('It goes to Harbor, a team.');
    fireEvent.change(c.querySelector('#rq-title')!, { target: { value: 'A berth for Friday' } });
    fireEvent.change(c.querySelector('#rq-body')!, { target: { value: 'Two boats.' } });
    expect([...c.querySelectorAll('.fl-pick b')].map((b) => b.textContent)).toEqual(['Question', 'A berth']);
    expect(c.querySelector('#rq-boats')).toBeNull();
    fireEvent.click(c.querySelector('input[value="berth"]')!);
    fireEvent.change(c.querySelector('#rq-boats')!, { target: { value: '2' } });
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(filed(sent)).toEqual([{ url: '/api/v1/items', method: 'PUT', body: { kind: 'harbor/requests', title: 'A berth for Friday', body: 'Two boats.', labels: { type: 'berth', boats: 2 } } }]);
    expect(location.pathname).toBe('/w/harbor/work/REQ-4');
  });

  test('opened with no space, it goes where the hub reads its words belong, until the asker picks another', async () => {
    const form = (slug: string, name: string) => ({ asks: { address: `${slug}/requests`, name: `${name} requests` }, workspace: slug, scope: null, types: [{ name: 'question', title: 'Question', asks: [] }] });
    let pick: object = { pick: { space: 'payments', name: 'Payments', kind: 'payments/requests', rule: 'topic', why: 'Payments looks after refunds.' } };
    const sent = wire((url) => (url.endsWith('/requests/route') ? pick : url.endsWith('/answers') ? near : url.endsWith('/requests/payments') ? form('payments', 'Payments') : url.endsWith('/requests/harbor') ? form('harbor', 'Harbor') : { key: 'HAR-1' }));
    const c = drawIn(<RequestView view={{ kind: 'request', places: [{ slug: 'harbor', name: 'Harbor', href: '/request/harbor' }, { slug: 'payments', name: 'Payments', href: '/request/payments' }] }} />).container;
    const until = async (so: () => boolean) => {
      while (!so()) await act(() => Bun.sleep(20));
    };
    const to = () => c.querySelector<HTMLSelectElement>('#rq-where')!;
    fireEvent.change(c.querySelector('#rq-title')!, { target: { value: 'A refund for a lamp' } });
    await until(() => to().value === 'payments');
    expect(c.querySelector('#rq-where-why')?.textContent).toBe('Payments looks after refunds.');
    // New words move the pick; with no space that fits, it says whom to ask.
    pick = { ask: { who: 'ada@example.com', why: 'Nothing you wrote names a team.' } };
    fireEvent.change(c.querySelector('#rq-title')!, { target: { value: 'A berth' } });
    await until(() => to().value === '');
    expect([to().value, c.querySelector('#rq-where-why')?.textContent]).toEqual(['', expect.stringContaining('Nothing you wrote names a team. Ask ')]);
    fireEvent.change(to(), { target: { value: 'harbor' } });
    await settle();
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(filed(sent).at(-1)).toMatchObject({ body: { kind: 'harbor/requests', title: 'A berth', labels: { type: 'question' } } });
    expect(location.pathname).toBe('/w/harbor/work/HAR-1');
  });
});
