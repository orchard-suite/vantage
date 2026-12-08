// upstream: t3code apps/web/src/components/chat/ComposerCommandMenu.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code composer.menu@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The menu over the box: Sprout's commands on a `/` word, hub things to
 * mention on an `@` word. The box keeps the keyboard; Arrow keys move the
 * highlight, Enter or Tab picks, Escape closes. A pointer highlights as it
 * moves and picks on a click without taking focus from the box.
 */
import { memo, useLayoutEffect, useRef } from 'react';
import { HitMark } from '../../frame/palette.tsx';
import { cn } from '../ui/cn.ts';
import { ChatIcon } from '../ui/icons.tsx';
import type { ComposerTriggerKind } from './composer-logic.ts';
import type { ComposerCommandItem } from './menu-items.ts';

const LISTBOX_LABEL_BY_TRIGGER: Readonly<Record<ComposerTriggerKind, string>> = { 'slash-command': 'Commands', mention: 'Things to mention' };

export const composerSuggestionOptionId = (listId: string, itemId: string): string => `${listId}-option-${itemId.replace(/[^A-Za-z0-9_-]/g, '_')}`;

export const ComposerCommandMenu = memo(function ComposerCommandMenu(props: {
  readonly listId: string;
  readonly items: readonly ComposerCommandItem[];
  readonly isLoading: boolean;
  readonly triggerKind: ComposerTriggerKind | null;
  readonly activeItemId: string | null;
  readonly onHighlightedItemChange: (itemId: string | null) => void;
  readonly onSelect: (item: ComposerCommandItem) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!props.activeItemId || !listRef.current) return;
    listRef.current.querySelector<HTMLElement>(`[data-composer-item-id="${CSS.escape(props.activeItemId)}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [props.activeItemId]);

  return (
    <div ref={listRef} data-composer-command-drawer="true" className="flex min-h-0 w-full flex-col overflow-hidden rounded-xl border border-line2 bg-raise shadow-2">
      {props.items.length > 0 ? (
        <div id={props.listId} role="listbox" aria-label={props.triggerKind ? LISTBOX_LABEL_BY_TRIGGER[props.triggerKind] : undefined} className="max-h-72 min-h-0 overflow-y-auto p-1">
          {props.items.map((item) => {
            const active = props.activeItemId === item.id;
            return (
              <div
                key={item.id}
                id={composerSuggestionOptionId(props.listId, item.id)}
                role="option"
                aria-selected={active}
                data-composer-item-id={item.id}
                data-highlighted={active || undefined}
                className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-s text-ink', active && 'bg-hover')}
                onMouseMove={() => {
                  if (!active) props.onHighlightedItemChange(item.id);
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => props.onSelect(item)}
              >
                {item.type === 'mention' ? (
                  <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
                    <HitMark m={item.hit.mark} />
                  </span>
                ) : item.type === 'conversation' ? (
                  <ChatIcon className="size-4 shrink-0 text-muted" aria-hidden="true" />
                ) : null}
                <span className={cn('shrink-0', item.type === 'slash-command' || (item.type === 'mention' && item.hit.key) ? 'font-mono' : 'font-medium')}>{item.label}</span>
                <span className="min-w-0 truncate text-xs text-faint">{item.description}</span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="px-4 py-3 text-xs text-faint">{props.isLoading ? 'Searching the hub...' : props.triggerKind === 'mention' ? 'Nothing you can open matches.' : 'No matching command.'}</p>
      )}
    </div>
  );
});
