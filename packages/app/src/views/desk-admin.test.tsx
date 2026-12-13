import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { AdminAsk } from '../../../hub/src/desk/admin-asks.ts';
import { drawIn } from '../testing/frame.tsx';
import { DeskView } from './desk.tsx';

withDom();

const ask = (id: string, o: Partial<AdminAsk> = {}): AdminAsk => ({ id, tone: 'warn', title: `Title of ${id}`, detail: `Detail of ${id}.`, act: { label: 'People', href: '/admin/people' , page: 'people' }, result: 'Each token shows when it was last used', ...o });

const desk = (o: Partial<ViewOf<'desk'>> = {}): ViewOf<'desk'> => ({
  kind: 'desk',
  desk: { rows: [], mentioned: [], counts: { all: 0, approve: 0, answer: 0, do: 0, decide: 0, start: 0, check: 0 }, more: 0 },
  tab: 'needs',
  view: 'list',
  upkeep: [],
  ahead: [],
  stage: { empty: true, gone: false },
  told: [],
  floor: { working: [], stopped: [] },
  shipped: [],
  timeline: [],
  delivered: [],
  reader: 'u-1',
  snoozed: [],
  ...o,
});

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe('the Admin lane (VAN-5048 point 5)', () => {
  const asks = [ask('connectors', { tone: 'bad', act: { label: 'Connectors and drift', href: '/admin/connectors' , page: 'connectors' }, result: 'Each failed connector shows its error. Try it again or stop it' }), ask('tokens')];

  test('an admin has an Admin tab with its own count; anyone else has none', () => {
    const c = drawIn(<DeskView view={desk({ admin: asks })} />).container;
    expect(texts(c, '.ib-tabs a')).toContain('Admin2');
    expect(texts(drawIn(<DeskView view={desk()} />).container, '.ib-tabs a').some((t) => t.startsWith('Admin'))).toBe(false);
  });

  test('each ask has its act, and says what the act leads to before it runs', () => {
    const c = drawIn(<DeskView view={desk({ tab: 'admin', admin: asks })} />).container;
    const first = c.querySelector('.ib-adm .ib-batch')!;
    expect(first.className).toBe('ib-batch bad');
    expect(first.querySelector('.ib-res')?.textContent).toBe('Each failed connector shows its error. Try it again or stop it.');
    expect(first.querySelector('a.btn')?.getAttribute('href')).toBe('/admin/connectors');
    expect(texts(c, '.ib-adm .ib-bt')).toEqual(['Title of connectors', 'Title of tokens']);
    expect(c.querySelector('.ib-pane .dq-none')?.textContent).toBe('Each ask opens the room that fixes it. Only an admin sees these.');
  });

  test('every ask shows first among all asks, and an empty lane says nothing waits', () => {
    expect(drawIn(<DeskView view={desk({ admin: asks })} />).container.querySelector('.ib-list .ib-adm .dq-gn')?.getAttribute('href')).toContain('tab=admin');
    expect(drawIn(<DeskView view={desk({ tab: 'admin', admin: [] })} />).container.querySelector('.dq-none')?.textContent).toBe('Nothing waits on an admin.');
  });
});
