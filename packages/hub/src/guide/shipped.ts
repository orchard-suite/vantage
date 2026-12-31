/**
 * Vantage's own guide, which ships in each release beside the code it
 * describes: the hub reads the guide of the version it runs, so an answer
 * from it is true of the hub that gives it. Its films and
 * pictures ship with it, taken by the change that shows them; a page being
 * written stands without the ones not taken yet. The
 * release's own feature list ships with it, and says each feature's doors.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isFilm, stillOf } from '@vantage/render';
import { parse } from 'yaml';
import { z } from 'zod';
import { HUB_VERSION } from '../version.ts';
import { guideBook, guideFile, SHIPPED_HREF, type GuideBook } from './book.ts';

const ROOT = join(import.meta.dir, '..', '..', '..', '..');
const DIR = join(ROOT, 'guide');
export const SHIPPED_KEY = 'help';
/** Where a reader fetches a file of the shipped guide. */
export const SHIPPED_FILES = '/assets/guide/';

function filesUnder(dir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) out[relative(dir, join(e.parentPath, e.name))] = readFileSync(join(e.parentPath, e.name));
  }
  return out;
}

/** What a page fetches by its address, never carried in it. */
const FETCHED = /^(films|pictures)\/|^slides\/[^/]+\.html$/;

let held: { readonly book: GuideBook; readonly files: Readonly<Record<string, Uint8Array>> } | undefined;

function load(): NonNullable<typeof held> {
  if (held) return held;
  const files = filesUnder(DIR);
  const yaml = files['guide.vantage.yaml'];
  if (!yaml) throw new Error(`this copy of Vantage ships no guide at ${DIR}`);
  // A film or a picture the release could not make is cut from its page, never drawn as missing.
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.endsWith('.md')) continue;
    const text = new TextDecoder().decode(bytes);
    files[path] = new TextEncoder().encode(text.replace(/^[ \t]*!\[[^\]\n]*\]\(([^)\s]+)\)\n?/gm, (all, src: string) => (!/^(films|pictures)\//.test(src) || files[src] ? all : '')));
  }
  const hrefs = Object.fromEntries(Object.keys(files).filter((f) => FETCHED.test(f)).map((f) => [f, `${SHIPPED_FILES}${f}?v=${encodeURIComponent(HUB_VERSION)}`]));
  const book = guideBook({ key: SHIPPED_KEY, address: SHIPPED_KEY, href: SHIPPED_HREF, version: HUB_VERSION, yaml: new TextDecoder().decode(yaml), files, hrefs });
  if (!book) throw new Error('the shipped guide does not load');
  held = { book, files };
  return held;
}

export const shippedGuide = (): GuideBook => load().book;
/** A film, a picture, or a slide of the shipped guide, as a browser asks for it. */
export const shippedFile = (path: string): Uint8Array | undefined => guideFile(load().book, path);
/** The still of a page's first film, for a card that shows it before it plays. */
export const firstFilm = (text: string): { readonly film: string; readonly still: string; readonly says: string } | undefined => {
  const m = [...text.matchAll(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g)].find((x) => isFilm(x[2]!));
  return m && { film: m[2]!, still: stillOf(m[2]!), says: m[1]! };
};

const Surfaces = z.object({ api: z.array(z.string()).optional(), pages: z.array(z.string()).optional(), tools: z.array(z.string()).optional(), commands: z.array(z.string()).optional(), jobs: z.array(z.string()).optional() });
const Declared = z.object({
  service: z.string(),
  program: z.string(),
  domains: z.array(z.object({ id: z.string(), title: z.string() }).loose()),
  features: z.array(z.object({ id: z.string(), title: z.string(), domain: z.string(), status: z.string(), surfaces: Surfaces.optional() }).loose()),
}).loose();
export type DeclaredFeature = z.output<typeof Declared>['features'][number];

let declared: z.output<typeof Declared> | undefined;
/** What this release declares it does: its domains, and each feature with every door to it. */
export function shippedFeatures(): z.output<typeof Declared> {
  declared ??= Declared.parse(parse(readFileSync(join(ROOT, 'orrery.yaml'), 'utf8')));
  return declared;
}

/** A feature's key in a catalog: the service that builds it, then its id (ORC-1011). */
export const shippedFeatureKey = (id: string): string => `${shippedFeatures().service}/${id}`;
