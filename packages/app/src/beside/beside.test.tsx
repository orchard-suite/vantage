/** Sprout's panel beside another Orchard app's page (VAN-5030, ORC-0063): it hears only the app that frames it, chats with that app's page in hand, and never leaves the frame. */
import { withDom } from '../testing/dom.ts';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PAGE_ACTS, PAGE_LIMITS, PanelEnd, type MemberMessage, type PageRef, type PanelMessage } from '@orchard-suite/ui/sprout';
import * as hub from '../../../hub/src/sprout/page-ref.ts';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { testFrame } from '../testing/frame.tsx';
import { dock, DockStore } from '../frame/dock-store.ts';
import { Beside, followLink } from './beside.tsx';
import { isPhone, tellWindow } from '../lib/window-width.ts';
import { Member } from './member.ts';
import { closesWith, doAsk } from './wire.ts';

withDom();
withWire();
const CATALOG = 'https://catalog.example.com';
const TILL: PageRef = { href: `${CATALOG}/entities/till/front`, title: 'The front till', things: [{ kind: 'till', title: 'The front till', address: 'catalog/till/front' }], acts: [{ act: 'mark', says: 'light a passage' }] };

/** The app outside, standing in: it says a message to the panel and hears each one back. */
function outside() {
  const heard: PanelMessage[] = [];
  const parent = { postMessage: (m: PanelMessage, to: string) => void (to === CATALOG && heard.push(m)) };
  const listeners = new Set<(e: MessageEvent) => void>();
  const win = { parent, addEventListener: (_: string, fn: (e: MessageEvent) => void) => void listeners.add(fn), removeEventListener: () => undefined } as unknown as Window;
  const say = (m: MemberMessage, origin = CATALOG): void => act(() => listeners.forEach((fn) => fn({ source: parent, origin, data: { sprout: 1, ...m } } as unknown as MessageEvent)));
  return { win, say, heard, kinds: () => heard.map((m) => m.kind) };
}

const memory = (): Storage => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage;
};

const answers = (signedIn: () => boolean) => (url: string) =>
  url.includes('/api/app/frame') ? (signedIn() ? testFrame() : new Reply(401, { error: 'sign in' })) : url.includes('/models') ? { models: [], default: '', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } } : url.includes('/about') ? { title: 'The front till' } : { configured: true, conversations: [] };

let stop = (): void => undefined;
function draw(out: ReturnType<typeof outside>) {
  const from = new DockStore(memory(), 'beside');
  const member: Member = new Member(new PanelEnd([CATALOG], out.win), (m) => doAsk(m, member, from));
  stop = closesWith(from, member);
  const v = render(
    <QueryClientProvider client={new QueryClient()}>
      <Beside member={member} from={from} />
    </QueryClientProvider>,
  );
  return { v, from, member };
}
beforeEach(() => sessionStorage.clear());
afterEach(() => {
  stop();
  cleanup();
  dock.close();
  delete document.documentElement.dataset['window'];
});

test('a chat in a wide window keeps a desk\'s sizes, however narrow its frame, and a phone\'s in a phone\'s', () => {
  tellWindow(1440);
  expect([isPhone(), document.documentElement.dataset['window']]).toEqual([false, 'sm md']);
  tellWindow(390);
  expect([isPhone(), document.documentElement.dataset['window']]).toEqual([true, '']);
});

test('the app and the hub agree on what a page may say', () => {
  expect(PAGE_ACTS).toEqual(hub.PAGE_ACTS);
  expect(PAGE_LIMITS).toEqual(hub.PAGE_LIMITS);
});

test('opens and closes with the app, in its light or dark, and says which page Sprout sees; a page no one named learns nothing', async () => {
  wire(answers(() => true));
  const out = outside();
  const { v, from } = draw(out);
  out.say({ kind: 'hello', app: 'Elsewhere', look: 'dark', width: 1440, page: TILL, shown: true }, 'https://elsewhere.example.com');
  expect([out.heard, from.get().open]).toEqual([[], false]);

  out.say({ kind: 'hello', app: 'Catalog', look: 'dark', width: 1440, page: TILL, shown: true });
  await settle();
  await settle();
  expect(out.heard[0]).toMatchObject({ kind: 'ready' });
  expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  expect(v.getByRole('complementary', { name: 'Sprout' })).toBeTruthy();
  expect(v.container.querySelector('[data-sprout-sees]')?.textContent).toBe('Sprout sees this page: The front till, a till');
  out.say({ kind: 'page', page: { ...TILL, title: 'All tills', things: [], selected: 'berth four' } });
  expect(v.container.querySelector('[data-sprout-sees]')?.textContent).toBe('Sprout sees this page: All tills, and the words you selected');

  fireEvent.click(v.getByRole('button', { name: 'Close Sprout' }));
  expect(out.kinds()).toContain('close');
});

test('full screen leaves the app for this conversation, and its close comes back to the same page', async () => {
  wire(answers(() => true));
  const out = outside();
  const { v } = draw(out);
  out.say({ kind: 'hello', app: 'Catalog', look: 'light', width: 1440, page: TILL, shown: true });
  await settle();
  await settle();
  fireEvent.click(v.getByRole('button', { name: 'Full screen' }));
  expect(out.heard.find((m) => m.kind === 'full')).toMatchObject({ href: expect.stringContaining('/sprout') });
  expect(dock.get().back).toBe(TILL.href);
});

test('signed out, one button opens the sign-in window, and the panel goes on once it is done', async () => {
  let signedIn = false;
  wire(answers(() => signedIn));
  const out = outside();
  const { v } = draw(out);
  out.say({ kind: 'hello', app: 'Catalog', look: 'light', width: 1440, page: TILL, shown: true });
  await settle();
  const opened: string[] = [];
  const open = window.open;
  window.open = ((url: string) => void opened.push(url)) as unknown as typeof window.open;
  try {
    fireEvent.click(v.getByRole('button', { name: 'Sign in' }));
  } finally {
    window.open = open;
  }
  expect(opened).toEqual(['/beside/signed-in']);
  signedIn = true;
  act(() => void dispatchEvent(new Event('focus')));
  await settle();
  await settle();
  expect(v.getByRole('complementary', { name: 'Sprout' })).toBeTruthy();
});

test("a link to the app's own page moves the app, another conversation shows in the panel, and Sprout's act runs only when the page offers it", async () => {
  wire(answers(() => true));
  const out = outside();
  const { from, member } = draw(out);
  out.say({ kind: 'hello', app: 'Catalog', look: 'light', width: 1440, page: { ...TILL, selected: 'berth four' }, shown: true });
  followLink(new URL(`${CATALOG}/actions/clean?input.host=node-1`), member, from);
  expect(out.heard.at(-1)).toMatchObject({ kind: 'go', href: `${CATALOG}/actions/clean?input.host=node-1` });
  act(() => followLink(new URL('/sprout/c7', location.origin), member, from));
  expect(from.get().conversation).toBe('c7');
  member.act({ act: 'filter', target: 'State: Doing' });
  expect(out.kinds()).not.toContain('act');
  member.act({ act: 'mark', target: 'berth four' });
  expect(out.heard.at(-1)).toMatchObject({ kind: 'act', act: 'mark', target: 'berth four' });
  // The words selected go with one message.
  expect(member.read()?.selected).toBe('berth four');
  expect(out.heard.at(-1)).toMatchObject({ kind: 'took' });
});
