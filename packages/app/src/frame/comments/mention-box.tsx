/**
 * The box a comment everyone reads is written in: typing `@` offers Sprout,
 * who answers in the thread, and the people who can read the page. A pick
 * writes the name, and what is posted holds the person's id in its place.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { HubPerson } from '../../../../viewer/src/hub.ts';
import { encodeMentions, matchPeople, mentionQuery } from '../../../../viewer/src/mention.ts';
import { cn } from '../../chat/ui/cn.ts';
import { SURFACE } from '../../chat/ui/layers.ts';
import { useFrame } from '../../lib/frame.ts';
import { usePeople, type SharedOn } from './shared.ts';

const SPROUT: HubPerson = { id: 'sprout', label: 'Sprout' };

export interface Writing {
  readonly text: string;
  /** Names picked from the list, to the id each stands for. */
  readonly picked: ReadonlyMap<string, string>;
}
export const NOTHING_WRITTEN: Writing = { text: '', picked: new Map() };
/** The words as they are posted: each picked name as its person's id. */
export const written = (w: Writing): string => encodeMentions(w.text.trim(), w.picked);

export function MentionBox({ on, value, onChange, onEnter, label, placeholder, rows = 2, focus = false }: { readonly on: SharedOn; readonly value: Writing; readonly onChange: (w: Writing) => void; readonly onEnter: () => void; readonly label: string; readonly placeholder: string; readonly rows?: number; readonly focus?: boolean }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const list = useId();
  const sprout = useFrame().sprout.configured;
  const [at, setAt] = useState<{ readonly start: number; readonly query: string } | undefined>(undefined);
  const [active, setActive] = useState(0);
  const [asked, setAsked] = useState(false);
  const people = usePeople(on, asked);
  const offered = at ? matchPeople([...(sprout ? [SPROUT] : []), ...people], at.query) : [];
  useEffect(() => void (focus && box.current?.focus()), [focus]);

  const look = (el: HTMLTextAreaElement): void => {
    const q = mentionQuery(el.value, el.selectionStart);
    if (q) setAsked(true);
    setAt(q);
    setActive(0);
  };
  const pick = (p: HubPerson): void => {
    const el = box.current;
    if (!at || !el) return;
    const before = `${value.text.slice(0, at.start)}@${p.label} `;
    // Sprout is called by its name, which the hub reads as it stands.
    onChange({ text: before + value.text.slice(el.selectionStart), picked: p === SPROUT ? value.picked : new Map([...value.picked, [p.label, p.id]]) });
    setAt(undefined);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(before.length, before.length);
    });
  };
  return (
    <div className="relative">
      <textarea
        ref={box}
        rows={rows}
        dir="auto"
        aria-label={label}
        aria-autocomplete="list"
        aria-controls={list}
        aria-expanded={offered.length > 0}
        {...(offered.length ? { 'aria-activedescendant': `${list}-${active}` } : {})}
        placeholder={placeholder}
        className="field-sizing-content block max-h-48 w-full resize-none rounded-s border border-line bg-raise px-2 py-1.5 font-sans text-m text-ink outline-none placeholder:text-faint focus:border-accent"
        value={value.text}
        onChange={(e) => {
          onChange({ ...value, text: e.currentTarget.value });
          look(e.currentTarget);
        }}
        onBlur={() => setAt(undefined)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (offered.length) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((active + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length);
              return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              pick(offered[active]!);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setAt(undefined);
              return;
            }
          }
          if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      {offered.length ? (
        <ul id={list} role="listbox" aria-label="People to mention" className={cn(SURFACE, 'absolute inset-x-0 top-full z-10 m-0 mt-1 list-none rounded-m p-1')}>
          {offered.map((p, i) => (
            // Pointer down, not click, so the box keeps its caret.
            <li
              key={p.id}
              id={`${list}-${i}`}
              role="option"
              aria-selected={i === active}
              className={cn('flex cursor-pointer items-baseline gap-2 rounded-s px-2 py-1 text-m pointer-coarse:py-2.5', i === active ? 'bg-hover' : '')}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                pick(p);
              }}
              onPointerEnter={() => setActive(i)}
            >
              {p.label}
              {p === SPROUT ? <span className="text-s text-muted">answers in the thread</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
