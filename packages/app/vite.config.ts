import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { pageShapes } from './page-shapes.ts';

/** The chat is a rewrite of T3 Code's (VAN-5026), so its MIT notice ships beside the built app. */
function notices(): Plugin {
  return {
    name: 'vantage-notices',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licenses/t3code.txt', source: readFileSync(join(import.meta.dirname, 'src/chat/LICENSE-t3code'), 'utf8') });
    },
  };
}

/** The shape of each page's data, held inside the app and written beside it for the hub to answer with, so an open page knows what it can draw (VAN-6008). */
function shapes(): Plugin {
  const text = JSON.stringify(pageShapes(join(import.meta.dirname, '../..')));
  return {
    name: 'vantage-shapes',
    config: () => ({ define: { __PAGE_SHAPES__: text } }),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '.vite/shapes.json', source: text });
    },
  };
}

/**
 * The hub's app (VAN-5026). The hub writes the HTML itself, with the first
 * page's model inside, so the build is the entry scripts and their styles,
 * named in a manifest the hub reads (packages/hub/src/web/app-shell.ts):
 * the app's, the Office pane's, and the panel's beside another app's page
 * (VAN-5030).
 */
export default defineConfig({
  root: import.meta.dirname,
  base: '/app/',
  plugins: [react(), tailwindcss(), notices(), shapes()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    manifest: true,
    sourcemap: true,
    rollupOptions: { input: ['src/main.tsx', 'src/office/main.tsx', 'src/office/send.tsx', 'src/office/commands.ts', 'src/beside/main.tsx'] },
  },
});
