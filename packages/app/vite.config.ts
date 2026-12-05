import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * The hub's app (VAN-5026). The hub writes the HTML itself, with the first
 * page's model inside, so the build is the entry script and its styles,
 * named in a manifest the hub reads (packages/hub/src/web/app-shell.ts).
 */
export default defineConfig({
  root: import.meta.dirname,
  base: '/app/',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    manifest: true,
    sourcemap: true,
    rollupOptions: { input: 'src/main.tsx' },
  },
});
