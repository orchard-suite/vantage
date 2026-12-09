import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { wire, withWire } from '../testing/wire.ts';
import { DockStore, dock as shared } from './dock-store.ts';
import { DockButton, SproutDock, SproutPill, goFull } from './dock.tsx';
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

  test('the pill names the thing the reader is on and opens the dock; the dock then takes its place', async () => {
    const { store } = kept();
    wire(hubAnswers);
    const v = drawIn(
      <>
        <SproutPill thing="Fix the dock lights" from={store} />
        <SproutDock configured page={{ href: '/w/harbor/work/HAR-12', title: 'Fix the dock lights' }} from={store} />
      </>,
    );
    const pill = v.getByRole('button', { name: 'Ask Sprout about Fix the dock lights' });
    expect(pill.textContent).toBe('Ask Sprout about Fix the dock lights');
    await act(async () => void fireEvent.click(pill));
    expect(store.get().open).toBe(true);
    expect(v.queryByRole('button', { name: /^Ask Sprout/ })).toBeNull();
    const aside = v.getByRole('complementary', { name: 'Sprout' });
    expect(aside.querySelector('.sdock-title b')?.textContent).toBe('New conversation');
    expect(v.getByRole('textbox', { name: 'Message Sprout' })).toBeTruthy();
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Close Sprout' })));
    expect(store.get().open).toBe(false);
    expect(v.getByRole('button', { name: 'Ask Sprout about Fix the dock lights' })).toBeTruthy();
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

  test('from the new chat, full screen is Sprout’s page, and back from there with no page left lands on the Desk', async () => {
    wire(hubAnswers);
    history.replaceState(null, '', '/sprout');
    shared.full(null, '/sprout');
    const v = drawIn(<DockButton conversation={null} />);
    await act(async () => void fireEvent.click(v.getByRole('button', { name: 'Back to the dock' })));
    // A page that was Sprout's own is no page to go back to.
    expect(location.pathname).toBe('/');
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
