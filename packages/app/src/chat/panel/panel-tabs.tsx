// upstream: t3code thread.right-panel@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The panel's tab strip, from T3's right panel tabs: a tab for each side
 * chat and each builder it shows, with a dot while it runs or waits on the person, a close button, a
 * middle click that closes it, and a menu on a right click that closes it,
 * the others, the ones to its right, or all. The plus opens what the panel
 * can show, with each one's key; the layout controls sit at the end.
 */
import { useState, type ReactNode, type MouseEvent as ReactMouseEvent } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { BeeIcon, ChatIcon, CloseIcon, PlusIcon, QuoteIcon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuShortcut, MenuTrigger } from '../ui/menu.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import type { SurfaceAction } from './panel-launcher.tsx';
import type { RightPanelSurface } from './panel-store.ts';

/** What a side chat's tab dot says: it waits on the person, or it is running. */
export function sideChatTabState(summary: Pick<ConversationSummary, 'state'> | undefined): 'needs input' | 'running' | null {
  if (summary === undefined) return null;
  if (summary.state === 'waiting') return 'needs input';
  return summary.state === 'working' ? 'running' : null;
}

export interface PanelTabsProps {
  readonly surfaces: readonly RightPanelSurface[];
  readonly activeSurfaceId: string | null;
  readonly summaries: ReadonlyMap<string, ConversationSummary>;
  readonly actions: readonly SurfaceAction[];
  readonly onActivate: (surface: RightPanelSurface) => void;
  readonly onClose: (surfaces: readonly RightPanelSurface[]) => void;
  readonly layoutControls: ReactNode;
}

/** A point on the screen as the menu's anchor. */
const pointAt = (x: number, y: number) => ({ getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }) });

function preventMiddleButtonDefault(event: ReactMouseEvent) {
  // A middle press would start the browser's autoscroll before the tab closes.
  if (event.button === 1) event.preventDefault();
}

export function PanelTabs(props: PanelTabsProps) {
  const [menu, setMenu] = useState<{ readonly surface: RightPanelSurface; readonly x: number; readonly y: number } | null>(null);
  const [adding, setAdding] = useState(false);
  const titleOf = (surface: RightPanelSurface): string => (surface.kind === 'source' ? 'Source' : surface.builder ? `Builder · ${surface.builder}` : props.summaries.get(surface.threadId)?.title || 'Side chat');
  const index = menu ? props.surfaces.findIndex((s) => s.id === menu.surface.id) : -1;
  const closeFromMenu = (surfaces: readonly RightPanelSurface[]) => {
    setMenu(null);
    if (surfaces.length > 0) props.onClose(surfaces);
  };

  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-line border-b pr-2 pl-2" data-right-panel-tabbar>
      <div role="tablist" aria-label="Panel tabs" className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" data-right-panel-tab-list>
        {props.surfaces.map((surface) => {
          const active = surface.id === props.activeSurfaceId;
          const state = surface.kind === 'source' ? null : sideChatTabState(props.summaries.get(surface.threadId));
          const title = titleOf(surface);
          return (
            <div
              key={surface.id}
              className={cn('group/tab relative flex h-7 max-w-48 shrink-0 items-center gap-1.5 rounded-m pr-1 pl-2 text-s', active ? 'bg-raise text-ink shadow-1' : 'text-muted hover:bg-hover hover:text-ink')}
              onMouseDown={preventMiddleButtonDefault}
              onAuxClick={(event) => {
                if (event.button !== 1) return;
                event.preventDefault();
                props.onClose([surface]);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ surface, x: event.clientX, y: event.clientY });
              }}
            >
              <button type="button" role="tab" aria-selected={active} title={title} className="flex min-w-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-inherit" onClick={() => props.onActivate(surface)}>
                <span className="relative inline-flex shrink-0">
                  {surface.kind === 'source' ? <QuoteIcon className="size-3" /> : surface.builder ? <BeeIcon className="size-3" /> : <ChatIcon className="size-3" />}
                  {state === null ? null : <span aria-hidden className={cn('absolute -top-0.5 -right-0.5 size-1.5 rounded-pill', surface.kind === 'thread' && surface.builder ? (state === 'running' ? 'bg-accent' : 'bg-warn-ink') : state === 'running' ? 'bg-muted' : 'bg-accent')} />}
                </span>
                <span className="min-w-0 truncate">{title}</span>
                {state === null ? null : <span className="sr-only">{`, ${state}`}</span>}
              </button>
              <button type="button" aria-label={`Close ${title}`} className="inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-s border-0 bg-transparent p-0 text-muted opacity-0 hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover/tab:opacity-100 aria-selected:opacity-100" aria-selected={active} onClick={() => props.onClose([surface])}>
                <CloseIcon className="size-3" />
              </button>
            </div>
          );
        })}
        <Menu open={adding} onOpenChange={setAdding}>
          <MenuTrigger render={<Button aria-label="Add panel surface" className="shrink-0" size="icon-xs" variant="ghost" />}>
            <PlusIcon className="size-3.5" />
          </MenuTrigger>
          <MenuPopup align="start" side="bottom" sideOffset={6}>
            {props.actions.map((action) => {
              const item = (
                <MenuItem key={action.label} disabled={!action.available} aria-keyshortcuts={action.shortcut} onClick={action.onClick}>
                  <ChatIcon />
                  {action.label}
                  <MenuShortcut>{action.shortcut}</MenuShortcut>
                </MenuItem>
              );
              return action.available ? item : <SharedTooltipTrigger key={action.label} label={action.disabledReason} render={item} disabled={false} />;
            })}
          </MenuPopup>
        </Menu>
      </div>
      {props.layoutControls}
      <Menu open={menu !== null} onOpenChange={(open) => (open ? undefined : setMenu(null))}>
        <MenuPopup anchor={menu ? pointAt(menu.x, menu.y) : null} side="bottom" align="start" sideOffset={0}>
          <MenuItem onClick={() => closeFromMenu(menu ? [menu.surface] : [])}>Close</MenuItem>
          <MenuSeparator />
          <MenuItem disabled={props.surfaces.length < 2} onClick={() => closeFromMenu(props.surfaces.filter((s) => s.id !== menu?.surface.id))}>
            Close others
          </MenuItem>
          <MenuItem disabled={index === -1 || index === props.surfaces.length - 1} onClick={() => closeFromMenu(props.surfaces.slice(index + 1))}>
            Close to the right
          </MenuItem>
          <MenuItem onClick={() => closeFromMenu(props.surfaces)}>Close all</MenuItem>
        </MenuPopup>
      </Menu>
    </div>
  );
}
