import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { wire, withWire } from '../testing/wire.ts';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { DockStore, NEW_CHAT, dock as shared, todayOf } from './dock-store.ts';
import { DockButton, SproutButton, SproutDock, goFull } from './dock.tsx';
import { faceOf, SproutFace } from './sprout-face.tsx';

withDom();
withWire();
afterEach(() => {
  shared.close();
  shared.show(null);
});

/** The hub's answers the dock's chat asks for: the person's conversations, and the models. */
const hubAnswers = (url: string): unknown =>
  url.includes('/models') ? { models: [{ value: 'harbor-large', name: 'Harbor large', description: '', efforts: [] }], default: 'harbor-large', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } } : { configured: true, conversations: [] };

/** A store that keeps its state where the test can read it. */
function kept(): { readonly store: DockStore; readonly storage: Map<string, string> } {
  const storage = new Map<string, string>();
  const s = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) } as unknown as Storage;
  return { store: new DockStore(s), storage };
}

describe("Sprout's dock", () => {
  test('opens on the conversation it showed last, and a reload of the tab finds it as it was', () => {
    const { store, storage } = kept();
    expect(store.get()).toEqual({ open: false, conversation: null });
    store.open('c1');
    store.close();
    store.open();
    expect(store.get()).toEqual({ open: true, conversation: 'c1' });
    const again = new DockStore({ getItem: (k: string) => storage.get(k) ?? null, setItem: () => undefined } as unknown as Storage);
    expect(again.get()).toEqual({ open: true, conversation: 'c1' });
  });

  test('is shut until a person opens it: Sprout never speaks first', () => {
    const { store } = kept();
    wire(hubAnswers);
    const c = drawIn(<SproutDock configured page={undefined} from={store} />).container;
    expect(c.querySelector('.sdock')).toBeNull();
  });

  test("Sprout's place in the rail opens the dock and shuts it, and on Sprout's own page is that page", async () => {
    const { store } = kept();
    wire(hubAnswers);
    const v = drawIn(
      <>
        <SproutButton form="rail" at={false} from={store} />
        <SproutDock configured page={{ href: '/w/harbor/work/HAR-12', title: 'Fix the dock lights', decl: { things: [{ kind: 'item', title: 'Fix the dock lights', address: 'HAR-12' }], acts: ['go', 'mark'] } }} from={store} />
      </>,
    );
    const button = v.getByRole('button', { name: 'Sprout' });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await act(async () => void fireEvent.click(button));
    expect(store.get().open).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    const aside = v.getByRole('complementary', { name: 'Sprout' });
    // Before the first message of the day, the dock stands for today's conversation.
    expect(aside.querySelector('.sdock-title b')?.textContent).toBe('Today: chief of staff');
    expect(v.getByRole('textbox', { name: 'Message Sprout' })).toBeTruthy();
    await act(async () => void fireEvent.click(button));
    expect(store.get().open).toBe(false);
    const at = drawIn(<SproutButton form="tab" at from={store} />).container.querySelector('a[data-rail=sprout]');
    expect([at?.getAttribute('href'), at?.getAttribute('aria-current')]).toEqual(['/sprout', 'page']);
  });

  test('goes full screen on the conversation it shows and comes back to the page it left, still on it', async () => {
    wire(hubAnswers);
    history.replaceState(null, '', '/w/harbor/work/HAR-12?tab=notes');
    shared.open('c7');
    goFull('c7');
    expect(location.pathname).toBe('/sprout/c7');
    expect(shared.get()).toEqual({ open: false, conversation: 'c7', back: '/w/harbor/work/HAR-12?tab=notes' });
    const v = drawIn(<DockButton conversation="c7" />);
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Back to the dock' })));
    expect(`${location.pathname}${location.search}`).toBe('/w/harbor/work/HAR-12?tab=notes');
    expect(shared.get()).toMatchObject({ open: true, conversation: 'c7' });
  });

  test('from the new chat, full screen is Sprout’s page, and back from there with no page left lands in the Inbox', async () => {
    wire(hubAnswers);
    history.replaceState(null, '', '/sprout');
    shared.full(null, '/sprout');
    const v = drawIn(<DockButton conversation={null} />);
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Back to the dock' })));
    // A page that was Sprout's own is no page to go back to.
    expect(location.pathname).toBe('/');
  });
});

