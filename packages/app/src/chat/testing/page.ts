/**
 * Queries over the whole page, for a control that draws outside its own
 * tree: a dialog, a menu, a tooltip, and a toast all portal to the body.
 * Testing Library's own `screen` binds to the document when it loads, and a
 * test file's imports load before `withDom()` puts a document there.
 */
import { act, render, within, type BoundFunctions, type queries, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';

export const page = (): BoundFunctions<typeof queries> => within(document.body);

/**
 * Draws a tree that waits on something it loads, such as a grammar. React
 * finishes such a draw only inside an `act` that is awaited; a plain
 * `render` leaves every later draw in the file empty.
 */
export async function renderLoading(ui: ReactElement): Promise<RenderResult> {
  let view: RenderResult | undefined;
  await act(async () => void (view = render(ui)));
  if (!view) throw new Error('nothing was drawn');
  return view;
}

/**
 * Lets `ms` pass and draws what changed in that time. A control that opens
 * or closes after a delay changes its state from a timer, and a test sees
 * that change drawn only when the wait runs inside `act`.
 */
export const settle = (ms = 0): Promise<void> => act(async () => void (await new Promise((done) => setTimeout(done, ms))));

/** Lets the next screen frame run, and draws what changed in it: a store tells its readers once a frame. */
export const nextFrame = (): Promise<void> =>
  act(async () => {
    await new Promise<void>((done) => requestAnimationFrame(() => done()));
    await new Promise((done) => setTimeout(done, 0));
  });
