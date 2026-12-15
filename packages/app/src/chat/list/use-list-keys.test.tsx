// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { SPROUT_API } from '../../../../hub/src/sprout/contract.ts';
import { isMac } from '../composer/dispatch.ts';
import { page } from '../testing/page.ts';
import { draw, seen, waitFor, writes, withList } from './conversation-list.testing.tsx';

withList();

/** Command on a Mac, Control elsewhere. */
const mod = (): { metaKey: true } | { ctrlKey: true } => (isMac() ? { metaKey: true } : { ctrlKey: true });
const press = (key: string, code: string, extra: Partial<Record<'shiftKey' | 'repeat', boolean>> = {}): Promise<void> => act(async () => void fireEvent.keyDown(window, { key, code, ...mod(), ...extra }));

describe('the list keys', () => {
  test('Command or Control with Shift and a bracket walks the rows on screen, and stops at either end', async () => {
    await draw('shop');
    await press(']', 'BracketRight', { shiftKey: true });
    await press('[', 'BracketLeft', { shiftKey: true });
    expect(seen.opened).toEqual(['till', 'dock']);
  });

  test('settling the open conversation by its key moves on to the next one in play', async () => {
    await draw('shop');
    await press('S', 'KeyS', { shiftKey: true });
    await waitFor(() => expect(seen.opened).toEqual(['till']));
    expect(writes()[0]).toMatchObject({ url: `${SPROUT_API}/shop`, method: 'PATCH', body: { settled: true } });
  });

  test('settling the last one in play goes round to the top', async () => {
    await draw('till');
    await press('S', 'KeyS', { shiftKey: true });
    await waitFor(() => expect(seen.opened).toEqual(['dock']));
  });

});
