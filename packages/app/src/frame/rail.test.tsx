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

/** Stands in for Sprout's button, which the dock's own tests hold. */
const SPROUT = (
  <a className="rb" href="/sprout" data-rail="sprout">
    <span className="lbl">Sprout</span>
  </a>
);

describe('the rail', () => {
  test('a search lights Search, whatever place it is', () => {
    expect(railOf({ kind: 'other' }, true)).toBe('search');
    expect(railOf({ kind: 'home' }, true)).toBe('search');
  });

  test('each rail place lights its own button, and a page in a space lights none', () => {
    expect(railOf({ kind: 'home' }, false)).toBe('today');
    expect(railOf({ kind: 'inbox' }, false)).toBe('inbox');
    expect(railOf({ kind: 'work' }, false)).toBe('mine');
    expect(railOf({ kind: 'goals' }, false)).toBe('goals');
    expect(railOf({ kind: 'map' }, false)).toBe('orchestrate');
    expect(railOf({ kind: 'runs' }, false)).toBe('agents');
    expect(railOf({ kind: 'library' }, false)).toBe('library');
    expect(railOf({ kind: 'workspace', slug: 'harbor' }, false)).toBeUndefined();
    expect(railOf({ kind: 'account' }, false)).toBe('settings');
    expect(railOf({ kind: 'hub' }, false)).toBe('hub');
    expect(railOf({ kind: 'admin' }, false)).toBe('hub');
    expect(railOf({ kind: 'other' }, false, '/sprout')).toBe('sprout');
    expect(railOf({ kind: 'other' }, false, '/sprout/cnv_1')).toBe('sprout');
    expect(railOf({ kind: 'other' }, false, '/sprouts')).toBeUndefined();
  });

  test('a hidden place leaves the rail; one shown when badged waits for its count, which it then shows', () => {
    const at = (prefs: Partial<ReturnType<typeof defaultPrefs>>, badges = { inbox: 0, agents: 0 }) => {
      const frame = testFrame({ shell: { ...testFrame().shell, prefs: { ...defaultPrefs(), ...prefs }, badges } });
      return drawIn(<Rail frame={frame} on={undefined} sprout={SPROUT} />, frame).container;
    };
    const places = (c: HTMLElement): string[] => [...c.querySelectorAll('[data-rail]')].map((e) => e.getAttribute('data-rail')!);
    expect(places(at({}))).toEqual(['today', 'inbox', 'mine', 'goals', 'orchestrate', 'agents', 'library', 'sprout', 'settings']);
    expect([...at({}).querySelectorAll('.lbl')].map((e) => e.textContent)).toEqual(['Today', 'Inbox', 'My work', 'Goals', 'Orchestrate', 'Agents', 'Library', 'Sprout']);
    expect(places(at({ 'rail.agents': 'hide', 'rail.library': 'hide' }))).toEqual(['today', 'inbox', 'mine', 'goals', 'orchestrate', 'sprout', 'settings']);
    expect(places(at({ 'rail.agents': 'badged', 'rail.inbox': 'badged' }))).toEqual(['today', 'mine', 'goals', 'orchestrate', 'library', 'sprout', 'settings']);
    const busy = at({ 'rail.agents': 'badged' }, { inbox: 4, agents: 1 });
    expect(busy.querySelector('[data-rail=agents] .rb-badge')?.getAttribute('aria-label')).toBe('1 of your agents at work');
    expect(busy.querySelector('[data-rail=inbox] .rb-badge')?.getAttribute('aria-label')).toBe('4 wait on you');
  });

  test('Hub sits after Sprout for an admin or an org reader, and for nobody else', () => {
    const places = (hub: boolean): string[] => {
      const frame = testFrame({ user: { ...testFrame().user, hub } });
      return [...drawIn(<Rail frame={frame} on={undefined} sprout={SPROUT} />, frame).container.querySelectorAll('[data-rail]')].map((e) => e.getAttribute('data-rail')!);
    };
    expect(places(true)).toEqual(['today', 'inbox', 'mine', 'goals', 'orchestrate', 'agents', 'library', 'sprout', 'hub', 'settings']);
    expect(places(false)).not.toContain('hub');
  });
});

