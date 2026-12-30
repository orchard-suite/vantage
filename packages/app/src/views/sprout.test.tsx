import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { LIST_OPEN_STORAGE_KEY } from '../chat/keys/use-page-shell.ts';
import { page } from '../chat/testing/page.ts';
import { viewKey } from './index.tsx';
import { act, fireEvent } from '@testing-library/react';
import { composerDrafts } from '../chat/composer/draft-store.ts';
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

  test('a button that opens a chat, or hands words to one, works here, where no dock is drawn', async () => {
    const chat = { model: 'harbor-large', host: 'sandbox', state: 'done', seq: 0, createdAt: '2026-01-05T09:00:00.000Z', updatedAt: '2026-01-05T09:00:00.000Z' };
    const held = { ...chat, id: 'lights1', title: 'HAR-21: Fix the dock lights' };
    wire((url) => {
      const address = /\/about\?address=(.+)$/.exec(url)?.[1];
      if (address) return address === 'HAR-21' ? { title: held.title, conversation: held } : {};
      return url.includes('/models') ? { models: [], default: '', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } } : { configured: true, conversations: [{ ...chat, id: 'prices1', title: 'Cache the prices' }, { ...chat, id: 'build1', title: 'Fix the late start' }, held] };
    });
    navigate('/sprout/prices1');
    dock.close();
    const v = drawIn(<SproutView view={{ kind: 'sprout', configured: true } as Parameters<typeof SproutView>[0]['view']} />);
    const does = async (press: () => void): Promise<readonly [string, boolean]> => {
      act(press);
      await settle();
      await settle();
      return [here(), dock.get().open];
    };
    await settle();
    // The dock may already name the chat that is asked for: the press still shows it.
    dock.show('build1');
    expect(await does(() => dock.open('build1'))).toEqual(['/sprout/build1', false]);
    expect(await does(() => dock.ask('HAR-21', 'About the lights'))).toEqual(['/sprout/lights1', false]);
    expect(composerDrafts.read('lights1').prompt).toBe('About the lights ');
    // A thing that keeps no chat of its own: the words go to the chat on screen.
    await does(() => navigate('/sprout/prices1'));
    expect(await does(() => dock.ask('harbor', 'About the harbor'))).toEqual(['/sprout/prices1', false]);
    expect(composerDrafts.read('prices1').prompt).toBe('About the harbor ');
    v.unmount();
    dock.open('prices1');
    expect(dock.get().open).toBe(true);
    dock.close();
    dock.show(null);
    navigate('/');
  });
});
