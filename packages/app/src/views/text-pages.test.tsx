import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FlatRow } from '../../../hub/src/web/item-row.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { RequestView } from './request.tsx';

withDom();
withWire();

const ROW: FlatRow = { key: 'HBR-2', url: '/w/harbor/work/HBR-2', title: 'Chart the bay', cls: 'in-progress', look: 'building', workspace: 'harbor', owner: 'user@example.com', agent: { name: 'charter', now: true }, due: { tone: 'bad', text: 'Overdue', date: '2026-12-01' }, updated: { at: '2026-12-02T10:00:00Z', day: 'Dec 2' } };

function query(o: Partial<ViewOf<'query'>> = {}): ViewOf<'query'> {
  return { kind: 'query', slug: 'bay-work', name: 'Bay work', text: 'kind: HBR', total: 1, look: 'list', page: 1, pages: 1, rows: [ROW], mount: { kind: '', title: 'Bay work', look: 'lanes', query: { query: 'saved: bay-work', title: 'Bay work' }, pick: false }, ...o };
}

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

