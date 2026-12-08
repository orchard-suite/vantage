// upstream: t3code apps/web/src/components/RightPanelTabs.tsx@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * What an open panel with no tab offers, from T3's empty panel: each kind
 * of tab it can open, with its one-letter key. Sprout's panel opens side
 * chats; T3's browser, terminal, files, diff, pull request, linked items,
 * and device tabs need a machine Sprout does not have. A kind that cannot
 * open now says why.
 */
import { useEffect, useEffectEvent, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { cn } from '../ui/cn.ts';
import { ChatIcon } from '../ui/icons.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { Kbd } from '../ui/small.tsx';
import { LAUNCHER_SHORTCUT_BLOCKING_LAYERS, surfaceShortcutActionForKey, surfaceShortcutTargetsTypingContext } from './surface-shortcut.ts';
import type { SideChat } from './side-chat.ts';

export interface SurfaceAction {
  readonly label: string;
  readonly description: string;
  readonly shortcut: string;
  readonly available: boolean;
  readonly disabledReason: string;
  readonly onClick: () => void;
}

/** The kinds of tab the panel opens. */
export function surfaceActions(sideChat: SideChat): readonly SurfaceAction[] {
  return [
    {
      label: 'Side chat',
      description: 'Ask a side question while this conversation keeps working.',
      shortcut: 'S',
      available: sideChat.available && sideChat.disabledReason === null,
      disabledReason: sideChat.disabledReason ?? 'Available after the first message.',
      onClick: () => void sideChat.open(),
    },
  ];
}

export function PanelLauncher(props: { readonly open: boolean; readonly actions: readonly SurfaceAction[] }) {
  const [highlight, setHighlight] = useState(-1);
  const availableActions = props.actions.filter((action) => action.available);
  const highlightIndex = availableActions.length === 0 ? -1 : Math.min(highlight, availableActions.length - 1);

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!props.open) return;
    const action = surfaceShortcutActionForKey(availableActions, event);
    if (!action) return;
    if (document.querySelector(LAUNCHER_SHORTCUT_BLOCKING_LAYERS)) return;
    const target = event.composedPath()[0] ?? event.target;
    if (target instanceof Element && surfaceShortcutTargetsTypingContext(target)) return;
    event.preventDefault();
    event.stopPropagation();
    action.onClick();
  });
  useEffect(() => {
    const handler = (event: KeyboardEvent) => handleShortcut(event);
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, []);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    if (availableActions.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      event.preventDefault();
      setHighlight((highlightIndex + 1) % availableActions.length);
      return;
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      event.preventDefault();
      setHighlight(highlightIndex === -1 ? availableActions.length - 1 : (highlightIndex - 1 + availableActions.length) % availableActions.length);
      return;
    }
    if (event.key === 'Enter') {
      if (event.target !== event.currentTarget) return;
      const action = availableActions[highlightIndex];
      if (!action) return;
      event.preventDefault();
      action.onClick();
    }
  };

  return (
    <div
      data-workspace-focus-default
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label="Open a surface"
      data-surface-launcher-keys={props.open ? availableActions.map((action) => action.shortcut).join('') : undefined}
      className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-6 outline-none"
    >
      <div className="w-full max-w-xs py-6">
        <h3 className="m-0 mb-3 text-center font-medium text-ink text-s">Open a surface</h3>
        <div className="flex flex-col gap-0.5">
          {props.actions.map((action) =>
            action.available ? (
              <div key={action.label} className="group relative" onMouseEnter={() => setHighlight(availableActions.indexOf(action))} onMouseLeave={() => setHighlight((current) => (current === availableActions.indexOf(action) ? -1 : current))}>
                <button type="button" title={action.description} onClick={action.onClick} className={cn('flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-m border-0 bg-transparent px-2.5 text-left text-ink text-s transition-colors group-hover:bg-hover', highlightIndex !== -1 && availableActions[highlightIndex] === action && 'bg-hover')}>
                  <ChatIcon className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{action.label}</span>
                  <Kbd>{action.shortcut}</Kbd>
                </button>
              </div>
            ) : (
              <SharedTooltipTrigger
                key={action.label}
                label={action.disabledReason}
                render={
                  <div tabIndex={0} aria-disabled="true" className="flex h-8 w-full cursor-default items-center gap-2.5 rounded-m px-2.5 text-left text-s opacity-50">
                    <ChatIcon className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{action.label}</span>
                    <Kbd>{action.shortcut}</Kbd>
                  </div>
                }
              />
            ),
          )}
        </div>
      </div>
    </div>
  );
}
