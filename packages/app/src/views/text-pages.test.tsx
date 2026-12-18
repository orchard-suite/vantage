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
  const v: ViewOf<'request'> = { kind: 'request', asks: { address: 'harbor/requests', name: 'Harbor requests' }, workspace: 'harbor', scope: 'Harbor, a team' };

  test('files the request through the put verb, then opens it', async () => {
    const sent = wire(() => ({ key: 'REQ-4' }));
    const c = drawIn(<RequestView view={v} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('Ask Harbor requests');
    // The words that explain the page open from the help button on its title.
    expect(c.querySelector('.phead .help-pop')).toBeNull();
    fireEvent.click(c.querySelector('.phead .help-b')!);
    expect(c.querySelector('.phead .help-pop')?.textContent).toContain('It goes to Harbor, a team. They will pick an owner');
    fireEvent.change(c.querySelector('#rq-title')!, { target: { value: 'A berth for Friday' } });
    fireEvent.change(c.querySelector('#rq-body')!, { target: { value: 'Two boats.' } });
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/items', method: 'PUT', body: { kind: 'harbor/requests', title: 'A berth for Friday', body: 'Two boats.' } }]);
    expect(location.pathname).toBe('/w/harbor/work/REQ-4');
  });

});

