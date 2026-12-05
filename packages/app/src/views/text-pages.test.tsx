import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FlatRow } from '../../../hub/src/web/item-row.ts';
import { drawIn } from '../testing/frame.tsx';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { TextPageView } from './text-page.tsx';
import { QueryView } from './query.tsx';
import { RequestView } from './request.tsx';
import { PlanView } from './plan.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe('a text page', () => {
  test('a status edition: its address, its facts, its words, and the editions before it', () => {
    const v: ViewOf<'text'> = { kind: 'text', ref: 'status/harbor', title: 'Status', facts: [{ label: 'health', value: 'at risk' }], body: { html: '<p>Two late.</p>' }, editions: ['status/harbor@1  published 2026-12-01'] };
    const c = drawIn(<TextPageView view={v} />).container;
    expect([c.querySelector('.ref')?.textContent, c.querySelector('h1')?.textContent]).toEqual(['status/harbor', 'Status']);
    expect(texts(c, '.dec-meta > div')).toEqual(['healthat risk']);
    expect(c.querySelector('article.dec-body')?.innerHTML).toBe('<p>Two late.</p>');
    expect(texts(c, '.dec-links code')).toEqual(['status/harbor@1  published 2026-12-01']);
  });

  test("a program's part: the way back to the whole, and no editions", () => {
    const v: ViewOf<'text'> = { kind: 'text', ref: 'program/harbor#late', title: 'Overdue and aging', facts: [], back: { href: '/program/harbor', text: 'Back to the whole program' }, body: { html: '<p>HBR-2</p>' }, editions: [] };
    const c = drawIn(<TextPageView view={v} />).container;
    expect(c.querySelector('p > a')?.getAttribute('href')).toBe('/program/harbor');
    expect([c.querySelector('.dec-meta'), c.querySelector('.dec-links')]).toEqual([null, null]);
  });
});

const ROW: FlatRow = { key: 'HBR-2', url: '/w/harbor/work/HBR-2', title: 'Chart the bay', cls: 'in-progress', workspace: 'harbor', owner: 'user@example.com', agent: { name: 'charter', now: true }, due: { tone: 'bad', text: 'Overdue', date: '2026-12-01' }, updated: { at: '2026-12-02T10:00:00Z', day: 'Dec 2' } };

function query(o: Partial<ViewOf<'query'>> = {}): ViewOf<'query'> {
  return { kind: 'query', slug: 'bay-work', name: 'Bay work', text: 'kind: HBR', total: 1, look: 'list', page: 1, pages: 1, rows: [ROW], mount: { kind: '', title: 'Bay work', look: 'lanes', query: { query: 'saved: bay-work', title: 'Bay work' }, memory: 'vantage.roadmap.look.query.bay-work', pick: false, fixed: false }, ...o };
}

describe('a saved query', () => {
  test('as a list: who owns it, its text, and each row with why it is there', () => {
    const c = drawIn(<QueryView view={query({ owner: 'someone@example.com', board: '/w/harbor?tab=work&kind=HBR' })} />).container;
    expect(c.querySelector('.lib-head span')?.textContent).toBe('By someone · 1 item');
    expect(c.querySelector('a.btn')?.getAttribute('href')).toBe('/w/harbor?tab=work&kind=HBR');
    expect(c.querySelector('[aria-pressed="true"]')?.textContent).toBe('List');
    const row = c.querySelector('a.ib-row')!;
    expect(row.getAttribute('href')).toBe('/w/harbor/work/HBR-2');
    expect(row.querySelector('.ib-why')?.textContent).toBe('HBR-2harbor · owner A User · charter is working on it now');
    expect(row.querySelector('.pill.bad')?.textContent).toBe('Overdue');
  });

  test('pages a long list, and says when nothing matches', () => {
    const c = drawIn(<QueryView view={query({ page: 2, pages: 3 })} />).container;
    expect(texts(c, 'nav[aria-label="Pages"] .chip')).toEqual(['Earlier', 'Page 2 of 3', 'Later']);
    c.remove();
    expect(drawIn(<QueryView view={query({ rows: [], total: 0 })} />).container.querySelector('p.none-here:last-child')?.textContent).toBe('No item you may see matches it.');
  });
});

describe("a space's front door", () => {
  const v: ViewOf<'request'> = { kind: 'request', asks: { prefix: 'REQ', name: 'Harbor requests' }, workspace: 'harbor', scope: 'Harbor, a team' };

  test('files the request through the put verb, then opens it', async () => {
    const sent = wire(() => ({ key: 'REQ-4' }));
    const c = drawIn(<RequestView view={v} />).container;
    expect(c.querySelector('h1')?.textContent).toBe('Ask Harbor requests');
    expect(c.querySelector('.hello p')?.textContent).toContain('It goes to Harbor, a team. They will pick an owner');
    fireEvent.change(c.querySelector('#rq-title')!, { target: { value: 'A berth for Friday' } });
    fireEvent.change(c.querySelector('#rq-body')!, { target: { value: 'Two boats.' } });
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/items', method: 'PUT', body: { kind: 'REQ', title: 'A berth for Friday', body: 'Two boats.' } }]);
    expect(location.pathname).toBe('/w/harbor/work/REQ-4');
  });

  test("a refusal shows in the hub's words", async () => {
    wire(() => new Reply(403, { error: 'forbidden', details: { say: 'Ask a member of Harbor.' } }));
    const c = drawIn(<RequestView view={v} />).container;
    fireEvent.submit(c.querySelector('form')!);
    await settle();
    expect(c.querySelector('[role=alert]')?.textContent).toBe('Ask a member of Harbor.');
  });
});

describe("an item's plan", () => {
  test('mounts the roadmap over the item and below it, with the way back and up', async () => {
    const mounted: unknown[] = [];
    const w = window as unknown as { vantageRoadmap?: { mount: (el: Element, o: unknown) => () => void } };
    w.vantageRoadmap = { mount: (_el, o) => (mounted.push(o), () => undefined) };
    const v: ViewOf<'plan'> = { kind: 'plan', key: 'HBR-2', title: 'Chart the bay', self: '/w/harbor/work/HBR-2', up: { key: 'HBR-1', href: '/w/harbor/work/HBR-1/plan' }, mount: { kind: '', title: 'HBR-2 Chart the bay', look: 'path', query: { query: 'under: HBR-2', title: 'HBR-2 Chart the bay' }, memory: 'vantage.roadmap.look.work.harbor.all', pick: false, fixed: false } };
    const { container, unmount } = drawIn(<PlanView view={v} />);
    expect([...container.querySelectorAll('.ws-meta a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Back to HBR-2', '/w/harbor/work/HBR-2'],
      ["Up to HBR-1's plan", '/w/harbor/work/HBR-1/plan'],
    ]);
    await settle();
    expect(mounted).toEqual([{ ...v.mount, csrf: 'token' }]);
    unmount();
    delete w.vantageRoadmap;
  });
});
