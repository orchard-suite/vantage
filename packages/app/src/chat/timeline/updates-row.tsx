/**
 * The one line that stands for the updates between two messages, and the
 * pill that names a new one while the reader is higher up (VAN-5041 point
 * 15). Closed, the line counts them by kind. The chat's own rows.
 */
import { use } from 'react';
import { cn } from '../ui/cn.ts';
import { ChevronRightIcon } from '../ui/icons.tsx';
import { NewUpdateCtx } from './use-new-update.ts';
import type { NamedUpdate, UpdatesRow as Row } from './update-fold.ts';
import { MARKS, UpdateMark } from './update-rows.tsx';
import type { UpdateTone } from './news-rows.ts';
import { formatChatTimestampTooltip } from './timestamp-format.ts';

const ARRIVES = 'transition-[opacity,translate] duration-(--d-2) ease-out starting:translate-y-1.5 starting:opacity-0 motion-reduce:transition-none';

const said = ({ what, n }: Row['counts'][number]): string => (what === 'checked' ? `${n} with nothing new` : `${n} ${what}`);
const TONES: Partial<Record<Row['counts'][number]['what'], UpdateTone>> = { stopped: 'bad', shipped: 'ok' };

function Name({ update }: { readonly update: NamedUpdate }) {
  return (
    <>
      <span className={cn('me-1.5 font-semibold', MARKS[update.tone].word)}>{update.word}</span>
      <span className="text-ink">{update.title}</span>
    </>
  );
}

export function UpdatesRow({ row, onToggle }: { readonly row: Row; readonly onToggle: (fold: string) => void }) {
  const fresh = use(NewUpdateCtx);
  // One settled the moment it came has nothing left to say.
  const now = !row.expanded && row.newest?.id === fresh && row.newest.tone !== 'was' ? row.newest : undefined;
  return (
    <div className="border-line border-t pt-1">
      <button type="button" aria-expanded={row.expanded} data-scroll-anchor-ignore title={formatChatTimestampTooltip(row.at)} onClick={() => onToggle(row.opens)} className="flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-m border-0 bg-transparent px-1 py-1.25 text-left font-sans text-m text-muted hover:bg-hover pointer-coarse:min-h-11">
        <UpdateMark tone={now?.tone ?? TONES[row.counts[0]?.what ?? 'settled'] ?? 'was'} />
        <span key={now?.id ?? 'counts'} className={cn('min-w-0 flex-1 truncate', fresh && ARRIVES)}>
          {now ? <Name update={now} /> : row.counts.map((c, i) => (
            <span key={c.what}>
              {i ? ', ' : ''}
              <span className={cn(TONES[c.what] && 'font-semibold', c.what === 'stopped' ? 'text-bad-ink' : c.what === 'shipped' && 'text-ink')}>{said(c)}</span>
            </span>
          ))}
        </span>
        <ChevronRightIcon className={cn('size-3.5 shrink-0', row.expanded && 'rotate-90')} />
      </button>
    </div>
  );
}

/** Names a new update over the message box, `bottom` pixels up; a press goes to it. */
export function UpdatePill({ update, bottom, onGo }: { readonly update: NamedUpdate; readonly bottom: number; readonly onGo: () => void }) {
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 z-30 flex justify-center px-4 py-1.5" style={{ bottom }}>
      <button key={update.id} type="button" onPointerDown={(e) => e.preventDefault()} onClick={onGo} className={cn('pointer-events-auto flex min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-pill border border-line2 bg-raise py-1.5 ps-2 pe-3.5 font-sans text-m shadow-2 pointer-coarse:min-h-11', ARRIVES)}>
        <UpdateMark tone={update.tone} />
        <span className="min-w-0 truncate"><Name update={update} /></span>
      </button>
    </div>
  );
}
