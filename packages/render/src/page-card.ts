/**
 * A page as a workspace card shows it (VAN-3041): its first heading and the
 * opening of its prose, so a card says what the page is about instead of
 * showing an empty canvas. Runs anywhere: it reads the page's own HTML.
 */
import { RULES } from '@vantage/layout';
import type { Theme } from './theme.ts';

const C = RULES.pageCard;

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The text of HTML: tags dropped, entities read, space folded. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words into lines of at most `width` characters, the last cut with an ellipsis when the text runs on. */
function lines(text: string, width: number, most: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = '';
      if (out.length === most) break;
    }
    line = line ? `${line} ${word}` : word;
  }
  if (out.length < most && line) out.push(line);
  else if (out.length === most) out[most - 1] = `${out[most - 1]!.replace(/[\s.,;:]+$/, '')}…`;
  return out;
}

/** The card's picture: the page's first heading, else its title, over the start of its prose. */
export function pageCard(title: string, html: string, theme: Theme): string {
  const heading = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/.exec(html);
  const head = heading ? textOf(heading[1]!) || title : title;
  const body = lines(textOf(heading ? html.slice(heading.index + heading[0].length) : html), C.chars, C.lines);
  const top = C.pad + C.titleLine;
  const text = body.map((l, i) => `<text x="${C.pad}" y="${top + C.gap + (i + 1) * C.bodyLine}" font-size="${C.body}" fill="${theme.muted}">${esc(l)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${C.width}" height="${C.height}" viewBox="0 0 ${C.width} ${C.height}"><style>text{font-family:${theme.fontFamily};}</style><rect width="${C.width}" height="${C.height}" fill="${theme.canvas}"/><text x="${C.pad}" y="${top}" font-size="${C.title}" font-weight="600" fill="${theme.ink}">${esc(head)}</text>${text}</svg>`;
}
