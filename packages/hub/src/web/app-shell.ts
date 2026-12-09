/**
 * The app's shell (VAN-5026): the one HTML document every signed-in page
 * opens as. It carries the shared head, the hub's stylesheet, the app's
 * built bundle, and the first page's model and the frame's as JSON, so the
 * app draws at once. The bundle is built by Vite into packages/app/dist; its
 * files are named by their content and kept by a browser for a year.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { Hono } from 'hono';
import { FAVICON, VIEWPORT } from '@vantage/render';
import type { HubEnv } from './env.ts';
import { escapeHtml, pageTitle } from './html.ts';
import { shellCss } from './look.ts';
import { INSTALL_TAGS } from './install.ts';
import { HUB_VERSION } from '../version.ts';

const DIST = join(import.meta.dir, '..', '..', '..', 'app', 'dist');
const MANIFEST = join(DIST, '.vite', 'manifest.json');
/** The app's entry, as Vite names it in its manifest. */
const ENTRY = 'src/main.tsx';
/** Where the hub serves the app's built files. */
export const APP_ASSETS = '/app/';

interface Built {
  readonly script: string;
  readonly styles: readonly string[];
}

const built = new Map<string, Built>();

/** One chunk in the build's manifest. */
interface ManifestChunk {
  readonly file: string;
  readonly css?: readonly string[];
  readonly imports?: readonly string[];
}

/** The stylesheets an entry needs: its own and those of every chunk it imports, which the page must link, since the browser loads no stylesheet a chunk names. Two entries share their code, and its styles, in a chunk of their own. */
export function stylesOf(manifest: Readonly<Record<string, ManifestChunk>>, entryName: string): string[] {
  const seen = new Set<string>();
  const styles: string[] = [];
  const walk = (name: string): void => {
    if (seen.has(name)) return;
    seen.add(name);
    const chunk = manifest[name];
    for (const imported of chunk?.imports ?? []) walk(imported);
    for (const f of chunk?.css ?? []) if (!styles.includes(f)) styles.push(f);
  };
  walk(entryName);
  return styles;
}

/** An entry's script and stylesheets from the build's manifest: the app's, or another page's such as the Office pane. A hub with no build names the entry, so a test still draws the shell. */
export function appBuild(entryName: string = ENTRY): Built {
  const known = built.get(entryName);
  if (known) return known;
  if (!existsSync(MANIFEST)) return { script: `${APP_ASSETS}${entryName}`, styles: [] };
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, ManifestChunk>;
  const entry = manifest[entryName];
  if (!entry) throw new Error(`the app's build names no ${entryName}; run \`bun run build\``);
  const b = { script: `${APP_ASSETS}${entry.file}`, styles: stylesOf(manifest, entryName).map((f) => `${APP_ASSETS}${f}`) };
  built.set(entryName, b);
  return b;
}

/** What the shell carries for the app to draw its first page from. */
export interface Boot {
  readonly page: unknown;
  readonly frame: unknown;
}

/** JSON safe inside a data script element, which the browser never runs: nothing in it can close the element or open a comment. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** The shell: the head every hub page shares, the root the app draws into, and the first page's model. */
export function appShellHtml(o: { readonly title: string; readonly nonce: string; readonly theme?: 'light' | 'dark'; readonly boot: Boot }): string {
  const b = appBuild();
  const styles = b.styles.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`).join('');
  return `<!doctype html><html lang="en"${o.theme ? ` data-theme="${o.theme}"` : ''}><head><meta charset="utf-8">${VIEWPORT}<title>${escapeHtml(pageTitle(o.title))}</title>${FAVICON}${INSTALL_TAGS}<script nonce="${o.nonce}" src="/telemetry.js?v=${HUB_VERSION}" data-version="${HUB_VERSION}"></script><link rel="stylesheet" href="/app.css?v=${HUB_VERSION}">${styles}</head><body><div id="root"></div><script type="application/json" id="vt-boot">${scriptJson(o.boot)}</script><script nonce="${o.nonce}" type="module" src="${escapeHtml(b.script)}"></script></body></html>`;
}

const TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.map': 'application/json' };

/** The hub's stylesheet, and the app's built files. */
export function appAssetRoutes(): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  app.get('/app.css', (c) => c.body(shellCss(), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' }));
  app.get(`${APP_ASSETS}*`, (c) => {
    const rel = normalize(c.req.path.slice(APP_ASSETS.length));
    if (rel.startsWith('..') || rel.startsWith('/') || rel.startsWith('.vite')) return c.notFound();
    const path = join(DIST, rel);
    if (!existsSync(path)) return c.notFound();
    const ext = rel.slice(rel.lastIndexOf('.'));
    return c.body(readFileSync(path), 200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': 'public, max-age=31536000, immutable' });
  });
  return app;
}
