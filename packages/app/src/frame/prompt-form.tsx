/**
 * The form for a prompt's blanks (prompt-blanks.ts): one field for each, in
 * the order the prompt meets them. A blank with choices is a row of
 * buttons. One for a person offers the people the hub knows, by name with
 * their address, and takes any other name as it is typed. Enter goes to the
 * next blank still empty, then on to the spaces.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { BLANK_MAX_CHARS, promptText, type PromptBlank, type PromptPart } from '../../../render/src/prompt-blanks.ts';
import { visibleText } from '../../../render/src/doc-prompt.ts';
import { everyone } from '../lib/people.ts';

/** What the reader put in each blank, by its key. */
export type Filled = Readonly<Record<string, string>>;

/** How many people a blank offers at once. */
const OFFERS = 6;

/** What a blank holds as it is sent: one line, nothing hidden in it. */
export const valueOf = (filled: Filled, blank: PromptBlank): string => visibleText(filled[blank.key] ?? '').replace(/\s+/g, ' ').trim();

/** The first blank still empty. */
export const emptyBlank = (blanks: readonly PromptBlank[], filled: Filled): PromptBlank | undefined => blanks.find((b) => !valueOf(filled, b));

/** The prompt as it stands: what is filled in reads as the prompt's own words, and what is not shows its name. */
export function PromptWords({ parts, filled }: { readonly parts: readonly PromptPart[]; readonly filled: Filled }) {
  return (
    <p>
      {parts.map((p, i) => {
        if ('text' in p) return p.text;
        const value = valueOf(filled, p.blank);
        return (
          <span key={i} className={`v-blank${value ? ' has' : ''}`}>
            {value || p.blank.name}
          </span>
        );
      })}
    </p>
  );
}

/** The words that are sent. */
export const filledPrompt = (parts: readonly PromptPart[], filled: Filled): string => promptText(parts, (b) => valueOf(filled, b));

/** The people whose name or address has every word typed; none once one is picked. */
function peopleFor(typed: string): readonly string[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = everyone().map((p) => (p.name === p.address ? p.address : `${p.name} (${p.address})`));
  return all.includes(typed) ? [] : all.filter((p) => words.every((w) => p.toLowerCase().includes(w))).slice(0, OFFERS);
}

interface FieldProps {
  readonly id: string;
  readonly blank: PromptBlank;
  readonly value: string;
  readonly missed: boolean;
  readonly onChange: (value: string) => void;
  readonly onNext: () => void;
}

function WordsField({ id, blank, value, missed, onChange, onNext }: FieldProps) {
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const person = blank.asks === 'person';
  const offers = person && open ? peopleFor(value) : [];
  const at = Math.min(sel, offers.length - 1);
  // The window that holds the form cuts what stands in it, so the offers stand over it, where the field is now.
  const under = offers.length ? field.current?.getBoundingClientRect() : undefined;
  const offering = offers.length > 0;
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
  const take = (who: string): void => {
    onChange(who);
    setOpen(false);
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.nativeEvent.isComposing) return;
    if (offers.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setSel((at + (e.key === 'ArrowDown' ? 1 : offers.length - 1)) % offers.length);
    } else if (offers.length && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault();
      if (offers.length) take(offers[at]!);
      onNext();
    }
  };
  return (
    <>
      <input
        ref={field}
        id={id}
        className="field"
        type="text"
        value={value}
        maxLength={BLANK_MAX_CHARS}
        placeholder={person ? 'A name or an email' : blank.hint}
        autoComplete="off"
        aria-required
        aria-invalid={missed || undefined}
        aria-describedby={missed ? `${id}-miss` : undefined}
        {...(person ? { role: 'combobox', 'aria-autocomplete': 'list' as const, 'aria-expanded': offering, 'aria-controls': `${id}-people`, ...(offers.length ? { 'aria-activedescendant': `${id}-${at}` } : {}) } : {})}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setSel(0);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={keys}
      />
      {under ? (
        <div className="offers" id={`${id}-people`} role="listbox" aria-label="People" style={{ left: under.left, top: under.bottom + 4, width: under.width }}>
          {offers.map((who, i) => (
            // The press keeps the field's focus, so the offers stay until the pick.
            <div key={who} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerMove={() => i !== at && setSel(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => take(who)}>
              {who}
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}

const ChoiceField = ({ id, blank, value, missed, onChange, onNext }: FieldProps) => (
  <div className="chips" role="group" aria-labelledby={`${id}-name`} aria-describedby={missed ? `${id}-miss` : undefined}>
    {blank.choices.map((c, i) => (
      <button
        key={c}
        id={i ? undefined : id}
        type="button"
        className="chip"
        aria-pressed={c === value}
        onClick={(e) => {
          onChange(c);
          // Enter and Space press a button with no pointer; only then does the focus move on.
          if (e.detail === 0) onNext();
        }}
      >
        {c}
      </button>
    ))}
  </div>
);

/** `missed` is the blank a pick found empty; `onDone` takes the focus once every blank is filled. */
export function PromptForm({ blanks, filled, missed, onChange, onDone }: { readonly blanks: readonly PromptBlank[]; readonly filled: Filled; readonly missed: { readonly key: string } | null; readonly onChange: (filled: Filled) => void; readonly onDone: () => void }) {
  const form = useId();
  const id = (i: number): string => `${form}-${i}`;
  // Where the focus goes once what was just filled is drawn.
  const [next, setNext] = useState<{ readonly after: number } | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    if (missed) document.getElementById(id(blanks.findIndex((b) => b.key === missed.key)))?.focus();
  }, [missed]);
  useEffect(() => {
    if (!next) return;
    const order = [...blanks.keys()].map((i) => (next.after + 1 + i) % blanks.length);
    const empty = order.find((i) => !valueOf(filled, blanks[i]!));
    if (empty === undefined) done.current();
    else document.getElementById(id(empty))?.focus();
  }, [next]);
  return (
    <div
      className="fill"
      role="group"
      aria-label="Fill in the prompt"
      onKeyDown={(e) => {
        // The arrows and Enter here are the form's own, never a pick of a space.
        if (e.key !== 'Escape') e.stopPropagation();
      }}
    >
      {blanks.map((b, i) => {
        const miss = missed?.key === b.key && !valueOf(filled, b);
        const props: FieldProps = { id: id(i), blank: b, value: filled[b.key] ?? '', missed: miss, onChange: (v) => onChange({ ...filled, [b.key]: v }), onNext: () => setNext({ after: i }) };
        return (
          <div key={b.key}>
            <label id={`${id(i)}-name`} htmlFor={b.asks === 'choice' ? undefined : id(i)}>
              {b.name}
            </label>
            {b.asks === 'choice' ? <ChoiceField {...props} /> : <WordsField {...props} />}
            {miss ? (
              <p className="f-error" id={`${id(i)}-miss`}>
                {b.asks === 'choice' ? 'Pick one first. Nothing was sent.' : 'Fill this in first. Nothing was sent.'}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
