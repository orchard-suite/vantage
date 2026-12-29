// upstream: t3code sidebar.list@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The buttons a row offers under the pointer, the same in the page's list and
 * in the dock's menu: snooze and settle, or the way back from a shelf. In a
 * menu they are a mouse's alone and the menu stays open, so the arrow keys go
 * row to row and one press after another clears the list.
 */
import { useState, type ReactNode } from 'react';
import { cn } from '../ui/cn.ts';
import { CheckIcon, ClockIcon, UndoIcon } from '../ui/icons.tsx';
import { Menu, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import type { RowAct } from './list-row.tsx';
import type { ListSection } from './sections.ts';
import { resolveSnoozePresets, SnoozeMenuItems } from './snooze-menu.tsx';

const ACTION = 'inline-flex size-6 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent text-ink2 hover:bg-press hover:text-ink';

/**
 * A button's name never covers the row above or below, whose buttons come
 * next: it shows past the end of its row, or in a menu, which ends at the
 * window's edge, over its own row's title. Each offset is how far that button
 * stands from there.
 */
const TIP = {
  page: { last: { side: 'right', sideOffset: 8 }, first: { side: 'right', sideOffset: 33 } },
  menu: { last: { side: 'left', sideOffset: 29 }, first: { side: 'left', sideOffset: 4 } },
} as const;

export interface RowActionsProps {
  readonly id: string;
  readonly section: ListSection;
  readonly onAct: (id: string, act: RowAct) => void;
  readonly inMenu?: boolean;
}

function RowAction({ label, onClick, inMenu, children }: { readonly label: string; readonly onClick: () => void; readonly inMenu: boolean; readonly children: ReactNode }) {
  const tip = TIP[inMenu ? 'menu' : 'page'];
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          aria-label={label}
          className={ACTION}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClick();
          }}
          {...(inMenu ? { tabIndex: -1 } : {})}
        />
      }
      label={label}
      {...(inMenu && label !== 'Settle' ? tip.first : tip.last)}
    >
      {children}
    </SharedTooltipTrigger>
  );
}

function SnoozeButton({ id, onAct, inMenu }: { readonly id: string; readonly onAct: RowActionsProps['onAct']; readonly inMenu: boolean }) {
  const [presets, setPresets] = useState(() => resolveSnoozePresets(new Date()));
  return (
    <Menu onOpenChange={(open) => open && setPresets(resolveSnoozePresets(new Date()))}>
      <SharedTooltipTrigger render={<MenuTrigger aria-label="Snooze conversation" className={cn(ACTION, 'data-popup-open:bg-press')} onClick={(e) => e.stopPropagation()} {...(inMenu ? { tabIndex: -1 } : {})} />} label="Snooze" {...TIP[inMenu ? 'menu' : 'page'].first}>
        <ClockIcon className="size-3.5" />
      </SharedTooltipTrigger>
      <MenuPopup align={inMenu ? 'end' : 'start'}>
        <SnoozeMenuItems presets={presets} onPick={(until) => onAct(id, { kind: 'snooze', until })} onCustom={() => onAct(id, { kind: 'custom-snooze' })} />
      </MenuPopup>
    </Menu>
  );
}

export function RowActions({ id, section, onAct, inMenu = false }: RowActionsProps) {
  if (section === 'settled')
    return (
      <RowAction label="Un-settle" inMenu={inMenu} onClick={() => onAct(id, { kind: 'unsettle' })}>
        <UndoIcon className="size-3.5" />
      </RowAction>
    );
  if (section === 'snoozed')
    return (
      <RowAction label="Wake" inMenu={inMenu} onClick={() => onAct(id, { kind: 'wake' })}>
        <ClockIcon className="size-3.5" />
      </RowAction>
    );
  return (
    <>
      <SnoozeButton id={id} onAct={onAct} inMenu={inMenu} />
      <RowAction label="Settle" inMenu={inMenu} onClick={() => onAct(id, { kind: 'settle' })}>
        <CheckIcon className="size-3.5" />
      </RowAction>
    </>
  );
}
