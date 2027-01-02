import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { HubSettings } from '../../../hub/src/hub-settings.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { AdminHub } from './admin-hub-settings.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => (e.textContent ?? '').trim());
const button = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement;

const settings: HubSettings = { approvals: { connectors: false, publications: false }, keeping: { versions: 50, purge_grace_days: 30 }, listeners: { on: true } };

const view = (tab: ViewOf<'admin-hub'>['tab']): ViewOf<'admin-hub'> => ({
  kind: 'admin-hub',
  tab,
  tabs: [{ label: 'Approvals and limits', href: '/admin/settings', current: tab === 'policy' }],
  policy: { settings, deployment: settings, follows: [], url: '/api/v1/admin/hub-settings' },
  favorites: { pinned: [{ workspace: 'harbor', at: 1 }], hideable: false },
  targets: [
    { slug: 'harbor', name: 'Harbor' },
    { slug: 'dock', name: 'Dock' },
  ],
  notices: { only: null },
  reports: { places: [] },
  defaults: [{ name: 'start.page', label: 'What opening the hub shows', choices: [{ value: 'today', label: 'Today' }, { value: 'inbox', label: 'Inbox' }], set: null, fallback: 'Today' }],
  writing: { warn: true, limits: { title: 65, opening: 160, line: 25 }, sections: { why: 'Why', out: 'Not in this', agent: 'For the agent' }, plain: {}, rules: [], examples: [] },
  custom: false,
  empty: {},
  rules: [['Guest links', 'Allowed']],
});

describe('the Hub settings room', () => {
  test('a change to approvals shows who it touches, and saves only once the admin says so', async () => {
    const sent = wire((url) => (url.endsWith('/hub-settings') ? { touches: [{ what: 'Connectors', line: '1 connector no admin approved stop sending until one does: Inbound.' }], changed: ['CONNECTOR_APPROVAL'] } : {}));
    const c = drawIn(<AdminHub view={view('policy')} />).container;
    expect(texts(c, '.rules dt')).toEqual(['Guest links']);
    fireEvent.click(c.querySelector('[aria-label="Connectors wait for an admin"]')!);
    fireEvent.click(button(c, 'Review and save'));
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/admin/hub-settings', method: 'PUT', body: { settings: { ...settings, approvals: { connectors: true, publications: false } }, dry: true } }]);
    expect(texts(c, '.hs-touch li')).toEqual(['Connectors 1 connector no admin approved stop sending until one does: Inbound.']);
    fireEvent.click(button(c.querySelector('.hs-touch')!, 'Save'));
    await settle();
    expect(sent.at(-1)).toMatchObject({ method: 'PUT', body: { settings: { approvals: { connectors: true } } } });
    expect((sent.at(-1)!.body as Record<string, unknown>)['dry']).toBeUndefined();
  });

});
