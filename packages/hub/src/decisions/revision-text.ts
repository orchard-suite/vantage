/**
 * The content of a record as a pending revision compares it (VAN-3087):
 * its text form without what the hub keeps (its citation, dates, who
 * accepted it, what waits on it, and the back links other records keep),
 * and a short line diff of two such texts.
 */
import { diffLines } from 'diff';
import { parse as parseYaml, stringify } from 'yaml';
import { recordText } from '../text/record-text.ts';
import type { Decision } from './types.ts';

/** Header keys the hub keeps or works out, which no revision changes. */
/** A person's words are no revision's content: the hub keeps them whole for its deciders alone, and rewords them itself (VAN-0030). */
const KEPT = ['said', 'words', 'record', 'id', 'url', 'status', 'updated', 'promotion', 'revision', 'waits_on', 'accepted', 'unproven', 'challenges', 'amended_by', 'refined_by', 'departed_by', 'supersedes', 'superseded_by'];

/** The record's content as a revision sees it. */
export function contentText(d: Decision): string {
  return contentOf(recordText(d));
}

/** A record's text, or a content text kept before, as a revision compares it now. */
export function contentOf(text: string): string {
  const m = /^---\n([\s\S]*?)---\n([\s\S]*)$/.exec(text)!;
  const header = parseYaml(m[1]!) as Record<string, unknown>;
  for (const k of KEPT) delete header[k];
  return `---\n${stringify(header, { lineWidth: 0 })}---\n${m[2]}`;
}

/** The most lines a diff shows; a reader opens the record's page for the rest. */
export const DIFF_LINES = 80;

/** What changes from `base` to `next`, line by line: `- ` removed, `+ ` added, `  ` one line of context either side of a change. */
export function diffText(base: string, next: string): string[] {
  const out: string[] = [];
  const parts = diffLines(base, next);
  parts.forEach((part, i) => {
    const lines = part.value.replace(/\n$/, '').split('\n');
    if (part.added) out.push(...lines.map((l) => `+ ${l}`));
    else if (part.removed) out.push(...lines.map((l) => `- ${l}`));
    else {
      const head = i > 0;
      const tail = i < parts.length - 1;
      if (lines.length === 1) {
        if (head || tail) out.push(`  ${lines[0]}`);
      } else {
        if (head) out.push(`  ${lines[0]}`);
        if (head && tail && lines.length > 2) out.push('  ...');
        if (tail) out.push(`  ${lines[lines.length - 1]}`);
      }
    }
  });
  return out.length > DIFF_LINES ? [...out.slice(0, DIFF_LINES), `  ... and ${out.length - DIFF_LINES} more lines`] : out;
}
