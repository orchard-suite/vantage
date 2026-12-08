// upstream: t3code apps/web/src/components/sidebar/SidebarThreadUndoNotice.tsx@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The undo notice at the foot of the list: a short line and a button, in
 * space of its own so it never moves or covers a row. It fades out when the
 * notice ends; a screen reader hears the whole sentence.
 */
import { useState } from 'react';
import { cn } from '../ui/cn.ts';
import { UndoIcon } from '../ui/icons.tsx';
import { undoShortSummary, undoSummary, useUndoNotice, type UndoStore } from './undo.ts';

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The button's words, with the keys that undo too. */
export const undoLabel = (mac = isMac()): string => (mac ? 'Undo ⌘Z' : 'Undo Ctrl+Z');

export function UndoNotice({ store }: { readonly store: UndoStore }) {
  const notice = useUndoNotice(store);
  const summary = notice ? undoShortSummary(notice) : null;
  // Keeps the last words on screen while they fade, then unmounts when the fade ends.
  const [shown, setShown] = useState(summary);
  if (summary && summary !== shown) setShown(summary);
  const text = summary ?? shown;
  return (
    <div className="flex h-7 shrink-0 items-center border-line border-t px-3">
      <span className="sr-only" aria-live="polite">
        {notice ? undoSummary(notice) : ''}
      </span>
      {text ? (
        <div
          aria-hidden={!summary}
          inert={!summary}
          onTransitionEnd={(e) => {
            if (!summary && e.target === e.currentTarget) setShown(null);
          }}
          className={cn('flex min-w-0 flex-1 items-center gap-1 whitespace-nowrap text-muted text-xs transition-opacity duration-(--d-1) starting:opacity-0', !summary && 'opacity-0')}
        >
          <span className="truncate">{text}</span>
          <button type="button" className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-sans text-accent-ink text-xs hover:underline" onClick={() => void store.undoLatest()}>
            <UndoIcon className="size-3" />
            {undoLabel()}
          </button>
        </div>
      ) : null}
    </div>
  );
}
