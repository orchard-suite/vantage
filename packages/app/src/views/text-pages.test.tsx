import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { RequestView } from './request.tsx';

withDom();
withWire();

describe("a space's front door", () => {
  const v: ViewOf<'request'> = { kind: 'request', asks: { address: 'harbor/requests', name: 'Harbor requests' }, workspace: 'harbor', scope: 'Harbor, a team', types: [
    { name: 'question', title: 'Question', hint: 'You want an answer.', asks: [] },
    { name: 'berth', title: 'A berth', asks: [{ name: 'boats', title: 'Boats', type: 'number' }, { name: 'dock', title: 'Dock', type: 'choice', choices: [{ value: 'north' }, { value: 'south' }] }] },
  ] };

  test('files the type picked with the labels it asks and only those, then opens it', async () => {
    const sent = wire(() => ({ key: 'REQ-4' }));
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
    expect(sent).toEqual([{ url: '/api/v1/items', method: 'PUT', body: { kind: 'harbor/requests', title: 'A berth for Friday', body: 'Two boats.', labels: { type: 'berth', boats: 2 } } }]);
    expect(location.pathname).toBe('/w/harbor/work/REQ-4');
  });

});

