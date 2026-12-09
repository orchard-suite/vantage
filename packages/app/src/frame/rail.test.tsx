import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { defaultPrefs } from '../../../hub/src/prefs/model.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { prefAttrs } from '../app.tsx';
import { readerZoneOf } from '../lib/frame.ts';
import { Rail, railOf, TabBar } from './rail.tsx';
import { ViewingBanner } from './topbar.tsx';

withDom();
withWire();

describe('the rail', () => {
  test('a search lights Search, whatever place it is', () => {
    expect(railOf({ kind: 'other' }, true)).toBe('search');
    expect(railOf({ kind: 'home' }, true)).toBe('search');
  });

  test('each rail place lights its own button, and a page in a space lights none', () => {
    expect(railOf({ kind: 'home' }, false)).toBe('desk');
    expect(railOf({ kind: 'runs' }, false)).toBe('floor');
    expect(railOf({ kind: 'map' }, false)).toBe('map');
    expect(railOf({ kind: 'library' }, false)).toBe('library');
    expect(railOf({ kind: 'workspace', slug: 'harbor' }, false)).toBeUndefined();
    expect(railOf({ kind: 'account' }, false)).toBe('settings');
    expect(railOf({ kind: 'admin' }, false)).toBe('settings');
    expect(railOf({ kind: 'other' }, false, '/sprout')).toBe('sprout');
    expect(railOf({ kind: 'other' }, false, '/sprout/cnv_1')).toBe('sprout');
    expect(railOf({ kind: 'other' }, false, '/sprouts')).toBeUndefined();
  });

  test('a hidden place leaves the rail; one shown when badged waits for its count, which it then shows', () => {
    const at = (prefs: Partial<ReturnType<typeof defaultPrefs>>, badges = { desk: 0, floor: 0 }) => {
      const frame = testFrame({ shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), ...prefs }, badges } });
      return drawIn(<Rail frame={frame} on={undefined} panelOpen onPanel={() => undefined} onPalette={() => undefined} />, frame).container;
    };
    const places = (c: HTMLElement): string[] => [...c.querySelectorAll('[data-rail]')].map((e) => e.getAttribute('data-rail')!);
    expect(places(at({}))).toEqual(['desk', 'map', 'floor', 'sprout', 'library', 'search', 'settings']);
    expect(places(at({ 'rail.floor': 'hide', 'rail.library': 'hide' }))).toEqual(['desk', 'map', 'sprout', 'search', 'settings']);
    expect(places(at({ 'rail.floor': 'badged', 'rail.desk': 'badged' }))).toEqual(['map', 'sprout', 'library', 'search', 'settings']);
    const busy = at({ 'rail.floor': 'badged' }, { desk: 0, floor: 1 });
    expect(busy.querySelector('[data-rail=floor] .rb-badge')?.getAttribute('aria-label')).toBe('1 of your agents at work');
  });
});

describe("the reader's menu", () => {
  test('opens from their face to their settings, tokens, the look, sign out, and the release; the look saves to their account', async () => {
    const sent = wire();
    const frame = testFrame({ version: '9.9.9' });
    const c = drawIn(<Rail frame={frame} on={undefined} panelOpen onPanel={() => undefined} onPalette={() => undefined} />, frame).container;
    expect(c.querySelector('.me-pop')).toBeNull();
    fireEvent.click(c.querySelector('.me-menu > button')!);
    const menu = c.querySelector('.me-pop')!;
    const links = [...menu.querySelectorAll('a[role=menuitem]')].map((x) => x.getAttribute('href'));
    expect(links).toContain('/settings');
    expect(links).toContain('/settings/tokens');
    expect(links).toContain('/auth/logout');
    expect(links).not.toContain('/admin');
    expect(menu.querySelector('.release')?.textContent).toBe('Vantage 9.9.9');
    fireEvent.click([...menu.querySelectorAll('.theme-pick button')].find((b) => b.getAttribute('title') === 'Always dark')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/me/theme', method: 'PUT', body: { theme: 'dark' } });
    document.documentElement.removeAttribute('data-theme');
  });

  test('an admin also reaches Admin and view as', () => {
    const frame = testFrame({ user: { ...testFrame().user, admin: true } });
    const c = drawIn(<Rail frame={frame} on={undefined} panelOpen onPanel={() => undefined} onPalette={() => undefined} />, frame).container;
    fireEvent.click(c.querySelector('.me-menu > button')!);
    const links = [...c.querySelectorAll('.me-pop a[role=menuitem]')].map((x) => x.getAttribute('href'));
    expect(links).toContain('/admin');
    expect(links).toContain('/admin/access');
  });
});

describe("the reader's look and time", () => {
  test('the shell carries compact rows and key hints off; times read in the zone the reader picked', () => {
    const prefs = { ...defaultPrefs(), 'look.density': 'compact' as const, 'keys.hints': false, 'time.zone': 'Europe/Berlin' };
    const frame = testFrame({ shell: { ...testFrame().shell, prefs } });
    expect(prefAttrs(frame)).toEqual({ 'data-density': 'compact', 'data-keys': 'off' });
    expect(prefAttrs(testFrame())).toEqual({});
    expect(readerZoneOf(frame)).toBe('Europe/Berlin');
    expect(readerZoneOf(testFrame({ zone: 'America/Chicago' }))).toBe('America/Chicago');
    expect(readerZoneOf(testFrame({ shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), 'time.zone': 'device' } } }))).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });
});

describe('viewing as someone', () => {
  test('says whom, lets the admin switch to another, and exits', () => {
    const v = { id: 'u-2', name: 'Dana', email: 'dana@example.com', people: [{ id: 'u-2', name: 'Dana', email: 'dana@example.com' }, { id: 'u-3', name: 'Lee', email: null }] };
    const c = drawIn(<ViewingBanner v={v} />).container;
    expect(c.querySelector('.va-who')?.textContent).toBe('Viewing as Dana (dana@example.com). Read-only: nothing changes while you look.');
    expect((c.querySelector('#va-person') as HTMLSelectElement).value).toBe('u-2');
    expect(c.querySelector('form[action="/view-as/exit"] button')?.textContent).toBe('Exit');
  });
});

describe('the phone bar', () => {
  test('holds Desk, Map, Floor, Create, the Spaces sheet, and Search, with the Desk lit at home', () => {
    const asked: string[] = [];
    const { container, getByLabelText, getByText } = drawIn(<TabBar on="desk" inSpace={false} badges={{ desk: 3, floor: 0 }} onPanel={() => void asked.push('panel')} onCreate={() => void asked.push('create')} />);
    const bar = container.querySelector('nav.tabbar')!;
    expect([...bar.querySelectorAll('span:not(.rb-badge)')].map((s) => s.textContent)).toEqual(['Desk', 'Map', 'Floor', 'Spaces', 'Search']);
    expect(bar.querySelector('a[href="/map"]')).toBeTruthy();
    expect(bar.querySelector('a[href="/"]')?.getAttribute('aria-current')).toBe('page');
    expect(bar.querySelector('a[href="/search"]')).toBeTruthy();
    expect(bar.querySelector('.rb-badge')?.textContent).toBe('3');
    fireEvent.click(getByLabelText('Create'));
    fireEvent.click(getByText('Spaces'));
    expect(asked).toEqual(['create', 'panel']);
  });
});
