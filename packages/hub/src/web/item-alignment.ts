/** How an item was weighed against its program's lines (VAN-3151), as its page draws it. */
import type { KeyLinks } from '@vantage/model';
import type { Alignment } from '../tracking/align.ts';
import { dayOf } from '../day.ts';
import type { Prose } from './desk-stage-model.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import { escapeHtml } from './html.ts';

export interface AlignmentModel {
  readonly words: string;
  readonly verdict: Alignment['verdict'];
  readonly stands: boolean;
  readonly line?: Prose;
  readonly brief: Prose;
}

/** An item's alignment as its page draws it. */
export function alignmentModel(key: string, a: Alignment, keys: KeyLinks): AlignmentModel {
  const verdict = a.verdict === 'fits' ? "It fits the program's lines" : 'It goes against a line of the program';
  return {
    words: `${verdict}, says ${a.by}, ${dayOf(a.at)}${a.current ? '' : '. It changed since, so this no longer stands'}.`,
    verdict: a.verdict,
    stands: a.current,
    ...(a.line ? { line: { html: `${keyedHtml(a.line.ref, keys)}: &ldquo;${escapeHtml(a.line.quote)}&rdquo;` } } : {}),
    brief: { html: bodyHtml(`${key}-al`, a.brief, keys) },
  };
}
