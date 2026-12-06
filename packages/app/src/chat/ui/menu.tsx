// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * A menu: rows that act, rows that check, rows that pick one, groups, a
 * filter field, and menus inside menus. Arrow keys move, typing jumps to a
 * row, and Escape closes.
 */
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import type { ComponentProps } from 'react';
import { buttonVariants } from './button.tsx';
import { cn } from './cn.ts';
import { renderClosingPositioner } from './closing-positioner.tsx';
import { CheckIcon, ChevronRightIcon, SearchIcon } from './icons.tsx';
import { Input, type InputProps } from './input.tsx';
import { LAYER, POP, SURFACE } from './layers.ts';
import { OpenPopupRegistration, PopupActionsProvider, usePopupActionsRef } from './open-popups.tsx';
import { Spinner } from './spinner.tsx';

const ROW = 'min-h-8 cursor-pointer select-none items-center rounded-s font-sans text-m text-ink no-underline outline-none focus-visible:shadow-none! data-highlighted:bg-hover data-disabled:pointer-events-none data-disabled:opacity-40 sm:min-h-7 [&_svg]:pointer-events-none [&_svg]:shrink-0';

function Menu<Payload>(props: MenuPrimitive.Root.Props<Payload>) {
  const actionsRef = usePopupActionsRef(props.actionsRef);
  return (
    <PopupActionsProvider value={actionsRef}>
      <MenuPrimitive.Root {...props} actionsRef={actionsRef} />
    </PopupActionsProvider>
  );
}

function MenuTrigger(props: MenuPrimitive.Trigger.Props) {
  return <MenuPrimitive.Trigger data-slot="menu-trigger" {...props} />;
}

type Place = Pick<MenuPrimitive.Positioner.Props, 'align' | 'sideOffset' | 'alignOffset' | 'side' | 'collisionAvoidance' | 'anchor'>;

