import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MapBox } from '../../../hub/src/web/hub-map-shape.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { HubView } from './hub.tsx';

withDom();
withWire();

const box = (o: Partial<MapBox> & Pick<MapBox, 'id' | 'col' | 'title'>): MapBox => ({ n: '1', small: 'small', tone: 'ok', status: 'fine', lead: `${o.title} lead.`, lines: [], rooms: [], ...o });

const view = (o: Partial<ViewOf<'hub'>> = {}): ViewOf<'hub'> => ({
  kind: 'hub',
  at: '2026-12-10T20:00:00.000Z',
  headline: [{ text: 'The hub answers.' }, { text: ' ' }, { text: '1 connector', box: 'connectors', tone: 'bad' }, { text: ' has failed.' }],
  boxes: [
    box({ id: 'connectors', col: 'in', title: 'Connectors', tone: 'bad', issue: { link: '1 connector', rest: ' has failed', detail: 'Shop board stopped.', act: { label: 'Connectors and drift', href: '/admin/connectors' , page: 'connectors' }, result: 'Each failed connector opens' }, lines: [{ text: 'jira: Shop board, into Harbor', note: 'Failed today', tone: 'bad' }], rooms: [{ label: 'Connectors and drift', href: '/admin/connectors' , page: 'connectors' }] }),
    box({ id: 'people', col: 'in', title: 'People', rooms: [{ label: 'People', href: '/admin/people' , page: 'people' }] }),
    box({ id: 'workers', col: 'hub', title: 'Workers' }),
    box({ id: 'jobs', col: 'out', title: 'Jobs' }),
    box({ id: 'budgets', col: 'band', title: 'Budgets' }),
  ],
  wires: [{ from: 'connectors', to: 'workers', weight: 4, says: '4 changes read in today' }],
  needs: [{ id: 'connectors', result: 'Each failed connector opens', tone: 'bad', title: '1 connector has failed', detail: 'Shop board stopped.', act: { label: 'Connectors and drift', href: '/admin/connectors' , page: 'connectors' } }],
  changes: [{ at: '2026-12-10T19:00:00.000Z', when: '1h ago', who: 'user@example.com', what: 'archived', target: 'Harbor', undo: { label: 'Restore it', method: 'POST', url: '/api/v1/admin/workspaces/harbor/restore', puts: 'Harbor comes back as it was.' } }],
  apart: 'Apart: 3 acts by connectors, jobs, and the hub this week.',
  head: [{ label: 'Hub settings', href: '/admin/settings' , page: 'hub' }],
  ...o,
});

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

describe('the Control room', () => {
  test('opens on the worst box, with its lines and its rooms in the drawer', () => {
    const c = drawIn(<HubView view={view()} />).container;
    expect(texts(c, '.hb-col > .hb-lbl, .hb-band > .hb-lbl')).toEqual(['What comes in', 'What the hub does', 'What goes out', 'Who runs it']);
    expect(c.querySelector('.hb-node[aria-pressed=true] b')?.textContent).toBe('Connectors');
    const drawer = c.querySelector('#hb-drawer')!;
    expect(drawer.querySelector('h2')?.textContent).toBe('Connectors');
    expect(texts(drawer, '.hb-lines li > span')).toEqual(['jira: Shop board, into Harbor']);
    expect(drawer.querySelector('.hb-rooms a')?.getAttribute('href')).toBe('/admin/connectors');
  });

  test('a box, or a number in the headline, opens its drawer', () => {
    const c = drawIn(<HubView view={view()} />).container;
    fireEvent.click(c.querySelector('.hb-node[data-box=people]')!);
    expect(c.querySelector('#hb-drawer h2')?.textContent).toBe('People');
    fireEvent.click(c.querySelector('.hb-say a.bad')!);
    expect(c.querySelector('#hb-drawer h2')?.textContent).toBe('Connectors');
  });

  test('Needs an admin links its fix; a change by people restores what it archived', async () => {
    const sent = wire();
    const c = drawIn(<HubView view={view()} />).container;
    expect(c.querySelector('.hb-needs li a')?.getAttribute('href')).toBe('/admin/connectors');
    expect(texts(c, '.hb-trail li > span')[0]).toBe('user@example.com archived Harbor');
    const confirm = window.confirm;
    window.confirm = () => true;
    fireEvent.click([...c.querySelectorAll('.hb-trail button')].find((b) => b.textContent === 'Restore it')!);
    await settle();
    window.confirm = confirm;
    expect(sent[0]).toMatchObject({ url: '/api/v1/admin/workspaces/harbor/restore', method: 'POST' });
  });

  test('a map with no rooms in its head draws none', () => {
    expect(drawIn(<HubView view={view({ head: [] })} />).container.querySelector('.hb-head-rooms')).toBeNull();
    expect(drawIn(<HubView view={view()} />).container.querySelector('.hb-head-rooms a')?.getAttribute('href')).toBe('/admin/settings');
  });
});
