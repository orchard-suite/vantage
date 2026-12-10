import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ConnectorsModel } from '../../../hub/src/web/connectors-room.ts';
import type { FlowLine } from '../../../hub/src/web/admin-flows.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminConnectors } from './admin-connectors.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());
const tabs = (on: ConnectorsModel['tab']): ConnectorsModel['tabs'] => (['connectors', 'drift', 'publications'] as const).map((id) => ({ id, label: id, href: `/admin/connectors?tab=${id}`, current: id === on }));
const view = (m: Omit<ConnectorsModel, 'tabs' | 'sum'>): ViewOf<'admin-connectors'> => ({ kind: 'admin-connectors', tabs: tabs(m.tab), sum: '2 connectors read in, 1 read fine last time, 1 failed. 1 publication sends out.', ...m });
const flow = (o: Partial<FlowLine> = {}): FlowLine => ({ id: 'board', name: 'Shop board', system: 'jira', what: 'jira', lines: [], last: { failed: true, text: 'Failed 2 hours ago' }, tail: 'Signs in as client-1.', settings: [], pill: { text: 'Approved', tone: 'ok' }, acts: [], ...o });

describe('the Connectors and drift room', () => {
  test('squares by kind with a key; the open one says since when it failed, opens what failed, and reads now', async () => {
    const sent = wire();
    const v = view({
      tab: 'connectors',
      connectors: {
        groups: [
          { kind: 'github', label: 'Github', squares: [{ id: 'forge', name: 'Forge', tone: 'ok', title: 'Forge, into Harbor: read', href: '/admin/connectors?open=forge', current: false }] },
          { kind: 'jira', label: 'Jira', squares: [{ id: 'board', name: 'Shop board', tone: 'bad', title: 'Shop board, into Harbor: failed', href: '/admin/connectors?open=board', current: true }] },
        ],
        key: [{ tone: 'ok', label: 'Read', n: 1 }, { tone: 'bad', label: 'Failed', n: 1 }],
        open: {
          flow: flow(),
          failing: 'Its reads have failed since 2026-12-09, 1 day ago, so nothing new from it has reached Harbor since then.',
          reads: [
            { id: 'r4', at: '2026-12-10T09:00:00Z', ok: false, line: 'The read failed', error: 'jira answered 401', warnings: [] },
            { id: 'r2', at: '2026-12-08T09:00:00Z', ok: true, line: 'Read 3 things and 1 link', warnings: [] },
          ],
          failedRead: 'r4',
          readNow: '/api/v1/workspaces/harbor/connectors/board/run',
          stop: '/api/v1/admin/connectors/board/stop',
        },
        waiting: [],
      },
    });
    const c = drawIn(<AdminConnectors view={v} />).container;
    expect(texts(c, '.cn-kind')).toEqual(['Github 1', 'Jira 1']);
    expect(c.querySelector('a.cn-sq.bad')?.getAttribute('aria-current')).toBe('true');
    expect(texts(c, '.cn-key span')).toEqual(['Read 1', 'Failed 1']);
    expect(c.querySelector('.cn-failing')?.textContent).toContain('nothing new from it has reached Harbor');
    expect([...c.querySelectorAll('.cn-acts a, .cn-acts button')].map((b) => b.textContent)).toEqual(['Open what failed', 'Read now', 'Stop']);
    expect(c.querySelector('.cn-acts a')?.getAttribute('href')).toBe('#read-r4');
    expect((c.querySelector('#read-r4') as HTMLDetailsElement).open).toBe(true);
    expect(c.querySelector('#read-r4 .cn-err')?.textContent).toBe('jira answered 401');
    fireEvent.click([...c.querySelectorAll('.cn-acts button')].find((b) => b.textContent === 'Read now')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({ method: 'POST', url: '/api/v1/workspaces/harbor/connectors/board/run' });
  });

  test('drift lists the documents and the catalog links; publications sit on their own tab', () => {
    const d = drawIn(<AdminConnectors view={view({ tab: 'drift', drift: { docs: [{ name: 'Port map', href: '/w/harbor/port-map', workspace: 'harbor', line: '2 boxes nothing real backs', at: '2026-12-10T09:00:00Z' }], catalog: [{ name: 'Inventory to the catalog', text: 'Off: the hub pushes nothing', tone: '' }] } })} />).container;
    expect(d.querySelector('.cn-drift a')?.getAttribute('href')).toBe('/w/harbor/port-map');
    expect(texts(d, '.cn-cat dt')).toEqual(['Inventory to the catalog']);
    const p = drawIn(<AdminConnectors view={view({ tab: 'publications', publications: { lines: [flow({ id: 'p1', name: 'Wiki', system: 'confluence', last: { failed: false, text: 'Sent today' } })], note: 'Publications send pictures out.' } })} />).container;
    expect(texts(p, '.flow b')).toEqual(['Wiki']);
  });
});
