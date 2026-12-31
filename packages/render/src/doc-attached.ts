/**
 * A file the text's own thing carries (a work item's picture or page), drawn
 * where the text embeds it by its bare name.
 */
import type MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';

/** A file the text's own thing carries, drawn where the text embeds it by name: a picture as itself, a page as a small copy of itself, any other file as a link. */
export interface AttachedFile {
  /** Where it opens. */
  readonly href: string;
  readonly show: 'image' | 'page' | 'link';
}
export type DocAttached = (name: string) => AttachedFile | undefined;

const SPACED = /^!\[([^\]\n]*)\]\(\s*([^\s()<>][^\n()<>"]* [^\n()<>"]*?)\s*\)/;

/** The name a picture's address writes, with its escapes read. */
function nameOf(src: string): string {
  try {
    return decodeURIComponent(src);
  } catch {
    return src;
  }
}

/** Whether the token at `i` stands inside a link, where another link may not open. */
export const linkedAt = (tokens: readonly Token[], i: number): boolean => tokens.slice(0, i).reduce((n, t) => n + (t.type === 'link_open' ? 1 : t.type === 'link_close' ? -1 : 0), 0) > 0;

/** A file of the text's own thing, drawn in place: pressed, it opens whole. Nothing in a page runs. */
function embedded(f: AttachedFile, says: string, inLink: boolean, esc: (s: string) => string): string {
  const words = esc(says);
  const drawn = f.show === 'image' ? `<img class="v-file" src="${esc(f.href)}" alt="${words}" loading="lazy">` : f.show === 'page' ? `<span class="v-shown-page"><iframe src="${esc(f.href)}" sandbox="" loading="lazy" tabindex="-1" aria-hidden="true" referrerpolicy="no-referrer"></iframe></span><span class="v-shown-says">${words}</span>` : words;
  return inLink ? drawn : `<a class="${f.show === 'link' ? 'v-shown-link' : 'v-shown'}" href="${esc(f.href)}" target="_blank" rel="noopener">${drawn}</a>`;
}

/** The picture a text embeds from its thing's files; undefined when the thing holds none of that name. */
export function attachedHtml(attached: DocAttached, src: string, alt: string, inLink: boolean, esc: (s: string) => string): string | undefined {
  const name = nameOf(src);
  const file = attached(name);
  return file && embedded(file, alt || name, inLink, esc);
}

/** A file's name may hold spaces, which a picture's address may not: a name the thing carries is read as written. */
export function attachedRule(md: MarkdownIt): void {
  md.inline.ruler.before('image', 'attached', (state, silent) => {
    const attached = (state.env as { readonly attached?: DocAttached }).attached;
    if (!attached || !state.src.startsWith('![', state.pos)) return false;
    const m = SPACED.exec(state.src.slice(state.pos));
    if (!m || !attached(m[2]!)) return false;
    if (!silent) {
      const t = state.push('image', 'img', 0);
      t.attrs = [['src', encodeURIComponent(m[2]!)], ['alt', '']];
      t.content = m[1]!;
      const words = new state.Token('text', '', 0);
      words.content = m[1]!;
      t.children = [words];
    }
    state.pos += m[0].length;
    return true;
  });
}
