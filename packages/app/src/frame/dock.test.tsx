import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { drawIn } from '../testing/frame.tsx';
import { wire, withWire } from '../testing/wire.ts';
import { DockStore, dock as shared } from './dock-store.ts';
import { SproutDock } from './dock.tsx';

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

});

