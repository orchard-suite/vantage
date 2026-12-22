/**
 * An HTML slide as one page that carries all it draws (VAN-3033): each
 * stylesheet, picture, and face the slide names from its own folder is
 * written into the page as a data address, and the slide font set is
 * named at its head. A reader's browser shows this page live, in a locked
 * frame, and the renderer draws the same page to a picture, so the two
 * are one drawing. The set's faces are named at `SLIDE_FONT_BASE`, a path
 * from the root: the hub serves them there, and the renderer keeps the
 * same files at that path on its own disk.
 */
import { dataUrl, mimeOf } from '../hrefs.ts';
import { slideFontCss } from '../fonts.ts';
import { joinPath } from './html.ts';

/** Where the slide font set is named from: a path from the root, the same for the hub and the renderer. */
export const SLIDE_FONT_BASE = '/assets/fonts/';

const REF = /\b(src|href)(\s*=\s*)(["'])([^"']+)\3|url\(\s*(["']?)([^"')]+)\5\s*\)/gi;

/** The type a slide's own file is carried as; undefined leaves its reference as written. */
function typeOf(path: string): string | undefined {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'css') return 'text/css';
  if (ext === 'woff2' || ext === 'woff' || ext === 'ttf' || ext === 'otf') return `font/${ext}`;
  return mimeOf(path);
}

function folderOf(path: string): string {
  return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

/** A text with every file it names from its own folder written in; a stylesheet's own names are written in first, from its folder. */
function carried(text: string, dir: string, read: (path: string) => Uint8Array | undefined, inside: ReadonlySet<string>): string {
  const address = (ref: string): string | undefined => {
    const [path, rest] = splitRef(ref.trim());
    if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith('/') || path.startsWith('#')) return undefined;
    const at = joinPath(dir, path.replace(/^\.\//, ''));
    const type = at === undefined ? undefined : typeOf(at);
    const bytes = at === undefined || type === undefined || inside.has(at) ? undefined : read(at);
    if (!bytes || at === undefined || type === undefined) return undefined;
    if (type !== 'text/css') return `${dataUrl(type, bytes)}${rest}`;
    const css = carried(new TextDecoder().decode(bytes), folderOf(at), read, new Set([...inside, at]));
    return dataUrl('text/css', new TextEncoder().encode(css));
  };
  return text.replace(REF, (all, attr: string | undefined, eq: string, q: string, ref: string | undefined, uq: string, uref: string | undefined) => {
    if (attr !== undefined && ref !== undefined) {
      const to = address(ref);
      return to === undefined ? all : `${attr}${eq}${q}${to}${q}`;
    }
    const to = uref === undefined ? undefined : address(uref);
    // Unquoted: a data address holds no quote or bracket, and the url may sit inside a quoted style attribute.
    return to === undefined ? all : `url(${to})`;
  });
}

/** A reference split into its path and what follows it: a query is dropped, a fragment kept. */
function splitRef(ref: string): [string, string] {
  const hash = ref.indexOf('#');
  const fragment = hash >= 0 ? ref.slice(hash) : '';
  const path = (hash >= 0 ? ref.slice(0, hash) : ref).split('?')[0]!;
  return [path, fragment];
}

/** Text put at the start of a page's head: after `<head>`, else after its doctype, else first. */
function atHead(html: string, text: string): string {
  const head = /<head\b[^>]*>/i.exec(html);
  if (head) return `${html.slice(0, head.index + head[0].length)}${text}${html.slice(head.index + head[0].length)}`;
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? `${doctype[0]}${text}${html.slice(doctype[0].length)}` : `${text}${html}`;
}

/** The page an HTML slide is shown and drawn as; undefined when the document does not carry the slide. */
export function slidePage(path: string, read: (path: string) => Uint8Array | undefined): string | undefined {
  const bytes = read(path);
  if (!bytes) return undefined;
  const html = carried(new TextDecoder().decode(bytes), folderOf(path), read, new Set([path]));
  return atHead(html, `<style>${slideFontCss(SLIDE_FONT_BASE)}</style>`);
}
