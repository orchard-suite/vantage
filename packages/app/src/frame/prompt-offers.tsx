/**
 * A field for a blank that offers what it may be filled with (prompt-form.tsx):
 * the offers stand under it as the reader types, the arrows move among them,
 * and Enter or a press takes one. It never holds a reader to an offer.
 */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { BLANK_MAX_CHARS } from '../../../render/src/prompt-blanks.ts';

export interface Offer {
  readonly id: string;
  readonly words: string;
  /** Words that tell it from another offer of the same name. */
  readonly aside?: string;
  /** It keeps what the reader typed, and stands apart from what was found. */
  readonly own?: boolean;
}

interface OfferFieldProps {
  readonly id: string;
  readonly value: string;
  readonly hint: string | undefined;
  readonly missed: boolean;
  /** What to offer while the list is open; none for a field that only takes words. */
  readonly offers?: readonly Offer[];
  /** What the list holds, for a reader who cannot see it. */
  readonly named?: string;
  /** A line under what was found. */
  readonly more?: string | undefined;
  /** A line under the field once the reader has left it. */
  readonly note?: string | undefined;
  /** The list opens on the field itself, before a letter is typed. */
  readonly browse?: boolean;
  readonly onType: (words: string) => void;
  readonly onTake?: (offer: Offer) => void;
  readonly onNext: () => void;
  /** The reader came to the field, or left it. */
  readonly onHere?: (here: boolean) => void;
}

export function OfferField({ id, value, hint, missed, offers = [], named, more, note, browse = false, onType, onTake, onNext, onHere }: OfferFieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  // Nothing is lit until the reader types or moves, so Enter in an empty field takes nothing they did not choose.
  const [sel, setSel] = useState(-1);
  const shown = open ? offers : [];
  const at = Math.min(sel, shown.length - 1);
  const offering = shown.length > 0;
  // The window that holds the form cuts what stands in it, so the offers stand over it, where the field is now.
  const under = offering ? field.current?.getBoundingClientRect() : undefined;
  useEffect(() => {
    if (!offering) return;
    // The offers stand where the field was, so they go when it moves.
    const moved = (e: Event): void => {
      if (!(e.target instanceof Element && e.target.classList.contains('offers'))) setOpen(false);
    };
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => {
      window.removeEventListener('scroll', moved, true);
      window.removeEventListener('resize', moved);
    };
  }, [offering]);
  const take = (offer: Offer): void => {
    onTake?.(offer);
    setOpen(false);
  };
  const look = (): void => {
    if (!browse || open) return;
    setOpen(true);
    setSel(-1);
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    if (offering && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setSel(e.key === 'ArrowDown' ? (at + 1) % shown.length : at <= 0 ? shown.length - 1 : at - 1);
    } else if (offering && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      look();
    } else if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault();
      const lit = shown[at];
      if (lit) take(lit);
      else setOpen(false);
      onNext();
    }
  };
  const noted = note !== undefined && !open && !missed;
  return (
    <>
      <input
        ref={field}
        id={id}
        className="field"
        type="text"
        value={value}
        maxLength={BLANK_MAX_CHARS}
        placeholder={hint}
        autoComplete="off"
        aria-required
        aria-invalid={missed || undefined}
        aria-describedby={missed ? `${id}-miss` : noted ? `${id}-note` : undefined}
        {...(onTake ? { role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': offering, 'aria-controls': `${id}-offers`, ...(offering && at >= 0 ? { 'aria-activedescendant': `${id}-${at}` } : {}) } : {})}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
          setSel(e.target.value.trim() ? 0 : -1);
        }}
        onFocus={() => {
          onHere?.(true);
          look();
        }}
        onClick={look}
        onBlur={() => {
          onHere?.(false);
          setOpen(false);
        }}
        onKeyDown={keys}
      />
      {under ? (
        <div className="offers" id={`${id}-offers`} role="listbox" aria-label={named} style={{ left: under.left, top: under.bottom + 4, width: under.width }}>
          {shown.map((o, i) => (
            // The press keeps the field's focus, so the offers stay until the pick.
            <div key={o.id} id={`${id}-${i}`} className={o.own ? 'own' : undefined} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setSel(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => take(o)}>
              {o.words}
              {o.aside ? <small>{o.aside}</small> : null}
            </div>
          ))}
          {more ? (
            <p role="presentation" onMouseDown={(e) => e.preventDefault()}>
              {more}
            </p>
          ) : null}
        </div>
      ) : null}
      {noted ? (
        <p className="note" id={`${id}-note`} role="status">
          {note}
        </p>
      ) : null}
    </>
  );
}
