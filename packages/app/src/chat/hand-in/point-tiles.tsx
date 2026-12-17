/**
 * What a message points at (VAN-5076), shown in its bubble as a card for
 * each thing: an email by its subject and sender, a page by its address, an
 * item by its key. The lines Sprout reads to reach them are never shown.
 */
import type { GoPoints } from '../../../../hub/src/go/acts.ts';
import { Icon } from '../../kit/icon.tsx';
import { cn } from '../ui/cn.ts';

export function PointTiles({ points, className }: { readonly points: GoPoints; readonly className?: string | undefined }) {
  return (
    <ul className={cn('m-0 flex list-none flex-col gap-1 p-0', className)} data-chat-points="true">
      {points.mail ? (
        <li className="flex min-w-0 items-start gap-2 rounded-l border border-line2 bg-raise px-2.5 py-2 text-s">
          <Icon name="inbox" size={14} className="mt-0.5 shrink-0 text-muted" />
          <span className="min-w-0">
            <span className="block truncate font-medium text-ink">{points.subject ?? 'An email'}</span>
            {points.from ? <span className="block truncate text-muted">From {points.from}</span> : null}
          </span>
        </li>
      ) : null}
      {points.url ? (
        <li className="flex min-w-0 items-center gap-2 rounded-l border border-line2 bg-raise px-2.5 py-2 text-s">
          <Icon name="link" size={14} className="shrink-0 text-muted" />
          <a href={points.url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-ink hover:underline">
            {points.url}
          </a>
        </li>
      ) : null}
      {points.item ? (
        <li className="flex min-w-0 items-center gap-2 rounded-l border border-line2 bg-raise px-2.5 py-2 text-s">
          <Icon name="record" size={14} className="shrink-0 text-muted" />
          <span className="min-w-0 truncate text-ink">{points.item}</span>
        </li>
      ) : null}
    </ul>
  );
}
