/**
 * The form for a prompt's blanks (prompt-blanks.ts): one field for each, in
 * the order the prompt meets them. A blank with choices is a row of
 * buttons. One for a person offers the people the hub knows, by name with
 * their address, and one for a thing in Orrery offers those (prompt-things.tsx);
 * each takes any other words as they are typed. Enter goes to the next blank
 * still empty, then on to the spaces.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { promptText, type PromptBlank, type PromptPart } from '../../../render/src/prompt-blanks.ts';
import { everyone } from '../lib/people.ts';
import { answered, valueOf, type FieldProps, type Filled } from './prompt-answer.ts';
import { OfferField, type Offer } from './prompt-offers.tsx';
import { ThingField } from './prompt-things.tsx';

/** How many people a blank offers at once. */
const OFFERS = 6;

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

/** A person goes by name with their address; anything else as it is typed. */
function WordsField({ id, blank, value, missed, onChange, onNext }: FieldProps) {
  const person = blank.asks === 'person';
  return (
    <OfferField
      id={id}
      value={value.words}
      hint={person ? 'A name or an email' : blank.hint}
      missed={missed}
      onType={(words) => onChange({ words })}
      onNext={onNext}
      {...(person ? { offers: peopleFor(value.words).map((who) => ({ id: who, words: who })), named: 'People', onTake: (o: Offer) => onChange({ words: o.words }) } : {})}
    />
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
        aria-pressed={c === value.words}
        onClick={(e) => {
          onChange({ words: c });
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
        const props: FieldProps = { id: id(i), blank: b, value: filled[b.key] ?? { words: '' }, missed: miss, onChange: (v) => onChange(answered(filled, blanks, b, v)), onNext: () => setNext({ after: i }) };
        return (
          <div key={b.key}>
            <label id={`${id(i)}-name`} htmlFor={b.asks === 'choice' ? undefined : id(i)}>
              {b.name}
            </label>
            {b.asks === 'choice' ? <ChoiceField {...props} /> : b.asks === 'thing' ? <ThingField {...props} within={b.within ? filled[b.within]?.thing : undefined} /> : <WordsField {...props} />}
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
