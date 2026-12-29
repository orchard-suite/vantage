/**
 * What an admin had Sprout tell the person (VAN-5021 point 19): a problem
 * they met is fixed, an app needs their sign-in, their limit moved. It is
 * no answer and starts no turn, so it stands as a quiet line of its own,
 * with one link at most. The chat's own row: T3 Code tells nobody anything.
 */
import { use } from 'react';
import { InfoIcon } from '../ui/icons.tsx';
import { OpenThingCtx } from './made-row.tsx';
import type { TimelineRowOf } from './rows.ts';

export function NoteRow({ row }: { readonly row: TimelineRowOf<'note'> }) {
  const open = use(OpenThingCtx);
  const { text, link } = row.entry;
  return (
    <section className="flex items-start gap-2.5 rounded-l border border-line bg-raise px-3.5 py-3 text-ink2 text-m" data-row="note" aria-label="From the people who run Sprout">
      <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted" />
      <p className="m-0 min-w-0 whitespace-pre-line [overflow-wrap:anywhere]">
        {text}
        {link ? (
          <>
            {' '}
            <a
              href={link.href}
              className="font-medium text-accent-ink underline underline-offset-2"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || !link.href.startsWith('/')) return;
                e.preventDefault();
                open(link.href);
              }}
            >
              {link.label}
            </a>
          </>
        ) : null}
      </p>
    </section>
  );
}
