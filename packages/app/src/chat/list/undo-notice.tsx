// upstream: t3code apps/web/src/components/sidebar/SidebarThreadUndoNotice.tsx@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The undo notice at the foot of a list: what the person just did, and a
 * button that undoes it. It is there only while it can still be undone; a
 * screen reader hears the same words. A notice says one thing in one line,
 * with one act.
 */
import type { ReactNode } from 'react';
import { CheckIcon, UndoIcon } from '../ui/icons.tsx';
import { undoSummary, useUndoNotice, type UndoStore } from './undo.ts';

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** The keys that undo too. */
const undoKeys = (mac = isMac()): string => (mac ? '⌘Z' : 'Ctrl+Z');

export const NOTICE_ACT = 'inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 px-0.75 text-accent-ink hover:underline md:min-h-6';

/** The foot's one line: a mark, its words, and what can be done about it. */
export function NoticeLine({ words, children }: { readonly words: string; readonly children: ReactNode }) {
  return (
    <div className="flex min-h-8 shrink-0 items-center gap-1.5 border-line border-t px-3 text-muted text-s">
      <CheckIcon className="size-3 shrink-0 text-accent-ink" />
      <span className="min-w-0 flex-1 truncate" title={words}>
        {words}
      </span>
      {children}
    </div>
  );
}

export function UndoNotice({ store, act }: { readonly store: UndoStore; readonly act?: (undo: () => void, label: ReactNode) => ReactNode }) {
  const notice = useUndoNotice(store);
  const words = notice ? undoSummary(notice) : '';
  const undo = () => void store.undoLatest();
  const label = (
    <>
      <UndoIcon className="size-3" />
      Undo
    </>
  );
  return (
    <>
      <span className="sr-only" aria-live="polite">
        {words}
      </span>
      {notice ? (
        <NoticeLine words={words}>
          {act?.(undo, label) ?? (
            <button type="button" title={`Undo  ${undoKeys()}`} className={NOTICE_ACT} onClick={undo}>
              {label}
            </button>
          )}
        </NoticeLine>
      ) : null}
    </>
  );
}