function MenuPopup({
  children,
  className,
  sideOffset = 4,
  align = 'center',
  alignOffset,
  side = 'bottom',
  collisionAvoidance,
  anchor,
  keepMounted = false,
  width = 'default',
  ...props
}: MenuPrimitive.Popup.Props & Place & { keepMounted?: boolean; width?: 'default' | 'content' }) {
  return (
    <MenuPrimitive.Portal keepMounted={keepMounted}>
      {/* A kept-mounted portal stays mounted while closed, so it cannot tell when it is open. */}
      {keepMounted ? null : <OpenPopupRegistration />}
      <MenuPrimitive.Positioner
        align={align}
        {...(alignOffset === undefined ? {} : { alignOffset })}
        {...(anchor === undefined ? {} : { anchor })}
        {...(collisionAvoidance === undefined ? {} : { collisionAvoidance })}
        className={cn(LAYER.popup, 'data-anchor-hidden:pointer-events-none data-anchor-hidden:opacity-0')}
        data-slot="menu-positioner"
        render={renderClosingPositioner}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup className={cn(SURFACE, POP, 'relative flex max-w-[calc(100vw-2rem)] rounded-l', width === 'content' ? 'w-max min-w-0' : 'min-w-[min(10rem,calc(100vw-2rem))]', className)} data-slot="menu-popup" {...props}>
          <div className="max-h-(--available-height) w-full overflow-y-auto p-1">{children}</div>
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

/** A menu's filter field. Typing goes to the field, never to the menu's jump-to-a-row. */
function MenuSearchInput({ busy = false, onKeyDown, ...props }: Omit<InputProps, 'className' | 'size' | 'unstyled' | 'nativeInput'> & { busy?: boolean }) {
  return (
    <label className="block min-w-0 shrink-0 cursor-text px-2 pt-1.5 pb-1">
      <div className="relative border-line border-b pb-1.5 transition-colors focus-within:border-accent">
        {busy ? <Spinner aria-hidden="true" size="md" tone="muted" className="pointer-events-none absolute top-1.5 left-0" /> : <SearchIcon className="pointer-events-none absolute top-1.5 left-0 size-4 shrink-0 text-faint" />}
        <Input
          {...props}
          className="rounded-none bg-transparent font-sans text-m [&_input]:h-6.5 [&_input]:ps-5 [&_input]:leading-6.5"
          size="sm"
          unstyled
          onKeyDown={(event) => {
            // Menu typeahead would otherwise take the letters; arrows still reach the items.
            const { key, shiftKey, ctrlKey, altKey, metaKey } = event;
            const emptyHorizontal = (key === 'ArrowLeft' || key === 'ArrowRight') && !(shiftKey || ctrlKey || altKey || metaKey) && event.currentTarget.value === '';
            if (!emptyHorizontal && key !== 'ArrowDown' && key !== 'ArrowUp' && key !== 'Escape') event.stopPropagation();
            onKeyDown?.(event);
          }}
        />
      </div>
    </label>
  );
}

function MenuGroup(props: MenuPrimitive.Group.Props) {
  return <MenuPrimitive.Group data-slot="menu-group" {...props} />;
}

function MenuItem({
  className,
  inset,
  density = 'default',
  variant = 'default',
  ...props
}: MenuPrimitive.Item.Props & { inset?: boolean; density?: 'default' | 'touch'; variant?: 'default' | 'destructive' | 'ghost' }) {
  return (
    <MenuPrimitive.Item
      className={cn(
        ROW,
        'flex gap-2 px-2 py-1 data-inset:ps-8 data-[variant=destructive]:text-bad-ink [&>svg:not([class*="text-"])]:text-muted data-[variant=destructive]:[&>svg:not([class*="text-"])]:text-current',
        variant === 'ghost' && buttonVariants({ variant: 'ghost', size: 'compact', className: 'h-auto min-h-7 w-full' }),
        density === 'touch' && 'min-h-10 sm:min-h-10',
        className,
      )}
      data-density={density}
      data-inset={inset}
      data-slot="menu-item"
      data-variant={variant}
      {...props}
    />
  );
}

function MenuItemLabel({ className, ...props }: ComponentProps<'span'>) {
  return <span data-slot="menu-item-label" className={cn('min-w-0 truncate', className)} {...props} />;
}

function MenuCheckboxItem({
  className,
  children,
  variant = 'default',
  indicatorPlacement = 'start',
  ...props
}: MenuPrimitive.CheckboxItem.Props & { variant?: 'default' | 'icon' | 'switch'; indicatorPlacement?: 'start' | 'end' }) {
  const trailing = variant !== 'switch' && indicatorPlacement === 'end';
  return (
    <MenuPrimitive.CheckboxItem
      className={cn(
        ROW,
        'grid gap-2 py-1 ps-2 in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)]',
        variant === 'switch' ? 'grid-cols-[1fr_auto] gap-4 pe-1.5' : trailing ? 'grid-cols-[minmax(0,1fr)_1rem] gap-3 pe-2' : 'grid-cols-[1rem_minmax(0,1fr)] pe-4',
        className,
      )}
      data-slot="menu-checkbox-item"
      {...props}
    >
      {variant === 'switch' ? (
        <>
          <span className="col-start-1">{children}</span>
          <MenuPrimitive.CheckboxItemIndicator className="inline-flex h-4.5 w-7.5 shrink-0 items-center rounded-pill bg-line2 p-px transition-colors duration-(--d-2) data-checked:bg-accent" keepMounted>
            <span className="pointer-events-none block aspect-square h-full rounded-pill bg-(--knob) shadow-1 transition-[translate] duration-(--d-2) ease-out in-data-checked:translate-x-3" />
          </MenuPrimitive.CheckboxItemIndicator>
        </>
      ) : (
        <>
          <MenuPrimitive.CheckboxItemIndicator className={trailing ? 'col-start-2 flex items-center justify-center' : 'col-start-1 flex items-center'}>
            <CheckIcon className={variant === 'icon' ? 'size-3.5' : undefined} />
          </MenuPrimitive.CheckboxItemIndicator>
          <span className={trailing ? 'col-start-1 row-start-1' : 'col-start-2'}>{children}</span>
        </>
      )}
    </MenuPrimitive.CheckboxItem>
  );
}

function MenuRadioGroup(props: MenuPrimitive.RadioGroup.Props) {
  return <MenuPrimitive.RadioGroup data-slot="menu-radio-group" {...props} />;
}

function MenuRadioItem({ className, children, ...props }: MenuPrimitive.RadioItem.Props) {
  return (
    <MenuPrimitive.RadioItem className={cn(ROW, 'flex px-2 py-1 in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] data-checked:bg-sunken', className)} data-slot="menu-radio-item" {...props}>
      <span className="min-w-0 flex-1">{children}</span>
    </MenuPrimitive.RadioItem>
  );
}

function MenuRadioItemIndicator({ className, children, ...props }: MenuPrimitive.RadioItemIndicator.Props) {
  return (
    <MenuPrimitive.RadioItemIndicator aria-hidden className={cn('flex shrink-0', className)} data-slot="menu-radio-item-indicator" {...props}>
      {children ?? <CheckIcon className="size-3.5" />}
    </MenuPrimitive.RadioItemIndicator>
  );
}

function MenuGroupLabel({ className, inset, ...props }: MenuPrimitive.GroupLabel.Props & { inset?: boolean }) {
  return <MenuPrimitive.GroupLabel className={cn('px-2 py-1.5 font-medium font-sans text-muted text-s data-inset:ps-8', className)} data-inset={inset} data-slot="menu-label" {...props} />;
}

function MenuSeparator({ className, ...props }: MenuPrimitive.Separator.Props) {
  return <MenuPrimitive.Separator className={cn('mx-2 my-1 h-px bg-line', className)} data-slot="menu-separator" {...props} />;
}

/** A key chord at a row's end. */
function MenuShortcut({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn('ms-auto font-medium font-mono text-faint text-xs', className)} data-slot="menu-shortcut" {...props} />;
}

/** A trailing value on a row, such as a time. It reads as text at the row's size; MenuShortcut is only for key chords. */
function MenuItemDetail({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn('ms-auto shrink-0 ps-4 text-muted tabular-nums', className)} data-slot="menu-item-detail" {...props} />;
}

function MenuSub(props: MenuPrimitive.SubmenuRoot.Props) {
  return <MenuPrimitive.SubmenuRoot data-slot="menu-sub" {...props} />;
}

function MenuSubTrigger({ className, inset, density = 'default', children, ...props }: MenuPrimitive.SubmenuTrigger.Props & { inset?: boolean; density?: 'default' | 'touch' }) {
  return (
    <MenuPrimitive.SubmenuTrigger
      className={cn(ROW, 'flex gap-2 px-2 py-1 data-inset:ps-8 data-popup-open:bg-hover [&_svg:not([class*="text-"])]:text-muted', density === 'touch' && 'min-h-10 sm:min-h-10', className)}
      data-density={density}
      data-inset={inset}
      data-slot="menu-sub-trigger"
      {...props}
    >
      {children}
      <ChevronRightIcon className="-me-0.5 ms-auto" />
    </MenuPrimitive.SubmenuTrigger>
  );
}

function MenuSubPopup({ sideOffset = 0, alignOffset, align = 'start', ...props }: MenuPrimitive.Popup.Props & Pick<Place, 'align' | 'sideOffset' | 'alignOffset'>) {
  const offset = alignOffset ?? (align !== 'center' ? -5 : undefined);
  return <MenuPopup align={align} {...(offset === undefined ? {} : { alignOffset: offset })} data-slot="menu-sub-content" side="inline-end" sideOffset={sideOffset} {...props} />;
}

export { Menu, MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuItemDetail, MenuItemLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuSearchInput, MenuSeparator, MenuShortcut, MenuSub, MenuSubPopup, MenuSubTrigger, MenuTrigger };
