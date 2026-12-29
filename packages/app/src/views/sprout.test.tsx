import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { LIST_OPEN_STORAGE_KEY } from '../chat/keys/use-page-shell.ts';
import { page } from '../chat/testing/page.ts';
import { viewKey } from './index.tsx';
import { fireEvent } from '@testing-library/react';
import { dock } from '../frame/dock-store.ts';
import { here, navigate, takeLinks } from '../lib/router.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { SproutView } from './sprout.tsx';

withDom();
withWire();
afterEach(() => localStorage.removeItem(LIST_OPEN_STORAGE_KEY));

describe("Sprout's page", () => {

  test('its view stays mounted between its addresses, where every other page starts fresh', () => {
    expect(viewKey('sprout', '/sprout')).toBe(viewKey('sprout', '/sprout/c1'));
    expect(viewKey('desk', '/')).not.toBe(viewKey('desk', '/w/shop'));
  });

  test('a link to another page opens it with the chat in the dock beside it, and a link to another chat stays full screen', async () => {
    wire((url) => (url.includes('/models') ? { models: [], default: '', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } } : { configured: true, conversations: [] }));
    const quit = takeLinks();
    navigate('/sprout/c1');
    dock.close();
    const v = drawIn(<SproutView view={{ kind: 'sprout', configured: true } as Parameters<typeof SproutView>[0]['view']} />);
    await settle();
    const tune = v.getByRole('link', { name: 'Tune' });
    const to = tune.getAttribute('href')!;
    tune.setAttribute('href', '/sprout/c2');
    fireEvent.click(tune);
    expect([here(), dock.get().open]).toEqual(['/sprout/c2', false]);
    await settle();
    tune.setAttribute('href', to);
    fireEvent.click(tune);
    expect([here(), dock.get().open, dock.get().conversation]).toEqual([to, true, 'c2']);
    v.unmount();
    quit();
    dock.close();
    dock.show(null);
    navigate('/');
  });
});
