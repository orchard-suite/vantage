// upstream: t3code thread.new@2b60931f05267b572f8c5b1dd03919de67ba588d
/**
 * The new chat's heading, which names the space the conversation will be
 * kept in and changes it before anything is sent. With a space, its name
 * ends the question where the question fits on one line, and stands under
 * it where it does not; with none, "No space" stands there. The name opens
 * the list of spaces.
 */
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useFrame } from '../../lib/frame.ts';
import { usePref } from '../../lib/pref.ts';
import { shortcutLabelFor } from '../keys/keys.ts';
import { observeResize } from '../lib/observe-resize.ts';
import { SpaceMark } from '../list/turn-mark.tsx';
import { useConversationList } from '../list/use-list.ts';
import { cn } from '../ui/cn.ts';
import { Combobox, ComboboxEmpty, ComboboxItem, ComboboxList, ComboboxPopup, ComboboxSearchInput, ComboboxTrigger } from '../ui/combobox.tsx';
import { Tooltip, TooltipPopup, TooltipTrigger } from '../ui/tooltip.tsx';
import type { NewChatPlace } from './use-new-chat-space.ts';
import { chatSpaces, namesSpace, spacesInUse, type ChatSpace } from './spaces.ts';

const ASK = 'What should we work on?';
const ASK_IN = 'What should we work on in';
const H1 = 'm-0 text-center font-sans text-2xl font-normal tracking-tight text-ink sm:text-3xl';
/** Words that are a button: a line under them says so. */
const INLINE = 'pointer-events-auto min-w-0 max-w-full cursor-pointer border-0 border-b bg-transparent p-0 font-sans text-[length:inherit] leading-[inherit] tracking-[inherit] transition-colors outline-none focus-visible:rounded-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const PICK = 'border-solid border-line2 hover:border-ink2 data-popup-open:border-ink2';
const QUIET = 'border-transparent text-muted hover:border-line2 hover:text-ink2';

/** The name that opens the list. Its search shows spaces only: starting in none has its own words on the page. */
function SpaceName({ space, onSpace, className }: NewChatPlace & { readonly className?: string }) {
  const frame = useFrame();
  const { conversations } = useConversationList(false);
  const [placed] = usePref('sprout.spaces');
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const spaces = useMemo(() => chatSpaces(frame, spacesInUse(conversations, placed.order), space?.slug), [frame, conversations, placed.order, space?.slug]);
  const found = typed.trim() ? spaces.filter((s) => namesSpace(s, typed.trim())) : spaces;
  return (
    <Combobox<ChatSpace>
      items={spaces}
      filteredItems={found}
      autoHighlight
      itemToStringLabel={(s) => s.name}
      isItemEqualToValue={(a, b) => a.slug === b.slug}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setTyped('');
      }}
      value={space ?? null}
      onValueChange={(next) => next && onSpace(next.slug)}
    >
      <ComboboxTrigger render={<button type="button" />} aria-label={`Space: ${space?.name ?? 'none'}`} data-new-chat-space="" className={cn(INLINE, PICK, className)}>
        <span className="block truncate" dir="auto">
          {space?.name ?? 'No space'}
        </span>
      </ComboboxTrigger>
      <ComboboxPopup align="center" className="w-72" aria-label="Spaces">
        <ComboboxSearchInput aria-label="Search spaces" placeholder="Search spaces" value={typed} onChange={(e) => setTyped(e.target.value)} />
        <ComboboxEmpty>No space matches.</ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-72">
          {found.map((s) => (
            <ComboboxItem key={s.slug} value={s}>
              <SpaceMark slug={s.slug} name={s.name} />
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {s.name}
              </span>
            </ComboboxItem>
          ))}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}

/** The question with the space's name in it on one line, or over the name where that is too wide. */
function Asked({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  const lane = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLSpanElement>(null);
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const [box, line] = [lane.current, whole.current];
    if (!box || !line) return;
    // The line is measured apart from how the heading stands, so moving the name cannot change the answer.
    const update = (): void => setFits(line.getBoundingClientRect().width <= box.getBoundingClientRect().width);
    update();
    const stops = [observeResize(box, update), observeResize(line, update)];
    return () => stops.forEach((stop) => stop());
  }, []);
  return (
    <div ref={lane} className="relative w-full">
      <span aria-hidden="true" className="pointer-events-none invisible absolute inset-x-0 top-0 h-0 overflow-hidden">
        <span ref={whole} className="flex w-max gap-2 whitespace-nowrap font-sans text-2xl font-normal tracking-tight sm:text-3xl">
          <span>{ASK_IN}</span>
          <span className="font-medium">{name}?</span>
        </span>
      </span>
      <h1 className={cn(H1, 'flex w-full items-baseline justify-center', fits ? 'gap-2' : 'flex-col items-center gap-1.5')}>
        <span className="shrink-0">{fits ? ASK_IN : ASK}</span>
        <span className={cn('flex min-w-0 max-w-full items-baseline', fits ? undefined : 'text-l tracking-normal')}>
          {children}
          {fits ? <span className="shrink-0">?</span> : null}
        </span>
      </h1>
    </div>
  );
}

function WithoutSpace({ onSpace }: Pick<NewChatPlace, 'onSpace'>) {
  const key = shortcutLabelFor('chat.newWithoutSpace');
  const without = (
    <button
      type="button"
      className={cn(INLINE, QUIET)}
      onClick={() => {
        onSpace(null);
        requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-new-chat-space]')?.focus());
      }}
    >
      or start without a space
    </button>
  );
  if (!key) return without;
  return (
    <Tooltip>
      <TooltipTrigger render={without} />
      <TooltipPopup side="bottom">{key}</TooltipPopup>
    </Tooltip>
  );
}

const UNDER = 'm-0 mt-2 flex h-6 w-full items-center justify-center text-m';

export function NewChatHeading({ place }: { readonly place: NewChatPlace | undefined }) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col items-center">
      {place?.space ? (
        <Asked name={place.space.name}>
          <SpaceName {...place} className="font-medium text-ink" />
        </Asked>
      ) : (
        <h1 className={cn(H1, 'w-full')}>{ASK}</h1>
      )}
      {place ? <p className={UNDER}>{place.space ? <WithoutSpace onSpace={place.onSpace} /> : <SpaceName {...place} className="text-muted hover:text-ink2" />}</p> : null}
    </div>
  );
}

/** The space on one line, for a new chat whose host puts something else in the heading's place. */
export function NewChatSpaceLine({ place }: { readonly place: NewChatPlace }) {
  return (
    <p className={cn(UNDER, 'gap-1.5 text-muted')}>
      Kept in <SpaceName {...place} className="text-ink2" />
    </p>
  );
}
