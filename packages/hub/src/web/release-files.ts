/**
 * The browser files of every release, kept where every copy of the hub reads
 * them: the file store. A page holds the code of the release that drew it
 * until its reader opens another page, and a release rolls out one copy at a
 * time, so for a while a page asks any copy for any release's files. Each
 * copy publishes its own files before it takes requests, and answers one it
 * did not build from the store. So a page never loses its code to a release,
 * and a release never makes a person reload.
 *
 * Two kinds of file. The app's build is named by its content, so every
 * release that built the same bytes keeps them under one name. The hub's own
 * scripts and stylesheet (the viewer, the editor, the roadmap, telemetry, the
 * shell's styles) are made at run time under one name each, and a page asks
 * for them with its release (`?v=`), so they are kept per release.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, normalize, relative } from 'node:path';
import { Hono } from 'hono';
import { editorScript, engineScript, roadmapScript, telemetryScript, viewerScript } from '@vantage/render';
import type { AppContext } from '../context.ts';
import type { BlobStore } from '../blob/blob.ts';
import { assertKey } from '../blob/blob.ts';
import type { Db } from '../db/db.ts';
import type { HubEnv } from './env.ts';
import { shellCss } from './look.ts';
import { HUB_VERSION } from '../version.ts';

/** Where Vite builds the app. */
export const DIST = join(import.meta.dir, '..', '..', '..', 'app', 'dist');
/** Where the hub serves the app's built files. */
export const APP_ASSETS = '/app/';
/** How long a release's files stay after a newer release took over: a page left open this long without a move may need a reload to load a part it has not opened yet. */
const KEEP_DAYS = 30;
const BUILT = 'release-files/app/';
const OWN = 'release-files/v/';
const YEAR = 'public, max-age=31536000, immutable';

const TYPES: Readonly<Record<string, string>> = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json' };
const typeOf = (name: string): string => TYPES[name.slice(name.lastIndexOf('.'))] ?? 'application/octet-stream';

/** The hub's own files a page asks for with its release, each made at run time. */
type OwnFiles = Readonly<Record<string, () => string>>;
const OWN_FILES: OwnFiles = {
  'app.css': shellCss,
  'telemetry.js': telemetryScript,
  'viewer.js': viewerScript,
  'engine.js': engineScript,
  'editor.js': editorScript,
  'roadmap.js': roadmapScript,
};

/** Which release, build, and own files a copy publishes and serves: its own, unless a test names others. */
export interface ReleaseOf {
  readonly version?: string;
  readonly dist?: string;
  readonly own?: OwnFiles;
}

/** A key the file store takes, or none for a name it would refuse. */
function keyOf(prefix: string, name: string): string | undefined {
  try {
    assertKey(`${prefix}${name}`);
    return `${prefix}${name}`;
  } catch {
    return undefined;
  }
}

/** An own file's text, or none where this copy was run without building it. */
function made(make: () => string): string | undefined {
  try {
    return make();
  } catch {
    return undefined;
  }
}

/** The build's files a page may ask for, by their path under the build: no manifest, and no source maps, which only a person debugging reads, from the copy that built them. */
export function builtFiles(dist: string = DIST): string[] {
  if (!existsSync(dist)) return [];
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== '.vite') walk(path);
      } else if (!e.name.endsWith('.map') && keyOf(BUILT, relative(dist, path))) out.push(relative(dist, path));
    }
  };
  walk(dist);
  return out.sort();
}

/**
 * Publishes this release's files to the store and clears the releases retired
 * past KEEP_DAYS, with the files no release that stays names. One lock holds
 * every copy's publish and clearing in turn, so a copy never clears a file
 * another is publishing.
 */
export async function publishReleaseFiles(db: Db, blob: BlobStore, o: ReleaseOf = {}): Promise<{ readonly put: number; readonly cleared: readonly string[] }> {
  const version = o.version ?? HUB_VERSION;
  const dist = o.dist ?? DIST;
  const files = builtFiles(dist);
  return db.transaction(async (tx) => {
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.release-files'))");
    await tx.query('insert into release_files (version, files) values ($1, $2) on conflict (version) do update set files = excluded.files, retired_at = null', [version, files]);
    await tx.query('update release_files set retired_at = now() where version <> $1 and retired_at is null', [version]);
    const held = new Set(await blob.list('release-files/'));
    let put = 0;
    for (const f of files) {
      const key = `${BUILT}${f}`;
      if (held.has(key)) continue;
      await blob.put(key, readFileSync(join(dist, f)), typeOf(f));
      put++;
    }
    for (const [name, make] of Object.entries(o.own ?? OWN_FILES)) {
      const key = keyOf(OWN, `${version}/${name}`);
      const body = key && !held.has(key) ? made(make) : undefined;
      if (!key || body === undefined) continue;
      await blob.put(key, new TextEncoder().encode(body), typeOf(name));
      put++;
    }
    const gone = await tx.query<{ version: string }>(`delete from release_files where retired_at < now() - interval '${KEEP_DAYS} days' returning version`);
    if (gone.length) {
      const kept = new Set((await tx.query<{ files: string[] }>('select files from release_files')).flatMap((r) => r.files.map((f) => `${BUILT}${f}`)));
      for (const key of held) if (key.startsWith(BUILT) && !kept.has(key)) await blob.delete(key);
      for (const g of gone) for (const key of held) if (key.startsWith(`${OWN}${g.version}/`)) await blob.delete(key);
    }
    return { put, cleared: gone.map((g) => g.version) };
  });
}

/**
 * The app's built files and the hub's own, for any release the store keeps.
 * A file this copy built answers from its disk; another release's from the
 * store. One of a release the store lost answers this copy's file uncached,
 * so a page that got the wrong code gets the right one on its next load.
 */
export function releaseFileRoutes(ctx: Pick<AppContext, 'blob'>, o: ReleaseOf = {}): Hono<HubEnv> {
  const version = o.version ?? HUB_VERSION;
  const dist = o.dist ?? DIST;
  const app = new Hono<HubEnv>();
  for (const [name, make] of Object.entries(o.own ?? OWN_FILES)) {
    app.get(`/${name}`, async (c) => {
      const v = c.req.query('v');
      if (v === undefined) return c.body(make(), 200, { 'content-type': typeOf(name), 'cache-control': 'public, max-age=3600' });
      if (v === version) return c.body(make(), 200, { 'content-type': typeOf(name), 'cache-control': YEAR });
      const key = keyOf(OWN, `${v}/${name}`);
      const kept = key ? await ctx.blob.get(key) : undefined;
      if (kept) return c.body(new Uint8Array(kept), 200, { 'content-type': typeOf(name), 'cache-control': YEAR });
      return c.body(make(), 200, { 'content-type': typeOf(name), 'cache-control': 'no-store' });
    });
  }
  app.get(`${APP_ASSETS}*`, async (c) => {
    const rel = normalize(c.req.path.slice(APP_ASSETS.length));
    if (rel.startsWith('..') || rel.startsWith('/') || rel.startsWith('.vite')) return c.notFound();
    const path = join(dist, rel);
    if (existsSync(path)) return c.body(readFileSync(path), 200, { 'content-type': typeOf(rel), 'cache-control': YEAR });
    const key = keyOf(BUILT, rel);
    const kept = key ? await ctx.blob.get(key) : undefined;
    if (!kept) return c.notFound();
    return c.body(new Uint8Array(kept), 200, { 'content-type': typeOf(rel), 'cache-control': YEAR });
  });
  return app;
}
