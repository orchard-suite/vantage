/**
 * Loads React DOM once, inside a browser's globals, before any test file.
 * React DOM decides at load whether it runs in a browser and whether that
 * browser has input events; Bun loads a test file's CommonJS imports before
 * that file's own first line, so without this React would load with no DOM
 * and never fire `onChange` for typing. The globals go away again here;
 * `dom.ts` puts them back for each component test file. `bunfig.toml`
 * preloads it.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';

GlobalRegistrator.register({ url: 'https://hub.example/' });
await import('react-dom/client');
await GlobalRegistrator.unregister();
