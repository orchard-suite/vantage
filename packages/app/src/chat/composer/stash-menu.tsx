// upstream: t3code apps/web/src/components/chat/ComposerStashMenu.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The stash's tab on the box's shoulder, and the drawer it opens: each
 * stashed draft as one line, newest first. Up and Down move the highlight,
 * Enter restores it, Mod+Backspace deletes it, and Escape closes the
 * drawer, from the box or the drawer. The window hears these keys first, so
 * the open drawer wins over the box's own keys.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { BookmarkIcon, CloseIcon, RecordIcon } from '../ui/icons.tsx';
import { quotesToPlainText } from '../../../../hub/src/sprout/quotes.ts';
import { splitPromptIntoComposerSegments } from './mentions.ts';
import type { PromptStashEntry } from './stash-store.ts';
import { markdownProseDirection } from '../markdown/text-direction.ts';

const SNIPPET_MAX_CHARS = 90;
const COMPOSER_TEXTBOX_SELECTOR = 'textarea, [role="textbox"]';
const snippetGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const STASH_BADGE = '[data-prompt-stash-badge="true"]';

// A stash action can close the drawer before the held key stops repeating.
function suppressHeldKey(key: 'Backspace' | 'Enter', composer: HTMLElement | null): void {
  const held = new AbortController();
  const capture = { capture: true, signal: held.signal };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== key) return;
    // A fresh press also clears the listener if the browser missed the keyup.
    if (event.type === 'keyup' || !event.repeat) {
      held.abort();
      return;
    }
    if (!(event.target instanceof Node && composer?.contains(event.target))) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener('keydown', onKey, capture);
  window.addEventListener('keyup', onKey, capture);
  window.addEventListener('blur', () => held.abort(), { signal: held.signal });
}

/** The entry as one line: its mentions by their addresses, cut at a whole letter. */
export function stashEntrySnippet(entry: PromptStashEntry): string {
  const plain = splitPromptIntoComposerSegments(quotesToPlainText(entry.prompt))
    .map((segment) => (segment.type === 'text' ? segment.text : segment.type === 'citation' ? segment.source : `@${segment.address}`))
    .join('')
    .trim()
    .replace(/\s+/g, ' ');
  if (plain.length === 0) return '(empty)';
  if (plain.length <= SNIPPET_MAX_CHARS) return plain;
  const end = snippetGraphemes.segment(plain).containing(SNIPPET_MAX_CHARS)?.index ?? SNIPPET_MAX_CHARS;
  return `${plain.slice(0, end).trimEnd()}…`;
}

const STEPS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ['second', 60],
  ['minute', 60],
  ['hour', 24],
  ['day', 7],
  ['week', 4.35],
  ['month', 12],
  ['year', Number.POSITIVE_INFINITY],
];
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' });

/** How long ago, as "5 min. ago". */
export function stashedAgo(createdAt: string, now: number = Date.now()): string {
  let amount = (Date.parse(createdAt) - now) / 1000;
  for (const [unit, size] of STEPS) {
    if (Math.abs(amount) < size) return relative.format(Math.round(amount), unit);
    amount /= size;
  }
  return '';
}

const CARD = 'border border-line2 bg-raise text-s';
const ROW = 'flex min-h-6 w-full min-w-0 items-center gap-1';
const ICON = 'flex w-6 flex-none items-center justify-center text-muted [&_svg]:size-3';

/** The tab on the box's shoulder: how many drafts wait, and the drawer's toggle. */
export function ComposerStashBadge({ count, menuOpen, pulseKey, onToggleMenu }: { readonly count: number; readonly menuOpen: boolean; readonly pulseKey: number; readonly onToggleMenu: () => void }) {
  if (count === 0) return null;
  return (
    <div data-composer-shoulder-tab="true" className={cn(CARD, 'ms-auto w-max rounded-t-xl border-b-0 px-1 pt-1 pb-4')}>
      <button
        type="button"
        data-prompt-stash-badge="true"
        aria-label={`Stashed prompts: ${count}. Open stash.`}
        aria-expanded={menuOpen}
        className={cn(ROW, 'cursor-pointer rounded-s pe-2 transition-colors duration-(--d-2)', menuOpen ? 'pointer-events-none text-ink' : 'text-muted hover:text-ink')}
        onPointerDown={(event) => event.preventDefault()}
        onClick={onToggleMenu}
      >
        <span aria-hidden className={ICON}>
          <BookmarkIcon />
        </span>
        <span>Stash</span>
        {/* Remounting the count per stash plays its one rise again; nothing repeats. */}
        <span key={pulseKey} className={cn('ms-1 tabular-nums', pulseKey > 0 && 'transition-[opacity,translate] duration-(--d-2) ease-(--ease) starting:translate-y-0.5 starting:opacity-0 motion-reduce:transition-none')}>
          {count}
        </span>
      </button>
    </div>
  );
}

