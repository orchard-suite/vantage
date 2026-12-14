import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { defaultPrefs, PREF_NAMES, type PrefName, type Prefs } from '../../../hub/src/prefs/model.ts';
import type { PrefSource } from '../../../hub/src/prefs/repo.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { PrefsView } from './prefs.tsx';

withDom();
withWire();

const sources = Object.fromEntries(PREF_NAMES.map((n) => [n, 'default'])) as Record<PrefName, PrefSource>;
const view = (prefs: Partial<Prefs> = {}, o: Partial<ViewOf<'prefs'>> = {}): ViewOf<'prefs'> => ({
  kind: 'prefs',
  tier: 'you',
  admin: false,
  api: '/api/v1/me/prefs',
  prefs: { ...defaultPrefs(), ...prefs },
  sources,
  hubZone: 'UTC',
  zones: ['UTC'],
  theme: 'system',
  spaces: [
    { slug: 'harbor', name: 'Harbor' },
    { slug: 'lighthouse', name: 'Lighthouse' },
  ],
  sample: [],
  at: '2026-11-28T20:05:00.000Z',
  deputies: [],
  today: '2026-12-05',
  desk: { asks: 5, upkeep: 39 },
  ...o,
});

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');
const radio = (c: HTMLElement, group: string, text: string): HTMLInputElement => [...c.querySelectorAll(`[role=radiogroup][aria-label="${group}"] label`)].find((l) => l.textContent?.startsWith(text))!.querySelector('input')!;

describe('Preferences: where the reader starts', () => {
  test('Home offers Today, Inbox, My work, and a program, each with a picture; a pick saves at once', async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view()} />).container;
    const cards = [...c.querySelectorAll('#start .st-home')];
    expect(cards.map((b) => b.querySelector('.lbl')?.firstChild?.textContent)).toEqual(['Today', 'Inbox', 'My work', 'A program']);
    expect(cards.every((b) => b.querySelector('.st-hm'))).toBe(true);
    expect(cards[0]!.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(cards[2]!);
    await settle();
    fireEvent.click(cards[3]!);
    await settle();
    expect(sent.map((s) => s.body)).toEqual([{ 'start.page': 'mine' }, { 'start.page': 'space:harbor' }]);
  });

  test('a program start names its space, and another is picked from the menu', () => {
    const c = drawIn(<PrefsView view={view({ 'start.page': 'space:lighthouse' })} />).container;
    const card = c.querySelectorAll('#start .st-home')[3]!;
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(card.querySelector('small')?.textContent).toBe('Lighthouse');
    expect(c.querySelector('#start [aria-label="Which program"]')).not.toBeNull();
  });
});

describe('Preferences: the Inbox', () => {
  test('turns off, and its view and badge are chosen here, each badge choice with its count', async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view()} />).container;
    expect(texts(c, '[role=radiogroup][aria-label="What the badge counts"] small')).toEqual(['5 now: things only you can answer.', '44 now.']);
    fireEvent.click(c.querySelector('#inbox [role=switch][aria-label="Show the Inbox"]')!);
    await settle();
    fireEvent.click(radio(c, 'How the Inbox opens', 'Focus'));
    await settle();
    fireEvent.click(radio(c, 'What the badge counts', 'Asks and upkeep'));
    await settle();
    expect(sent.map((s) => s.body)).toEqual([{ 'rail.inbox': 'hide' }, { 'inbox.view': 'focus' }, { 'badge.counts': 'all' }]);
  });

  test('a hidden Inbox has no rail choice; a shown one picks always or only while something waits', () => {
    expect(drawIn(<PrefsView view={view({ 'rail.inbox': 'hide' })} />).container.querySelector('#inbox [aria-label="Inbox in the rail"]')).toBeNull();
    const c = drawIn(<PrefsView view={view({ 'rail.inbox': 'badged' })} />).container;
    expect(c.querySelector('#inbox [aria-label="Inbox in the rail"] [aria-pressed=true]')?.textContent).toBe('Only while something waits');
  });
});

describe("Preferences: Today's widgets and My work", () => {
  test("each of Today's widgets turns on or off and picks how much it shows", async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view({ 'today.widgets': { hidden: ['upkeep'], sizes: { goals: 's' } } })} />).container;
    expect([...c.querySelectorAll('#today .st-order li > span:first-child')].map((x) => x.firstChild?.textContent)).toEqual(['Your day', 'Clear these first', 'Ask Sprout', 'Your agents', 'Goals', 'Tidy up', 'Shipped today', 'Your programs']);
    expect(c.querySelector('#today li[data-on=false] > span')?.firstChild?.textContent).toBe('Tidy up');
    expect(c.querySelector('#today [aria-label="How much Goals shows"] [aria-checked=true]')?.textContent).toBe('Small');
    fireEvent.click([...c.querySelectorAll<HTMLButtonElement>('#today [aria-label="How much Your day shows"] button')].find((b) => b.textContent === 'Small')!);
    await settle();
    fireEvent.click(c.querySelector('#today [role=switch][aria-label="Tidy up"]')!);
    await settle();
    expect(sent.map((s) => s.body)).toEqual([{ 'today.widgets': { hidden: ['upkeep'], sizes: { goals: 's', day: 's' } } }, { 'today.widgets': { hidden: [], sizes: { goals: 's' } } }]);
  });

  test("My work's lens is picked here", async () => {
    const sent = wire();
    const c = drawIn(<PrefsView view={view()} />).container;
    expect([...c.querySelectorAll('[role=radiogroup][aria-label="Lay My work out by"] label > span')].map((l) => l.firstChild?.textContent)).toEqual(['When', 'Whose move', 'Program']);
    expect(radio(c, 'Lay My work out by', 'When').checked).toBe(true);
    fireEvent.click(radio(c, 'Lay My work out by', 'Whose move'));
    await settle();
    expect(sent[0]).toEqual({ url: '/api/v1/me/prefs', method: 'PUT', body: { 'mine.lens': 'move' } });
  });

  test('the theme, density, time zone, and saved views sit on the same page', () => {
    const c = drawIn(<PrefsView view={view({}, { views: [] })} />).container;
    expect(c.querySelector('.st-themes')).not.toBeNull();
    expect(c.querySelector('[aria-label=Density]')).not.toBeNull();
    expect(c.querySelector('[aria-label="Time zone"]')).not.toBeNull();
    expect(c.querySelector('#views')).not.toBeNull();
  });
});
