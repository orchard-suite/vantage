/**
 * Loads React DOM and the controls library once, inside a browser's
 * globals, before any test file. Each decides at load whether it runs in a
 * browser: React DOM whether that browser has input events, Base UI whether
 * a layout effect runs at all. A module loads once per process, and a test
 * file's imports load after the file before it took the globals away. So
 * without this React would never fire `onChange` for typing, and a popup
 * would never open in a process where a file that only reaches a control
 * loads it first. The globals go away again here; `dom.ts` puts them back
 * for each component test file. `bunfig.toml` preloads it.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { BASE_UI } from './base-ui.ts';

GlobalRegistrator.register({ url: 'https://hub.example/' });
await import('react-dom/client');
await Promise.all(BASE_UI.map((part) => import(part)));
await GlobalRegistrator.unregister();
