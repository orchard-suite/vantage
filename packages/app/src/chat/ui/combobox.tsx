// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * A list a person filters by typing and picks from: one value or several.
 * The field can sit in the page or at the top of the popup, as a search
 * line over the rows.
 */
import { Combobox as ComboboxPrimitive } from '@base-ui/react/combobox';
import { createContext, use, useRef, type ComponentProps, type ReactNode, type Ref, type RefObject } from 'react';
import { cn } from './cn.ts';
import { CloseIcon, SearchIcon, UpDownIcon } from './icons.tsx';
import { Input } from './input.tsx';
import { LAYER, POP, SURFACE } from './layers.ts';
import { OpenPopupRegistration, PopupActionsProvider, usePopupActionsRef } from './open-popups.tsx';
import { ScrollArea } from './scroll-area.tsx';

const ComboboxContext = createContext<{ chipsRef: RefObject<Element | null> | null; multiple: boolean }>({ chipsRef: null, multiple: false });

function Combobox<Value, Multiple extends boolean | undefined = false>(props: ComboboxPrimitive.Root.Props<Value, Multiple>) {
  const chipsRef = useRef<Element | null>(null);
  const actionsRef = usePopupActionsRef(props.actionsRef);
  return (
    <ComboboxContext value={{ chipsRef, multiple: !!props.multiple }}>
      <PopupActionsProvider value={actionsRef}>
        <ComboboxPrimitive.Root {...props} actionsRef={actionsRef} />
      </PopupActionsProvider>
    </ComboboxContext>
  );
}

const ADDON = 'pointer-events-none absolute inset-y-0 start-px z-10 flex items-center ps-3 text-muted has-[+[data-size=sm]]:ps-2.5 [&_svg:not([class*="size-"])]:size-4';
const END = 'absolute top-1/2 inline-flex size-7 shrink-0 -translate-y-1/2 cursor-pointer items-center justify-center rounded-s border-0 bg-transparent p-0 text-muted outline-none transition-colors hover:text-ink has-[+[data-slot=combobox-clear]]:hidden pointer-coarse:after:absolute pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg:not([class*="size-"])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0';

function ComboboxInput({
  className,
  showTrigger = true,
  showClear = false,
  startAddon,
  size = 'default',
  unstyled = false,
  ...props
}: Omit<ComboboxPrimitive.Input.Props, 'size'> & {
  showTrigger?: boolean;
  showClear?: boolean;
  startAddon?: ReactNode;
  size?: 'sm' | 'default' | 'lg' | number;
  unstyled?: boolean;
  ref?: Ref<HTMLInputElement>;
}) {
  const end = size === 'sm' ? 'end-0' : 'end-0.5';
  return (
    <div className="relative w-full text-ink not-has-[>*.w-full]:w-fit has-disabled:opacity-40">
      {startAddon && (
        <div aria-hidden="true" className={ADDON} data-slot="combobox-start-addon">
          {startAddon}
        </div>
      )}
      <ComboboxPrimitive.Input
        className={cn(
          startAddon && '*:data-[slot=combobox-input]:ps-8 data-[size=sm]:*:data-[slot=combobox-input]:ps-7',
          size === 'sm' ? 'has-[+[data-slot=combobox-trigger],+[data-slot=combobox-clear]]:*:data-[slot=combobox-input]:pe-6.5' : 'has-[+[data-slot=combobox-trigger],+[data-slot=combobox-clear]]:*:data-[slot=combobox-input]:pe-7',
          className,
        )}
        data-slot="combobox-input"
        render={<Input className={cn('has-disabled:opacity-100', unstyled && 'rounded-none bg-transparent font-sans text-m')} nativeInput size={size} unstyled={unstyled} />}
        {...props}
      />
      {showTrigger && (
        <ComboboxTrigger className={cn(END, end)}>
          <ComboboxPrimitive.Icon data-slot="combobox-icon">
            <UpDownIcon />
          </ComboboxPrimitive.Icon>
        </ComboboxTrigger>
      )}
      {showClear && (
        <ComboboxClear className={cn(END, end)}>
          <CloseIcon />
        </ComboboxClear>
      )}
    </div>
  );
}

/** The search line at the top of a popup: a glyph, the field, and a rule under them that lights on focus. */
function ComboboxSearchInput(props: ComponentProps<typeof ComboboxInput>) {
  return (
    <label className="block min-w-0 shrink-0 cursor-text px-3 pt-2.5">
      <div className="relative -translate-y-px border-line border-b pb-1.5 transition-colors focus-within:border-accent">
        <SearchIcon className="pointer-events-none absolute top-1.5 left-0 size-4 shrink-0 text-faint" />
        <ComboboxInput {...props} className="flex w-full [&_input]:h-6.5 [&_input]:ps-5 [&_input]:font-sans [&_input]:leading-6.5" showTrigger={false} size="sm" unstyled />
      </div>
    </label>
  );
}

function ComboboxTrigger(props: ComboboxPrimitive.Trigger.Props) {
  return <ComboboxPrimitive.Trigger data-slot="combobox-trigger" {...props} />;
}

type Place = Pick<ComboboxPrimitive.Positioner.Props, 'align' | 'sideOffset' | 'alignOffset' | 'side' | 'anchor' | 'collisionAvoidance'>;

