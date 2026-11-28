/**
 * HTML slides (VAN-3033): a drawn slide's picture may be an HTML file the
 * author wrote, as for any slide software, which a renderer beside the hub
 * draws to a picture. These helpers find what a slide's markup names, so a
 * save keeps those files and the renderer gets them.
 */

/** Whether a slide's picture is HTML a renderer draws. */
export function isHtmlSlide(ref: string): boolean {
  return /\.html?$/i.test(ref);
}

const REF = /\b(?:src|href)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^"')]+)["']?\s*\)/gi;

/** The files a slide's markup or a stylesheet names by a path of its own folder: not a web address, a data address, or an anchor. */
export function htmlRefs(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(REF)) {
    const ref = (m[1] ?? m[2] ?? '').trim().split(/[?#]/)[0]!;
    if (!ref || /^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('/') || ref.startsWith('//')) continue;
    out.add(ref.replace(/^\.\//, ''));
  }
  return [...out];
}

/** A path from a folder, with `..` folded; undefined when it climbs above the root. */
export function joinPath(dir: string, ref: string): string | undefined {
  const parts = dir ? dir.split('/') : [];
  for (const p of ref.split('/')) {
    if (p === '' || p === '.') continue;
    if (p === '..') {
      if (!parts.length) return undefined;
      parts.pop();
    } else parts.push(p);
  }
  return parts.join('/');
}

/** Every file a slide needs beside its markup, followed through its stylesheets, by its path from the document's folder. */
export function slideFiles(path: string, read: (path: string) => Uint8Array | undefined): string[] {
  const seen = new Set<string>();
  const walk = (file: string): void => {
    const bytes = read(file);
    if (!bytes) return;
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    for (const ref of htmlRefs(new TextDecoder().decode(bytes))) {
      const at = joinPath(dir, ref);
      if (at === undefined || seen.has(at) || at === path) continue;
      seen.add(at);
      if (/\.css$/i.test(at)) walk(at);
    }
  };
  walk(path);
  return [...seen];
}
