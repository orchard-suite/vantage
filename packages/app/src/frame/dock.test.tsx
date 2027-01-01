import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { DockStore, NEW_CHAT, dock as shared } from './dock-store.ts';
import { composerDrafts, NEW_CHAT_DRAFT_KEY } from '../chat/composer/draft-store.ts';
import { SproutButton, SproutDock } from './dock.tsx';
import { atSprout } from './rail.tsx';
import { here, navigate, useHere } from '../lib/router.ts';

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
  test("words for the chief of staff land in its draft, never in the open chat's, and a press that sends goes there once and keeps what was typed", async () => {
    const { store } = kept();
    const chat = { model: 'harbor-large', host: 'sandbox', state: 'done', seq: 1, createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z' };
    const conversations = [{ ...chat, id: 'chief', title: 'Chief of staff', day: dayOf(), seq: 0 }, { ...chat, id: 'c1', title: 'Cache the prices' }];
    const sent = wire((url) => (url.endsWith('/news') ? { lines: [] } : url.includes('/models') ? hubAnswers(url) : { configured: true, conversations }));
    drawIn(<SproutDock configured page={undefined} from={store} />);
    act(() => store.open('c1'));
    await settle();
    act(() => store.toChief('What waits on me?'));
    await settle();
    expect(store.get().conversation).toBeNull();
    expect(composerDrafts.read('chief').prompt).toBe('What waits on me? ');
    expect(composerDrafts.read('c1').prompt).toBe('');
    act(() => store.open('c1'));
    await settle();
    act(() => store.sendChief('Catch me up.'));
    await settle();
    await settle();
    const said = (): unknown[] => sent.filter((s) => s.url.endsWith('/send')).map((s) => [s.url, (s.body as { text?: string }).text]);
    expect(said()).toEqual([[expect.stringContaining('/chief/send'), 'Catch me up.']]);
    expect(composerDrafts.read('chief').prompt).toBe('What waits on me? ');
  });
  test("an ask about a thing goes to that thing's own chat, made or not, and only what keeps no chat goes to the open one", async () => {
    const { store } = kept();
    const chat = { model: 'harbor-large', host: 'sandbox', state: 'done', seq: 0, createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z' };
    const [open, held] = [{ ...chat, id: 'open1', title: 'Cache the prices' }, { ...chat, id: 'held1', title: 'HAR-12: Fix the dock lights', settledAt: '2026-01-06T09:00:00.000Z' }];
    const about: Record<string, unknown> = { 'HAR-12': { title: held.title, conversation: held }, 'HAR-13': { title: 'HAR-13: Paint the pier' }, harbor: {} };
    wire((url) => {
      const address = /\/about\?address=(.+)$/.exec(url)?.[1];
      return address ? about[decodeURIComponent(address)] : url.includes('/models') ? hubAnswers(url) : { configured: true, conversations: [open, held] };
    });
    const c = drawIn(<SproutDock configured page={undefined} from={store} />).container;
    const asks = async (address: string): Promise<string | null> => {
      act(() => store.ask(address, `About ${address}`));
      await settle();
      await settle();
      return store.get().conversation;
    };
    act(() => store.open('open1'));
    await settle();
    // The one put away opens again.
    expect(await asks('HAR-12#notes')).toBe('held1');
    expect(composerDrafts.read('held1').prompt).toBe('About HAR-12#notes ');
    // One not begun yet has its name and a draft of its own.
    expect(await asks('HAR-13')).toBe('about:HAR-13');
    expect(c.querySelector('.sdock-title')?.getAttribute('title')).toBe('HAR-13: Paint the pier');
    expect(composerDrafts.read('about:HAR-13').prompt).toBe('About HAR-13 ');
    expect(composerDrafts.read('').prompt).toBe('');
    act(() => store.open('open1'));
    await settle();
    expect(composerDrafts.read('open1').prompt).toBe('');
    expect(await asks('harbor')).toBe('open1');
    expect(composerDrafts.read('open1').prompt).toBe('About harbor ');
  });
  test("the pen starts a chat at once in the space of the page beside it, over the open chat's, and in none with neither", async () => {
    const { store } = kept();
    const chat = { model: 'harbor-large', host: 'sandbox', state: 'done', seq: 0, createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z' };
    const conversations = [{ ...chat, id: 'c1', title: 'Berth plan', space: { slug: 'harbor', name: 'Harbor' } }];
    wire((url) => (url.includes('/models') ? hubAnswers(url) : { configured: true, conversations }));
    const startsIn = async (from: string | null, space: string | undefined): Promise<string | undefined> => {
      act(() => store.open(from));
      const c = drawIn(<SproutDock configured page={undefined} space={space} from={store} />);
      await settle();
      fireEvent.click(c.container.querySelector('button[aria-label="New conversation"]')!);
      await settle();
      expect(store.get().conversation).toBe(NEW_CHAT);
      c.unmount();
      return composerDrafts.read(NEW_CHAT_DRAFT_KEY).space;
    };
    expect(await startsIn(null, 'beacon')).toBe('beacon');
    expect(await startsIn(null, undefined)).toBeUndefined();
    expect(await startsIn('c1', undefined)).toBe('harbor');
    expect(await startsIn('c1', 'beacon')).toBe('beacon');
  });
  test('a chat is settled from the menu under the title, which stays open for the next one', async () => {
    const { store } = kept();
    const chat = { model: 'harbor-large', host: 'sandbox', state: 'done', seq: 0, createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z' };
    const sent = wire((url) => (url.includes('/models') ? hubAnswers(url) : { configured: true, conversations: [{ ...chat, id: 'a1', title: 'Cache the prices' }, { ...chat, id: 'b1', title: 'Paint the pier' }] }));
    const c = drawIn(<SproutDock configured page={undefined} from={store} />).container;
    act(() => store.open('a1'));
    await settle();
    fireEvent.click(c.querySelector('.sdock-title')!);
    await settle();
    const rows = (): readonly Element[] => [...document.querySelectorAll('[role=menu] li[data-conversation]')];
    for (const row of rows()) {
      fireEvent.click(row.querySelector('button[aria-label=Settle]')!);
      await settle();
    }
    const settled = sent.filter((s) => s.method === 'PATCH' && (s.body as { settled?: boolean }).settled === true);
    expect(settled.map((s) => s.url.split('/').at(-1)).sort()).toEqual(['a1', 'b1']);
    expect(document.querySelector('[role=menu]')).not.toBeNull();
  });
  test('a double-click on its button always ends full screen, or hidden from full screen, on the same conversation', () => {
    const { store } = kept();
    wire(hubAnswers);
    navigate('/inbox');
    const Button = () => <SproutButton form="rail" at={atSprout(useHere())} from={store} />;
    const button = drawIn(<Button />).container.querySelector('button')!;
    const click = (detail: number): void => void fireEvent.click(button, { detail });
    const now = (): string => (atSprout(here()) ? `full ${here()}` : `${store.get().open ? 'docked' : 'hidden'} ${here()}`);
    const twice = (): string => (click(1), click(2), now());
    act(() => store.show('c1'));

    expect(twice()).toBe('full /sprout/c1');
    expect(twice()).toBe('hidden /inbox');
    click(1);
    expect(now()).toBe('docked /inbox');
    expect(twice()).toBe('full /sprout/c1');
    click(1);
    expect(now()).toBe('docked /inbox');
    expect(store.get().conversation).toBe('c1');
    click(1);
    expect(now()).toBe('hidden /inbox');
    // Today's chat, a new one-off, and one on a thing each come back as themselves.
    for (const chat of [null, NEW_CHAT, 'about:HAR-12']) {
      act(() => store.show(chat));
      twice();
      click(1);
      expect(store.get().conversation).toBe(chat);
      click(1);
    }
  });
});

