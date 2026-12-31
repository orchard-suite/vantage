/**
 * Pictures as hrefs: URLs and data URLs pass through, files become data
 * URLs from an asset source. Nothing here touches a disk, so it runs in a
 * browser too.
 */
import type { StyleSource } from './style/style.ts';
import type { IconSource } from './icons/source.ts';
import type { DeckRows } from './deck/blocks.ts';
import type { AwaySource } from './away.ts';
import type { TemplateSource } from './doc-template.ts';
import type { KeyLinks } from '@vantage/model';
import { elsewhereDocument } from '@vantage/model/away';

export interface AssetSource {
  read(ref: string): Uint8Array | undefined;
  /** Where a reader fetches the file, in place of its bytes, when a host serves files by address (VAN-3039). */
  href?(ref: string): string | undefined;
}

export class MapAssetSource implements AssetSource {
  constructor(
    private readonly files: Readonly<Record<string, Uint8Array>>,
    private readonly hrefs: Readonly<Record<string, string>> = {},
  ) {}
  read(ref: string): Uint8Array | undefined {
    return this.files[ref];
  }
  href(ref: string): string | undefined {
    return this.hrefs[ref];
  }
}

/** What a render links the keys in its words through, when it is drawn for one reader or for a copy that leaves the hub (VAN-0005). */
export interface Linking {
  readonly keys?: KeyLinks;
}

/** What a render draws icons and pictures from. */
export interface Resources {
  readonly icons?: IconSource;
  readonly assets?: AssetSource;
}

/** The rows a deck's data sets hold where a source was read for them (VAN-3035), by the deck's view and the set's name. */
export interface DeckDataSource {
  get(view: string, set: string): DeckRows | undefined;
}

/** The pictures a renderer drew of a deck's HTML slides, as PNG bytes by the slide's path from the document's folder. */
export interface SlideSource {
  get(path: string): Uint8Array | undefined;
  /** Where a reader fetches the slide's picture, in place of its bytes (VAN-3039). */
  href?(path: string): string | undefined;
  /** Where a reader in the hub opens the slide's own page, shown live over its picture. */
  page?(path: string): string | undefined;
}

/** What a deck draws with beside icons and pictures: the styles it may name (VAN-3034), the rows its blocks read, and its drawn HTML slides. */
export interface DeckResources extends Resources, Linking {
  readonly styles?: StyleSource;
  readonly data?: DeckDataSource;
  readonly slides?: SlideSource;
  /** The other documents of the workspace a page or a slide may name (VAN-3040). */
  readonly away?: AwaySource;
  /** The page templates of spaces its pages were made from (VAN-3046); the ones Vantage ships need no source. */
  readonly templates?: TemplateSource;
}

const MIME: Record<string, string> = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** Content type from the file name; the picture formats a browser and the PNG renderer both draw. */
export function mimeOf(ref: string): string | undefined {
  return MIME[ref.slice(ref.lastIndexOf('.') + 1).toLowerCase()];
}

/** A film: a short silent recording a page plays where it stands. */
export const isFilm = (ref: string): boolean => /\.mp4$/i.test(ref);
/** The still a film shows before it plays: the picture of its own name beside it. */
export const stillOf = (film: string): string => film.replace(/\.mp4$/i, '.png');

/** Content type of any file a document may carry: a picture, or the Markdown of a doc view. */
export function fileTypeOf(ref: string): string | undefined {
  // A style's face is a TrueType file the hub measures and draws with (VAN-3034); a deck's rows may sit in a JSON file (VAN-3035).
  // An HTML slide and its stylesheets are kept as plain text: the hub serves an author's markup as a page only as the slide's own page, under its locked policy (VAN-3033).
  if (/\.(html?|css)$/i.test(ref)) return 'text/plain; charset=utf-8';
  if (isFilm(ref)) return 'video/mp4';
  return /\.md$/i.test(ref) ? 'text/markdown; charset=utf-8' : /\.ttf$/i.test(ref) ? 'font/ttf' : /\.otf$/i.test(ref) ? 'font/otf' : /\.woff2$/i.test(ref) ? 'font/woff2' : /\.woff$/i.test(ref) ? 'font/woff' : /\.json$/i.test(ref) ? 'application/json' : mimeOf(ref);
}

export const REMOTE = /^(https?:|data:)/;

export function dataUrl(mime: string, bytes: Uint8Array): string {
  // Where the runtime writes base64 itself, a large picture costs one string; else it is built in pieces.
  const direct = (bytes as Uint8Array & { toBase64?: () => string }).toBase64;
  if (direct) return `data:${mime};base64,${direct.call(bytes)}`;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(bin)}`;
}

/** A picture reference as an href: URLs and data URLs pass through, a file the source serves by address takes it, and any other file is inlined. Undefined when the file is missing or not a picture. */
export function assetHref(ref: string, assets: AssetSource | undefined): string | undefined {
  if (REMOTE.test(ref)) return ref;
  const mime = isFilm(ref) ? 'video/mp4' : mimeOf(ref);
  if (!mime) return undefined;
  const at = assets?.href?.(ref);
  if (at !== undefined) return at;
  const bytes = assets?.read(ref);
  return bytes ? dataUrl(mime, bytes) : undefined;
}

/** The viewer's address of another document, opened on a view and a box or heading in it; one of another workspace (`workspace/document`) is reached from the workspace above. */
export function awayHref(document: string, view?: string, target?: string): string {
  const at = view === undefined ? '' : `#${encodeURIComponent(view)}${target ? `/${encodeURIComponent(target)}` : ''}`;
  const path = elsewhereDocument(document) ? `../${document.split('/').map(encodeURIComponent).join('/')}` : encodeURIComponent(document);
  return `${path}${at}`;
}

/** An address with its percent escapes read; one that does not read stays as written. */
export function readable(href: string): string {
  try {
    return decodeURIComponent(href);
  } catch {
    return href;
  }
}
