/** A plain stand-in for a question Sprout asked: one line, until the feature that draws it is built. */
import type { TimelineRowOf } from './rows.ts';

export function AskRow({ row }: { readonly row: TimelineRowOf<'ask'> }) {
  return (
    <div className="flex items-center gap-2 px-1 text-muted text-s" data-row="ask">
      {row.entry.answer === undefined ? 'Sprout asked a question.' : 'Sprout asked a question, and it was answered.'}
    </div>
  );
}
