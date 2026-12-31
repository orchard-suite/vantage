/** A short list that opens under a button or a box, over whatever is on the page: the browser closes it on Escape, or on a press elsewhere. */
import { useId, useRef, type ReactNode, type ToggleEvent } from 'react';

const EDGE = 10;

/** Puts the list under what opened it, inside the screen. */
export function under(at: Element, list: HTMLElement): void {
  const q = at.getBoundingClientRect();
  const [w, h] = [list.offsetWidth || 250, list.offsetHeight];
  list.style.top = `${Math.max(EDGE, Math.min(q.bottom + 6, innerHeight - h - EDGE))}px`;
  list.style.left = `${Math.max(EDGE, Math.min(q.left, innerWidth - w - EDGE))}px`;
}

/** A button and the list it opens. A press in the list closes it. */
export function PopButton({ label, says, className = 'btn sm', children }: { readonly label: ReactNode; /** What the list is, where the button's own words are no plain name. */ readonly says?: string; readonly className?: string; readonly children: ReactNode }) {
  const id = useId();
  const at = useRef<HTMLButtonElement>(null);
  const place = (e: ToggleEvent<HTMLDivElement>): void => {
    if (e.newState === 'open' && at.current) under(at.current, e.currentTarget);
  };
  return (
    <>
      <button ref={at} type="button" className={className} popoverTarget={id}>
        {label}
      </button>
      <div id={id} popover="auto" className="op-pop" role="group" aria-label={says ?? (typeof label === 'string' ? label : undefined)} onBeforeToggle={place} onToggle={place} onClick={(e) => (e.target as Element).closest('button,a') && e.currentTarget.hidePopover()}>
        {children}
      </div>
    </>
  );
}
