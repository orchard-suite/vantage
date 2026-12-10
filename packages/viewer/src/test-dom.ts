/**
 * A browser's globals for a viewer test, for that test file alone: put up
 * before its tests and taken down after, so a test sharing the process
 * never meets them. Modules that touch the page load inside the tests.
 */
import { afterAll, beforeAll } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

export function withDom(): void {
  beforeAll(() => {
    if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register({ url: 'https://hub.example/' });
  });
  afterAll(async () => {
    if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  });
}

/** Waits for the next frame, where a draw finishes its scroll. */
export const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
