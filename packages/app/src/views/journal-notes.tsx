/**
 * The notes under a journal day (JNL-5004): the small facts its story was
 * written from, each with who did it. They are for agents, so the day reads
 * without them; one switch at the top of the page shows them on every day,
 * each under the subject it belongs to.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { JournalModel, JournalNotes } from '../../../hub/src/web/journal-page.ts';
import { Switch } from '../kit/controls.tsx';
import { useActs } from '../lib/acts.tsx';
import { usePref } from '../lib/pref.ts';

const WHO: Record<JournalNotes['facts'][number]['who'], string> = { me: 'You', agent: 'Agent', other: 'Other' };

/** The switch on the page's header line; a day with no notes has none. */
export function NotesSwitch({ v }: { readonly v: JournalModel }) {
  const [show, save] = usePref('journal.notes');
  const { refresh } = useActs();
  if (v.body.kind !== 'day' || !v.notes.count) return null;
  return (
    <span className="jr-notes-switch">
      Agent notes
      <Switch on={show === 'show'} label="Agent notes" onFlip={(on) => void save(on ? 'show' : 'hide').then(refresh)} />
    </span>
  );
}

const Facts = ({ n, alone }: { readonly n: JournalNotes; readonly alone: boolean }) => (
  <aside className="jr-notes" aria-label={`Agent notes, ${n.subject}`}>
    <b>{alone ? n.subject : 'Agent notes'}</b>
    <ul>
      {n.facts.map((f) => (
        <li key={f.id}>
          <span>{WHO[f.who]}</span>
          <div dangerouslySetInnerHTML={{ __html: f.html }} />
        </li>
      ))}
    </ul>
  </aside>
);

/** Each subject's notes at the end of its text; those whose subject the page no longer has close the day. */
export function NotesInDay({ v }: { readonly v: JournalModel }) {
  const [show] = usePref('journal.notes');
  const [slots, setSlots] = useState<ReadonlyMap<string, HTMLElement>>(new Map());
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const root = mark.current?.closest('.jr-day');
    const made = new Map<string, HTMLElement>();
    for (const n of v.notes.shown) {
      const head = n.at && root ? root.querySelector(`.jr-text [data-anchor="${CSS.escape(n.at)}"]`) : null;
      let last: Element | null = head;
      while (last?.parentElement && !last.parentElement.classList.contains('jr-text')) last = last.parentElement;
      if (!last) continue;
      // The subject runs to the next heading of its level: its notes go after its last block.
      while (last.nextElementSibling && !last.nextElementSibling.matches('h2') && !last.nextElementSibling.querySelector(':scope > h2')) last = last.nextElementSibling;
      const slot = document.createElement('div');
      last.after(slot);
      made.set(n.subject, slot);
    }
    setSlots(made);
    return () => {
      for (const s of made.values()) s.remove();
    };
  }, [v.notes, v.body]);
  if (show !== 'show') return <span ref={mark} hidden />;
  return (
    <>
      <span ref={mark} hidden />
      {v.notes.shown.map((n) => {
        const slot = slots.get(n.subject);
        return slot ? createPortal(<Facts n={n} alone={false} />, slot, n.subject) : <Facts key={n.subject} n={n} alone />;
      })}
    </>
  );
}
