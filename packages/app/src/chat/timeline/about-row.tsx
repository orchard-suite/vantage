/**
 * The card a conversation was opened from (VAN-5039): its thing, linked,
 * and what the card showed, folded behind one line. Sprout read the same
 * words before the person's first message. Opening it moved nothing,
 * unless it is the item's run or step, which works it.
 */
import { ChatMarkdown } from '../markdown/chat-markdown.tsx';
import type { TimelineRowOf } from './rows.ts';

export function AboutRow({ row }: { readonly row: TimelineRowOf<'about'> }) {
  const a = row.entry.about;
  return (
    <section className="mx-auto w-full max-w-(--chat-content-max-width) rounded-l border border-line bg-panel px-4 py-3 text-s" aria-label={`Opened from ${a.title}`}>
      <p className="m-0 text-muted">
        Opened from{' '}
        <a className="font-medium text-accent-ink no-underline hover:underline" href={a.href}>
          {a.title}
        </a>
        {a.works ? '. This conversation works it.' : '. Asking moves nothing and wakes nothing.'}
      </p>
      <details className="mt-1">
        <summary className="cursor-pointer text-muted">What the card showed, which Sprout read first</summary>
        <ChatMarkdown text={a.text} />
      </details>
    </section>
  );
}
