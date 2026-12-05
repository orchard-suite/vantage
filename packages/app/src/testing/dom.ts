/**
 * A browser's globals for a component test, for that test file alone:
 * imported first, before React, and taken away when the file ends, so a
 * hub test sharing the process never meets them.
 */
import { afterAll, afterEach } from 'bun:test';
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'https://hub.example/' });

afterEach(async () => {
  const { cleanup } = await import('@testing-library/react');
  cleanup();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});
