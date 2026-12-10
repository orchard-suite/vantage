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

const settings: HubSettings = { approvals: { connectors: false, publications: false }, keeping: { versions: 50, purge_grace_days: 30 }, sprout: { turn_usd: 2, turn_steps: 40, background_usd: 20, background_steps: 400 } };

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
  defaults: [{ name: 'start.page', label: 'What opening the hub shows', choices: [{ value: 'today', label: 'Today' }, { value: 'mine', label: 'My work' }], set: null, fallback: 'Today' }],
  writing: { warn: true, limits: { title: 65, opening: 160, line: 25 }, sections: { why: 'Why', out: 'Not in this', agent: 'For the agent' }, rules: [], examples: [] },
  custom: false,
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

  test('pins a workspace, moves it, lets people hide pins, and saves the whole setting', async () => {
    const sent = wire();
    const c = drawIn(<AdminHub view={view('pins')} />).container;
    fireEvent.click(button(c, 'Pin a workspace'));
    const pins = c.querySelectorAll('.fav-pin');
    expect(pins).toHaveLength(2);
    fireEvent.change(pins[1]!.querySelector('select')!, { target: { value: 'dock' } });
    fireEvent.change(pins[1]!.querySelector('input')!, { target: { value: '0' } });
    fireEvent.click(c.querySelector('.fav-hide input')!);
    fireEvent.click(button(pins[0]!, 'Remove'));
    fireEvent.submit(c.querySelector('.fav-form')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/favorites', method: 'PUT', body: { pinned: [{ workspace: 'dock', at: 0 }], hideable: true } });
  });

  test('notices reach only the people named, and a default for everyone is set and taken back', async () => {
    const sent = wire();
    const n = drawIn(<AdminHub view={view('notices')} />).container;
    fireEvent.click(n.querySelectorAll('.hs-reach input')[1]!);
    fireEvent.change(n.querySelector('[aria-label="Addresses, one a line"]')!, { target: { value: 'ada@example.com\nbob@example.com' } });
    fireEvent.click(button(n, 'Save'));
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/admin/notices', method: 'PUT', body: { only: ['ada@example.com', 'bob@example.com'] } });

    const d = drawIn(<AdminHub view={view('defaults')} />).container;
    const pick = d.querySelector('[aria-label="What opening the hub shows"]') as HTMLSelectElement;
    expect(texts(d, 'option')[0]).toBe("The hub's default: Today");
    fireEvent.change(pick, { target: { value: '1' } });
    await settle();
    expect(sent.find((s) => s.url === '/api/v1/admin/prefs')).toEqual({ url: '/api/v1/admin/prefs', method: 'PUT', body: { 'start.page': 'mine' } });
  });
});
