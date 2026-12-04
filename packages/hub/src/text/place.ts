/**
 * Puts new Markdown above or below a part with no old text to match: a
 * section by its heading, a line range, or the whole text. The new text is
 * its own block, a blank line from its neighbours, unless it carries on a
 * list or a table they belong to.
 */
import type { Edit, Range } from '@vantage/mcp';
import { badRequest } from '../http.ts';

/** The edits that place text rather than swap it. */
export type PlaceOp = 'before' | 'after';

export const isPlace = (op: Edit['op']): op is PlaceOp => op === 'before' || op === 'after';

/** A line that is one entry of a list or a table, which the next entry follows with no blank line. */
const ENTRY = /^\s*([-*+]\s|\d+[.)]\s|\|)/;

const blank = (line: string | undefined): boolean => line === undefined || line.trim() === '';

/** Whether two lines sit together with no blank line between them. */
const together = (a: string | undefined, b: string | undefined): boolean => blank(a) || blank(b) || (ENTRY.test(a!) && ENTRY.test(b!));

/** `before` puts new above the part's first line; `after` below its last line that is not blank. With no part, the top or the end of the text. */
export function place(text: string, e: Edit & { op: PlaceOp }, range: Range | undefined): string {
  if (e.old !== undefined) throw badRequest('before and after take new and the part to put it by, not old');
  const add = (e.new ?? '').replace(/^\n+|\n+$/g, '');
  if (!add.trim()) throw badRequest('before and after put in new; give the text');
  const lines = text.split('\n');
  const first = range ? range.from - 1 : 0;
  let at = first;
  if (e.op === 'after') {
    at = range ? Math.min(range.to, lines.length) : lines.length;
    while (at > first && blank(lines[at - 1])) at--;
  }
  const block = add.split('\n');
  const prev = at > 0 ? lines[at - 1] : undefined;
  const next = lines[at];
  const out = [...(together(prev, block[0]) ? [] : ['']), ...block, ...(together(block[block.length - 1], next) ? [] : [''])];
  return [...lines.slice(0, at), ...out, ...lines.slice(at)].join('\n');
}
