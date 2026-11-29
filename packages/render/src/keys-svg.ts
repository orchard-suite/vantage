/**
 * Keys in a picture's words (VAN-0005): each key a `<text>` shows that
 * names a thing the reader may open becomes a link inside the text, so a
 * box label, a slide's words, and a PDF page drawn from them link it. The
 * glyphs do not move: a link wraps the same letters.
 */
import { splitKeys, type KeyLinks } from '@vantage/model/keys';

const TEXT = /<text\b[^>]*>[\s\S]*?<\/text>/g;
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The words of one run of text, with each key that resolves as a link. */
function linkRun(words: string, links: KeyLinks): string {
  return splitKeys(words)
    .map((p) => {
      if ('text' in p) return p.text;
      const hit = links.get(p.key);
      return hit ? `<a class="v-key" href="${esc(hit.url)}">${p.key}</a>` : p.key;
    })
    .join('');
}

/** An SVG with every key in its words linked; a text that already holds a link is left as it is. */
export function linkSvgText(svg: string, links: KeyLinks | undefined): string {
  if (!links) return svg;
  return svg.replace(TEXT, (el) => (el.includes('<a ') ? el : el.replace(/>([^<]+)</g, (_m, words: string) => `>${linkRun(words, links)}<`)));
}