describe("the reader's menu", () => {
  test('opens from their face to their settings, tokens, the look, sign out, and the release; the look saves to their account', async () => {
    const sent = wire();
    const frame = testFrame({ version: '9.9.9' });
    const c = drawIn(<Rail frame={frame} on={undefined} sprout={SPROUT} />, frame).container;
    expect(c.querySelector('.me-pop')).toBeNull();
    fireEvent.click(c.querySelector('.me-menu > button')!);
    const menu = c.querySelector('.me-pop')!;
    const links = [...menu.querySelectorAll('a[role=menuitem]')].map((x) => x.getAttribute('href'));
    expect(links).toContain('/settings');
    expect(links).toContain('/settings/tokens');
    expect(links).toContain('/auth/logout');
    expect(links).not.toContain('/hub');
    expect(menu.querySelector('.release')?.textContent).toBe('Vantage 9.9.9');
    fireEvent.click([...menu.querySelectorAll('.theme-pick button')].find((b) => b.getAttribute('title') === 'Always dark')!);
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/me/theme', method: 'PUT', body: { theme: 'dark' } });
    document.documentElement.removeAttribute('data-theme');
  });

  test('an admin also reaches the Control room and view as', () => {
    const frame = testFrame({ user: { ...testFrame().user, admin: true, hub: true } });
    const c = drawIn(<Rail frame={frame} on={undefined} sprout={SPROUT} />, frame).container;
    fireEvent.click(c.querySelector('.me-menu > button')!);
    const links = [...c.querySelectorAll('.me-pop a[role=menuitem]')].map((x) => x.getAttribute('href'));
    expect(links).toContain('/hub');
    expect(links).toContain('/admin/organization?tab=access');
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
  test('holds Today, Inbox, My work, Goals, Programs, Sprout, and More, the same on every page', () => {
    const { container } = drawIn(<TabBar on="today" badges={{ inbox: 3, agents: 0 }} sprout={SPROUT} hub={false} creates onPanel={() => undefined} onCreate={() => undefined} />);
    const bar = container.querySelector('nav.tabbar')!;
    expect([...bar.querySelectorAll(':scope > a > span:not(.rb-badge), :scope > a > .lbl, .tb-more > button > span:not(.rb-badge)')].map((s) => s.textContent)).toEqual(['Today', 'Inbox', 'My work', 'Goals', 'Orchestrate', 'Sprout', 'More']);
    expect(bar.querySelector('a[href="/"]')?.getAttribute('aria-current')).toBe('page');
    expect(bar.querySelector('a[href="/inbox"] .rb-badge')?.textContent).toBe('3');
  });

  test('More opens Agents, Library, and Settings, then the Spaces sheet and New, and is lit on its own places', () => {
    const asked: string[] = [];
    const { container, getByText } = drawIn(<TabBar on="library" badges={{ inbox: 0, agents: 2 }} sprout={SPROUT} hub={false} creates onPanel={() => void asked.push('panel')} onCreate={() => void asked.push('create')} />);
    const more = container.querySelector('.tb-more > button')!;
    expect(more.getAttribute('aria-current')).toBe('page');
    expect(more.querySelector('.rb-badge')?.textContent).toBe('2');
    fireEvent.click(more);
    const sheet = container.querySelector('.tb-sheet')!;
    expect([...sheet.querySelectorAll('[role=menuitem]')].map((e) => e.textContent)).toEqual(['Agents2', 'Library', 'Settings', 'Spaces', 'New']);
    expect(sheet.querySelector('a[href="/library"]')?.getAttribute('aria-current')).toBe('page');
    fireEvent.click(getByText('Spaces'));
    expect(container.querySelector('.tb-sheet')).toBeNull();
    fireEvent.click(more);
    fireEvent.click(getByText('New'));
    expect(asked).toEqual(['panel', 'create']);
    const today = drawIn(<TabBar on="today" badges={{ inbox: 0, agents: 0 }} sprout={SPROUT} hub={false} creates={false} onPanel={() => undefined} onCreate={() => undefined} />).container;
    expect(today.querySelector('.tb-more > button')?.getAttribute('aria-current')).toBeNull();
  });
  test("More holds Hub on a phone for those who open it, and is lit in the Control room and its rooms", () => {
    const { container } = drawIn(<TabBar on="hub" badges={{ inbox: 0, agents: 0 }} sprout={SPROUT} hub creates={false} onPanel={() => undefined} onCreate={() => undefined} />);
    const more = container.querySelector('.tb-more > button')!;
    expect(more.getAttribute('aria-current')).toBe('page');
    fireEvent.click(more);
    expect([...container.querySelectorAll('.tb-sheet [role=menuitem]')].map((e) => e.textContent)).toEqual(['Agents', 'Library', 'Hub', 'Settings', 'Spaces']);
    expect(container.querySelector('.tb-sheet a[href="/hub"]')?.getAttribute('aria-current')).toBe('page');
  });
});
