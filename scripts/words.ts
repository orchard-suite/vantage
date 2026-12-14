/**
 * Vantage's words (VAN-0013): the glossary in the guide, and the prose a
 * person or an agent reads in Markdown. `words.test.ts` holds the app, the
 * hub, the guide, and the skills to the words the glossary retires.
 */

/** One retired word, and how it is matched. */
export interface Retired {
  readonly word: string;
  readonly pattern: RegExp;
}

const SECTION = /^## Vantage's words \{#vantages-words\}$/m;

/** The glossary section of the guide, from its heading to the next `## `. */
export function glossary(guide: string): string {
  const at = guide.search(SECTION);
  if (at < 0) throw new Error("the guide has no ## Vantage's words section");
  const rest = guide.slice(at + 1);
  const end = rest.search(/^## /m);
  return end < 0 ? rest : rest.slice(0, end);
}

/**
 * Every word a `Replaces:` line retires. A word written with a capital (a
 * page's name, such as Desk) matches only that case; the rest match any. A
 * word joined to a path, a field, or a hyphenated name (`workspace/document`,
 * `workspace:shop`, `outcome:`), or written in code font, is a name a file
 * or a call types, and stays.
 */
export function retired(guide: string): Retired[] {
  const words = new Set<string>();
  for (const m of glossary(guide).matchAll(/^- \*\*Replaces:\*\* (.+)$/gm)) for (const w of m[1]!.split(',')) words.add(w.trim());
  return [...words].sort().map((word) => ({ word, pattern: new RegExp(`(?<![/.$#:_\\w?=\`-])${word.replace(/[-]/g, '\\-')}s?(?![/=_\\w\`-]|:\\S|\\.\\w|\\.\\$|\\. …)`, /^[A-Z]/.test(word) ? '' : 'i') }));
}

/** One line of prose, where it sits. */
export interface ProseLine {
  readonly line: number;
  readonly text: string;
}

/** The prose of a Markdown text: no fenced block, inline code, link target, anchor, or HTML tag; the glossary left out. */
export function proseLines(markdown: string): ProseLine[] {
  const out: ProseLine[] = [];
  let fence = false;
  let inGlossary = false;
  markdown.split('\n').forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      return;
    }
    if (fence) return;
    if (/^## /.test(raw)) inGlossary = SECTION.test(raw);
    if (inGlossary) return;
    const text = raw.replace(/`+[^`]*`+|\]\([^)]*\)|\{#[^}]*\}|<[^>]+>/g, ' ');
    if (text.trim()) out.push({ line: i + 1, text });
  });
  return out;
}