function ComboboxPopup({ className, children, side = 'bottom', sideOffset = 4, alignOffset, align = 'start', collisionAvoidance, anchor: anchorProp, ...props }: ComboboxPrimitive.Popup.Props & Place) {
  const { chipsRef, multiple } = use(ComboboxContext);
  const anchor = anchorProp ?? (multiple ? chipsRef : undefined);
  return (
    <ComboboxPrimitive.Portal>
      <OpenPopupRegistration />
      <ComboboxPrimitive.Positioner
        align={align}
        {...(alignOffset === undefined ? {} : { alignOffset })}
        {...(anchor === undefined || anchor === null ? {} : { anchor })}
        {...(collisionAvoidance === undefined ? {} : { collisionAvoidance })}
        className={cn(LAYER.popup, 'select-none data-anchor-hidden:pointer-events-none data-anchor-hidden:opacity-0')}
        data-slot="combobox-positioner"
        side={side}
        sideOffset={sideOffset}
      >
        <span className={cn(SURFACE, POP, 'relative flex max-h-full min-w-(--anchor-width) max-w-(--available-width) rounded-m', className)}>
          <ComboboxPrimitive.Popup className="flex max-h-[min(var(--available-height),23rem)] min-w-0 flex-1 flex-col overflow-hidden font-sans text-ink text-m outline-none focus-visible:shadow-none!" data-slot="combobox-popup" {...props}>
            {children}
          </ComboboxPrimitive.Popup>
        </span>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

function ComboboxItem({
  className,
  children,
  selectedFill = true,
  ...props
}: ComboboxPrimitive.Item.Props & {
  /** Off for rows that mark selection themselves, so a fill only means hover or highlight. */
  selectedFill?: boolean;
}) {
  return (
    <ComboboxPrimitive.Item
      className={cn(
        'flex min-h-8 cursor-pointer items-center rounded-s px-2 py-1 text-m outline-none in-data-[side=none]:min-w-[calc(var(--anchor-width)+1.25rem)] not-data-disabled:hover:bg-hover data-highlighted:bg-hover data-disabled:pointer-events-none data-disabled:opacity-40 sm:min-h-7 [&_svg:not([class*="size-"])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0',
        selectedFill && 'data-selected:bg-sunken data-selected:data-highlighted:bg-hover',
        className,
      )}
      data-slot="combobox-item"
      {...props}
    >
      <div className='flex min-w-0 flex-1 items-center gap-2 [&_svg:not([class*="text-"])]:text-muted' data-slot="combobox-item-content">
        {children}
      </div>
    </ComboboxPrimitive.Item>
  );
}

function ComboboxEmpty({ className, ...props }: ComboboxPrimitive.Empty.Props) {
  return <ComboboxPrimitive.Empty className={cn('text-center text-m text-muted not-empty:p-2', className)} data-slot="combobox-empty" {...props} />;
}

function ComboboxList({
  className,
  scrollAreaClassName,
  ...props
}: ComboboxPrimitive.List.Props & {
  /** Put height caps here, not on `className`: a capped list never resizes, so the scrollbar goes stale. */
  scrollAreaClassName?: string;
}) {
  return (
    <ScrollArea {...(scrollAreaClassName === undefined ? {} : { className: scrollAreaClassName })} observeContent scrollbarGutter scrollFade>
      <ComboboxPrimitive.List className={cn('not-empty:scroll-py-1 not-empty:px-1 not-empty:py-1', className)} data-slot="combobox-list" {...props} />
    </ScrollArea>
  );
}

/** Leaves the scroll area out, for a list whose rows a virtualizer scrolls. */
function ComboboxListVirtualized({ className, ...props }: ComboboxPrimitive.List.Props) {
  return <ComboboxPrimitive.List className={cn('size-full min-w-0 not-empty:px-1 not-empty:py-1', className)} data-slot="combobox-list" {...props} />;
}

function ComboboxClear(props: ComboboxPrimitive.Clear.Props) {
  return <ComboboxPrimitive.Clear data-slot="combobox-clear" {...props} />;
}

function ComboboxStatus({ className, ...props }: ComboboxPrimitive.Status.Props) {
  return <ComboboxPrimitive.Status className={cn('px-3 py-2 font-medium text-muted text-s empty:m-0 empty:p-0', className)} data-slot="combobox-status" {...props} />;
}

type ComboboxFilter = ReturnType<typeof ComboboxPrimitive.useFilter>;

// The filter compares query-length slices of the label, so an accent stored as a separate mark
// (as in names from macOS) never lined up with the composed accent a keyboard types.
function composeAccents(match: ComboboxFilter['contains']): ComboboxFilter['contains'] {
  return (item, query, itemToString) => match(typeof item === 'string' ? (item.normalize('NFC') as typeof item) : item, query.normalize('NFC'), itemToString && ((value) => itemToString(value).normalize('NFC')));
}

function useComboboxFilter(options?: Parameters<typeof ComboboxPrimitive.useFilter>[0]): ComboboxFilter {
  const filter = ComboboxPrimitive.useFilter(options);
  return { contains: composeAccents(filter.contains), startsWith: composeAccents(filter.startsWith), endsWith: composeAccents(filter.endsWith) };
}

export { Combobox, ComboboxClear, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxListVirtualized, ComboboxPopup, ComboboxSearchInput, ComboboxStatus, ComboboxTrigger, useComboboxFilter };
