/**
 * A note that goes by mail to people outside its request (VAN-3155 point
 * 10): whom it goes to, and the box that writes one inside a note's thread.
 * A person here is picked by name, and anyone else is named by their
 * address. What they answer comes back into the thread, for the team.
 */
import { useId, useRef, useState, type ReactNode } from 'react';
import { peopleAt, type Nameable } from '../lib/mention.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from './controls.tsx';
import { Icon } from './icon.tsx';
import { Cancel, peopleUrl, useSay, useWords, WORDS_MAX, type NotePlace } from './note-box.tsx';

/** The most people one note goes to, as the hub holds it. */
const SEND_MAX = 10;
const ADDRESS = /^[^\s@,;:]+@[^\s@,;:]+\.[^\s@,;:]+$/;

/** Whom a note goes to by mail, while it is written. */
export interface Mailing {
  readonly on: boolean;
  readonly set: (on: boolean) => void;
  /** Everyone picked and typed, as the hub takes them; undefined, with the field saying why, when what was typed names nobody. */
  readonly take: () => readonly string[] | undefined;
  readonly clear: () => void;
  readonly field: ReactNode;
}

export function useMailing(at: NotePlace, first: readonly string[] = [], start = false): Mailing {
  const [on, set] = useState(start);
  const [to, setTo] = useState<readonly Nameable[]>(first.map((a) => ({ id: a, label: a })));
  const [typed, setTyped] = useState('');
  const [people, setPeople] = useState<readonly Nameable[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const url = peopleUrl(at);
  /** The people what was typed names, and the words that name nobody. */
  const read = (words: string): { readonly found: readonly Nameable[]; readonly left: string } => {
    const whole = people.find((p) => p.label.toLowerCase() === words.trim().toLowerCase());
    if (whole) return { found: [whole], left: '' };
    const parts = words.split(/[\s,;]+/).filter(Boolean);
    return { found: parts.filter((a) => ADDRESS.test(a)).map((a) => ({ id: a.toLowerCase(), label: a.toLowerCase() })), left: parts.filter((a) => !ADDRESS.test(a)).join(' ') };
  };
  const all = (found: readonly Nameable[]): readonly Nameable[] => [...to, ...found.filter((p, i) => !to.some((t) => t.id === p.id) && found.findIndex((q) => q.id === p.id) === i)];
  const keep = (words: string): void => {
    const { found, left } = read(words);
    if (!found.length) return;
    setTo(all(found));
    setTyped(left);
  };
  const say = (why: string): void => {
    input.current?.setCustomValidity(why);
    input.current?.reportValidity();
  };
  return {
    on,
    set,
    take: () => {
      const { found, left } = read(typed);
      const now = all(found);
      const why = left ? `${left} is no email address` : !now.length ? 'Say who it goes to' : now.length > SEND_MAX ? `A note goes to at most ${SEND_MAX} people` : '';
      if (why) return void say(why);
      return now.map((p) => p.id);
    },
    clear: () => {
      setTo([]);
      setTyped('');
      set(false);
    },
    field: (
      <div className="nt-to">
        <label htmlFor={id}>To</label>
        {to.map((p) => (
          <span key={p.id} className="nt-who">
            {p.label}
            <button type="button" className="ib" aria-label={`Leave out ${p.label}`} onClick={() => setTo(to.filter((t) => t.id !== p.id))}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
        <input
          ref={input}
          id={id}
          className="field"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={to.length ? 'Add another' : 'Their email, or a name here'}
          aria-describedby={`${id}-says`}
          list={`${id}-people`}
          value={typed}
          onFocus={() => void (url && !people.length ? peopleAt(url).then(setPeople) : undefined)}
          onChange={(e) => {
            e.target.setCustomValidity('');
            // A name picked from the list is whole at once.
            if (people.some((p) => p.label === e.target.value)) keep(e.target.value);
            else setTyped(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !typed) setTo(to.slice(0, -1));
            if ((e.key !== 'Enter' && e.key !== ',' && e.key !== ';') || !typed.trim()) return;
            e.preventDefault();
            keep(typed);
          }}
          onBlur={() => keep(typed)}
        />
        <datalist id={`${id}-people`}>
          {people.map((p) => (
            <option key={p.id} value={p.label} />
          ))}
        </datalist>
        <small id={`${id}-says`}>They get your words and the request&apos;s title. What they answer comes back here, and the asker sees none of it.</small>
      </div>
    ),
  };
}

/** The button that sends it, and the way out. */
export const MailButtons = ({ off, onClose }: { readonly off: boolean; readonly onClose: () => void }) => (
  <span className="nt-two">
    <button className="btn sm primary" disabled={off}>
      Send by email
    </button>
    <Cancel onClick={onClose} />
  </span>
);

/** The box that sends words by mail from inside a note: an answer in its thread, or the note itself, which the sent one stands in place of. */
export function MailBox({ at, note, answers, text = '', names, to, onClose }: { readonly at: NotePlace; readonly note: string; /** It answers in the thread; else the note itself goes. */ readonly answers: boolean; readonly text?: string; readonly names?: readonly Nameable[] | undefined; readonly to?: readonly string[] | undefined; readonly onClose: () => void }) {
  const w = useWrite();
  const words = useWords(at, `mail:${at.api}:${note}:${answers ? 'answer' : 'note'}`, text, names);
  const mail = useMailing(at, to, true);
  const field = useId();
  const say = useSay(at, words, w, { ...(answers ? { replyTo: note } : { replaces: note }), mail, done: onClose });
  return (
    <form className="nt-settle" onSubmit={(e) => void say.submit(e)}>
      {mail.field}
      {words.field({ id: field, label: answers ? 'Write a reply' : 'The note', ...(answers ? { placeholder: 'Write a reply' } : {}), rows: 2, max: WORDS_MAX[at.port], auto: answers })}
      <MailButtons off={say.off} onClose={onClose} />
      <WriteError text={w.error} />
    </form>
  );
}