const summary = (id: string, more: Partial<ConversationSummary> = {}): ConversationSummary => ({ id, title: id, state: 'done', model: 'harbor-large', mode: 'default', createdAt: '2026-03-09T10:00:00.000Z', updatedAt: '2026-03-09T10:00:00.000Z', seq: 1, ...more });

describe("the dock's conversation for today", () => {
  test("is the day's own; until it is made, yesterday's while its turn still works; else none", () => {
    const monday = summary('monday', { day: '2026-03-09' });
    expect(todayOf([monday, summary('tuesday', { day: '2026-03-10' }), summary('once')], '2026-03-10')?.id).toBe('tuesday');
    expect(todayOf([monday], '2026-03-10')).toBeUndefined();
    expect(todayOf([{ ...monday, state: 'working' }], '2026-03-10')?.id).toBe('monday');
    expect(todayOf([{ ...monday, state: 'waiting' }, summary('sunday', { day: '2026-03-08', state: 'working' })], '2026-03-10')?.id).toBe('monday');
  });

  test("opens on today's conversation once it is made, and a new one-off is apart from it", async () => {
    const { store } = kept();
    const made = summary('cnv_today', { title: 'Chief of staff, Monday, March 9', day: dayOf() });
    wire((url) => (url.includes('/models') ? hubAnswers(url) : url.startsWith('/api/sprout/cnv_today') ? { ...made } : { configured: true, conversations: [made] }));
    // A stream that stays quiet: the dock reads the conversation's summary from the list.
    const real = Reflect.get(globalThis, 'EventSource');
    Reflect.set(globalThis, 'EventSource', class { onopen = null; onerror = null; readyState = 0; addEventListener(): void {} close(): void {} });
    store.open();
    const v = drawIn(<SproutDock configured page={undefined} from={store} />);
    await act(async () => new Promise<void>((r) => setTimeout(r, 20)));
    Reflect.set(globalThis, 'EventSource', real);
    const title = () => v.getByRole('complementary', { name: 'Sprout' }).querySelector('.sdock-title b')?.textContent;
    expect(title()).toBe('Chief of staff, Monday, March 9');
    // The dock stays on today's, so tomorrow it opens on tomorrow's.
    expect(store.get().conversation).toBeNull();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: /open another conversation/ })));
    await act(async () => void fireEvent.click(v.getByRole('menuitem', { name: 'New conversation' })));
    expect(store.get().conversation).toBe(NEW_CHAT);
    expect(title()).toBe('New conversation');
  });
});

describe("Sprout's face", () => {
  test('working and failed come first, then a thing handed over, then whether the dock is open', () => {
    expect(faceOf(undefined, false, false)).toBe('resting');
    expect(faceOf(undefined, true, false)).toBe('opened');
    expect(faceOf('done', true, true)).toBe('turned');
    expect(faceOf('working', true, true)).toBe('working');
    expect(faceOf('failed', false, false)).toBe('failed');
    expect(faceOf('done', false, false)).toBe('done');
    expect(faceOf('waiting', true, false)).toBe('opened');
  });

  test('each state is its own drawing, named for a screen reader where it stands alone', () => {
    const v = drawIn(<SproutFace state="working" label="Sprout is working" />);
    const svg = v.getByRole('img', { name: 'Sprout is working' });
    expect(svg.getAttribute('data-state')).toBe('working');
    const quiet = drawIn(<SproutFace state="resting" />).container.querySelector('svg');
    expect(quiet?.getAttribute('aria-hidden')).toBe('true');
  });
});
