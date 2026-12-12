/** The lines a part names in a thing's text: a heading in Markdown, a path in YAML, a definition in the schema, or a line range in any. */
import { countLines, headingOutline, lineRange, markdownRange, schemaPart, type Range } from '@vantage/mcp';
import { pathLines } from '../documents/edit.ts';
import { badRequest } from '../http.ts';
import type { TextThing } from './things.ts';
import { declaredViews } from './yaml-outline.ts';

export interface PartText {
  readonly text: string;
  /** The lines of the thing the text is, counting from 1; absent for a part that is not a run of lines. */
  readonly range?: Range;
  readonly total: number;
}

/** The part of a thing, or the whole of it when no part is named. Throws 400 naming how to list the parts when there is no such part. */
export function partOfThing(thing: TextThing, part: string | undefined): PartText {
  const total = countLines(thing.text);
  if (part === undefined) return { text: thing.text, range: { from: 1, to: total }, total };
  if (thing.kind === 'json') {
    const text = schemaPart(part);
    if (text === undefined) throw badRequest(`schema has no part ${part}; vantage_outline schema lists them`);
    return { text, total };
  }
  const range = frontRange(thing.text, part, total) ?? (thing.kind === 'yaml' ? (lineRange(part, total) ?? pathLines(thing.text, part) ?? declaredLines(thing.text, part)) : markdownRange(thing.text, part));
  if (!range) throw badRequest(`${thing.address} has no part ${part}; its parts: ${partsOf(thing).join(', ')}, or lines as L10-20`);
  return { text: thing.text.split('\n').slice(range.from - 1, range.to).join('\n'), range, total };
}

/** A view an `observe` block adds is read as the lines of the block that add it. */
function declaredLines(yaml: string, part: string): Range | undefined {
  if (!part.startsWith('views.')) return undefined;
  const id = part.slice('views.'.length);
  const v = declaredViews(yaml).find((d) => d.id === id);
  return v ? { from: v.from, to: v.to } : undefined;
}

/** The parts a thing's text has, as a read names them: its front matter and body when it has front matter, then its headings or its top keys. */
function partsOf(thing: TextThing): string[] {
  const front = frontLines(thing.text) ? ['card', 'body'] : [];
  const own = thing.kind === 'yaml' ? [...thing.text.matchAll(/^([A-Za-z_][\w-]*):/gm)].map((m) => m[1]!) : headingOutline(thing.text, 2).map((l) => l.trim().split(/\s+/)[0]!.slice(1));
  const named = [...new Set([...front, ...own])];
  return named.length > 20 ? [...named.slice(0, 20), `${named.length - 20} more (vantage_outline ${thing.address})`] : named.length ? named : ['none by name'];
}

/** The lines of a text's front matter, the `---` block it opens with. */
function frontLines(text: string): Range | undefined {
  const lines = text.split('\n');
  if (lines[0]?.trim() !== '---') return undefined;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  return end > 0 ? { from: 1, to: end + 1 } : undefined;
}

/** A thing with front matter reads its card (the front matter; also asked as header) and its body (the rest) as parts. */
function frontRange(text: string, part: string, total: number): Range | undefined {
  const front = frontLines(text);
  if (!front) return undefined;
  const name = part.toLowerCase();
  if (name === 'card' || name === 'header') return front;
  if (name === 'body' && front.to < total) return { from: front.to + 1, to: total };
  return undefined;
}