export function ComposerStashMenu({ entries, stashShortcutLabel, composerRef, onRestore, onDelete, onClose }: {
  readonly entries: ReadonlyArray<PromptStashEntry>;
  readonly stashShortcutLabel: string | null;
  readonly composerRef: RefObject<HTMLElement | null>;
  readonly onRestore: (entry: PromptStashEntry) => void;
  readonly onDelete: (entry: PromptStashEntry) => void;
  readonly onClose: () => void;
}) {
  const [highlightedId, setHighlightedId] = useState<string | null>(entries[0]?.id ?? null);
  const highlighted = entries.find((entry) => entry.id === highlightedId) ?? entries[0];
  const drawerRef = useRef<HTMLDivElement>(null);
  const focusBeforeOpen = useRef<HTMLElement | null>(null);
  // The listeners read the newest of these at event time, and subscribe once.
  const live = useRef({ entries, highlighted, onRestore, onDelete, onClose });
  live.current = { entries, highlighted, onRestore, onDelete, onClose };

  useEffect(() => {
    const drawer = drawerRef.current;
    if (!drawer) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && !drawer.contains(active)) {
      focusBeforeOpen.current = active;
      const textbox = composerRef.current?.querySelector<HTMLElement>(COMPOSER_TEXTBOX_SELECTOR);
      const fromBadge = active.closest(`${STASH_BADGE}, [role="dialog"], [role="alertdialog"]`) !== null;
      if (!fromBadge && !textbox?.contains(active)) {
        if (textbox) textbox.focus({ preventScroll: true });
        if (!textbox?.contains(document.activeElement)) drawer.focus({ preventScroll: true });
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.composedPath().includes(drawer) || (event.target instanceof Element && event.target.closest(STASH_BADGE))) return;
      live.current.onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const { entries: list, highlighted: current, onRestore: restore, onDelete: remove, onClose: close } = live.current;
      const target = event.target;
      const fromHere =
        target instanceof Node &&
        (target === document.body || (target instanceof Element && target.closest(STASH_BADGE) !== null) || drawer.contains(target) || composerRef.current?.querySelector(COMPOSER_TEXTBOX_SELECTOR)?.contains(target) === true);
      if (!fromHere) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        if (focusBeforeOpen.current?.isConnected) focusBeforeOpen.current.focus({ preventScroll: true });
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (list.length === 0 || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) return;
        event.preventDefault();
        event.stopPropagation();
        const index = list.findIndex((entry) => entry.id === current?.id);
        const step = event.key === 'ArrowDown' ? 1 : -1;
        const from = index >= 0 ? index : step === 1 ? -1 : 0;
        const next = (from + step + list.length) % list.length;
        setHighlightedId(list[next]?.id ?? null);
        const button = drawer.querySelectorAll<HTMLButtonElement>('[data-stash-restore]')[next];
        button?.scrollIntoView?.({ block: 'nearest' });
        if (drawer.contains(document.activeElement)) button?.focus({ preventScroll: true });
        return;
      }
      if (event.key === 'Enter') {
        if (event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) {
          // A focused restore button would otherwise fire its own click.
          if (target instanceof Element && drawer.contains(target) && target.closest('[data-stash-restore]')) event.preventDefault();
          return;
        }
        // Enter on another of the drawer's buttons is that button's.
        if (target instanceof Element && drawer.contains(target) && target.closest('button[aria-label]:not([data-stash-restore])')) return;
        if (!current) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        suppressHeldKey('Enter', composerRef.current);
        restore(current);
        return;
      }
      if (event.key === 'Backspace' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
        if (!current) return;
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        suppressHeldKey('Backspace', composerRef.current);
        remove(current);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [composerRef]);

  return (
    <div ref={drawerRef} tabIndex={-1} data-composer-stash-drawer="true" className={cn(CARD, 'mx-3 -mb-3 flex max-h-64 min-h-0 flex-col rounded-t-xl border-b-0 px-1 pt-1 pb-4 focus:outline-none')}>
      <button type="button" aria-label="Close stash" aria-expanded="true" className={cn(ROW, 'cursor-pointer rounded-s text-muted hover:text-ink')} onPointerDown={(event) => event.preventDefault()} onClick={onClose}>
        <span aria-hidden className={ICON}>
          <BookmarkIcon />
        </span>
        <span className="grow text-start">Stash</span>
        <span className="pe-2 tabular-nums">{entries.length}</span>
      </button>
      <ul role="list" aria-label="Stashed prompts" className="min-h-0 overflow-y-auto">
        {entries.length === 0 ? (
          <li className={ROW}>
            <span aria-hidden className={ICON} />
            <span className="text-muted">
              Nothing stashed yet.
              {stashShortcutLabel ? ` Press ${stashShortcutLabel} with a prompt in the box to stash it.` : null}
            </span>
          </li>
        ) : (
          entries.map((entry) => {
            const snippet = stashEntrySnippet(entry);
            const on = highlighted?.id === entry.id;
            return (
              <li
                key={entry.id}
                data-stash-entry={entry.id}
                data-highlighted={on || undefined}
                className={cn(ROW, 'relative rounded-s', on && 'bg-hover text-ink')}
                onMouseMove={() => (highlightedId === entry.id ? undefined : setHighlightedId(entry.id))}
                onFocus={() => setHighlightedId(entry.id)}
              >
                <span aria-hidden className={ICON}>
                  <RecordIcon />
                </span>
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer truncate text-start text-ink2 outline-none before:absolute before:inset-0 before:rounded-s focus-visible:before:shadow-(--ring)"
                  data-stash-restore={entry.id}
                  dir={markdownProseDirection(snippet)}
                  aria-label={`Restore stashed prompt: ${snippet}`}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => onRestore(entry)}
                >
                  {snippet}
                </button>
                <time dateTime={entry.createdAt} className="shrink-0 text-muted tabular-nums max-sm:hidden">
                  {stashedAgo(entry.createdAt)}
                </time>
                <Button size="icon-xs" variant="ghost" className="relative z-10" aria-label="Delete stashed prompt" onPointerDown={(event) => event.preventDefault()} onClick={() => onDelete(entry)}>
                  <CloseIcon className="size-3.5" />
                </Button>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
