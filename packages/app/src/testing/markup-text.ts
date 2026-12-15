/**
 * A page's markup as the words a reader sees, top to bottom, for a reader
 * with no browser: the daily cold reader (VAN-0014 point 10). A button
 * reads as `[its label]`, a box as `(box: its hint)`, and a picture as
 * nothing. A fold that is shut shows its heading alone, as on the page. A
 * part the page names for a screen reader leads with that name, a struck
 * value reads as crossed out, and a term sits on one line with its value.
 */
const BLOCK = 'p|div|li|ul|ol|h[1-6]|tr|table|section|header|footer|label|summary|details|dt|dd|form|article|nav|aside|main|blockquote|pre|figure';
const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/** A fold with no fold inside it: shut, or open. */
const SHUT = /<details\b(?![^>]*\sopen\b)[^>]*>((?:(?!<details\b)[\s\S])*?)<\/details>/;
const OPEN = /<details\b[^>]*\sopen\b[^>]*>((?:(?!<details\b)[\s\S])*?)<\/details>/;

/** Each fold as the reader sees it: a shut one is its heading, an open one its heading and what is under it. */
function folds(html: string): string {
  let out = html;
  for (;;) {
    const shut = SHUT.exec(out);
    const open = shut ? undefined : OPEN.exec(out);
    if (shut) {
      const heading = /<summary\b[^>]*>([\s\S]*?)<\/summary>/.exec(shut[1]!)?.[1] ?? '';
      // A fold with no words on it is a picture to press: nothing a reader of words sees.
      out = out.replace(shut[0], () => (heading.replace(/<[^>]+>/g, '').trim() ? `<div>${heading} (folded shut)</div>` : ''));
    }
    else if (open) out = out.replace(open[0], () => `<div>${open[1]!}</div>`);
    else return out;
  }
}

export function markupText(html: string): string {
  const text = folds(html.replace(/<(svg|style|script|template)\b[\s\S]*?<\/\1>/g, ''))
    // Initials inside a face are the picture, not words.
    .replace(/<span aria-hidden="true">[^<]*<\/span>/g, '')
    .replace(/<s>([^<]*)<\/s>/g, '$1 (crossed out), now ')
    .replace(/<\/dt>\s*<dd\b[^>]*>/g, ': ')
    .replace(/<(section|nav|ol|ul)\b[^>]*\saria-label="([^"]*)"[^>]*>/g, '\n$2:\n')
    // Links side by side are separate things.
    .replace(/<\/a>(?=<a\b)/g, '</a> · ')
    .replace(/<(input|textarea)\b[^>]*>(?:[\s\S]*?<\/textarea>)?/g, (tag) => (attr(tag, 'type') === 'hidden' ? '' : `\n(box: ${attr(tag, 'placeholder') ?? attr(tag, 'aria-label') ?? 'write here'})\n`))
    .replace(/<button\b([^>]*)>([\s\S]*?)<\/button>/g, (_all, open: string, inner: string) => {
      const label = inner.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || attr(` ${open}`, 'aria-label') || attr(` ${open}`, 'title') || '';
      return label ? `\n[${label}]\n` : '';
    })
    .replace(/<br\s*\/?>/g, '\n')
    .replace(new RegExp(`</?(?:${BLOCK})\\b[^>]*>`, 'g'), '\n')
    .replace(/<\/(?:td|th)>/g, ' | ')
    // Two inline parts side by side are two words to a reader, with the space the page's styles draw between them.
    .replace(/<\/(?:span|a|b|strong|time|small|code|kbd|i|em)>(?=<|[A-Za-z0-9])/g, ' ')
    .replace(/(?<=[A-Za-z0-9.,:?!])<(?=(?:span|a|b|strong|time|small|code|kbd)\b)/g, ' <')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
      if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? all;
      const n = code[1]?.toLowerCase() === 'x' ? Number.parseInt(code.slice(2), 16) : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    });
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}
