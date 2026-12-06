/**
 * Queries over the whole page, for a control that draws outside its own
 * tree: a dialog, a menu, a tooltip, and a toast all portal to the body.
 * Testing Library's own `screen` binds to the document when it loads, and a
 * test file's imports load before `withDom()` puts a document there.
 */
import { act, within, type BoundFunctions, type queries } from '@testing-library/react';

export const page = (): BoundFunctions<typeof queries> => within(document.body);

/**
 * Lets `ms` pass and draws what changed in that time. A control that opens
 * or closes after a delay changes its state from a timer, and a test sees
 * that change drawn only when the wait runs inside `act`.
 */
export const settle = (ms = 0): Promise<void> => act(async () => void (await new Promise((done) => setTimeout(done, ms))));
