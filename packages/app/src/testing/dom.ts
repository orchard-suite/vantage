/**
 * A browser's globals for a component test, for that test file alone.
 * React DOM itself loads earlier, in `react-preload.ts`. Each file
 * calls `withDom()`, which puts the globals back before its tests when an
 * earlier file in the process took them away, and takes them away when the
 * file ends, so a hub test sharing the process never meets them. Taking
 * them away puts back every global a test swapped, `fetch` too, so a file
 * never puts one back itself once its tests are over: its copy may be the
 * closed window's. A module runs once per process, so the hooks are bound
 * per file by that call.
 * A file's toasts end with it too.
 */
import { afterAll, afterEach, beforeAll } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

declare global {
  interface Window {
    /** The test browser's own controls. */
    readonly happyDOM?: { setViewport(viewport: { readonly width?: number; readonly height?: number }): void };
  }
}

const OPTIONS ={ url: 'https://hub.example/' };

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register(OPTIONS);

// Loaded once the globals stand, as the file loads: Testing Library binds its own hooks on load, which it may not do inside a test.
const { cleanup } = await import('@testing-library/react');

export function withDom(): void {
  beforeAll(() => {
    if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register(OPTIONS);
  });
  afterEach(() => cleanup());
  afterAll(async () => {
    // A toast raised with no toast area on screen waits for the next one; drop this file's, so a later file never shows them.
    const { anchoredToastManager, toastManager } = await import('../chat/ui/toast.tsx');
    for (const manager of [toastManager, anchoredToastManager]) manager[' subscribe'](() => undefined)();
    if (GlobalRegistrator.isRegistered) await GlobalRegistrator.unregister();
  });
}

/** Sizes the test browser's viewport, which its width and height queries answer from. */
export function setViewport(width: number, height: number): void {
  window.happyDOM?.setViewport({ width, height });
}
