/**
 * The boxes that write notes (VAN-5017): one for a new note, one that
 * answers inside a thread. A box is one line until the person is in it,
 * then says who will read what they write. Typing `@` offers the people who
 * may read the place. On a request whoever works it says each time who a
 * note is for, by the button they press: neither comes first and neither is
 * picked for them (VAN-3155). A third button asks whoever asked for it a question,
 * and the request waits for their answer. Files go up first and the note names them, so
 * a file is read by whoever reads its note.
 */
import { flushSync } from 'react-dom';
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { NotesModel, NoteWrite } from '../../../hub/src/web/notes-model.ts';
import { sendBytes } from '../lib/api.ts';
import { useDraft } from '../lib/draft.ts';
import { useFrame } from '../lib/frame.ts';
import { encodeMentions, matchPeople, mentionQuery, peopleAt, SPROUT, type Nameable } from '../lib/mention.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { WriteError } from './controls.tsx';
import { Icon } from './icon.tsx';
import { QUESTION_MAX } from '../../../hub/src/tracking/item-limits.ts';
import { MailButtons, useMailing, type Mailing } from './note-mail.tsx';

/** What a box that writes to a builder says while it is empty. */
export const TO_BUILDER = 'Tell the builder something';

/** The most words a note takes, as each store holds it. */
export const WORDS_MAX = { item: 4000, comments: 10_000 } as const;
/** How many files one note takes, as the hub holds it. */
const FILES_MAX = 10;

/** Where notes are read and written, whichever store holds them. */
export interface NotePlace {
  readonly port: NotesModel['port'];
  readonly api: string;
  /** Who a note on a request is for; a plain note asks nothing. */
  readonly as: NoteWrite['as'];
  readonly to?: NoteWrite['to'];
  /** A request's asker can be asked a question here. */
  readonly ask?: true;
  /** A note here may go by mail to people outside the request. */
  readonly mails?: NoteWrite['mails'];
  /** What a new note says beside its words: the boxes it points at. */
  readonly extra?: Readonly<Record<string, unknown>>;
  /** Runs once a write landed, in place of reading the page again. */
  readonly after?: () => void | Promise<void>;
}

/** The people a note here may name; an asker writes to the team, whom they cannot list. */
export const peopleUrl = (at: NotePlace): string | undefined => (at.as === 'own' ? undefined : at.port === 'item' ? `${at.api}/people` : at.api.replace(/\/comments$/, '/people'));

/** Grows a field with its words where the browser does not do it by itself. */
function useGrow(text: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || (typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content'))) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [text]);
  return ref;
}

export interface Words {
  readonly text: string;
  readonly set: (text: string) => void;
  /** The words as the hub keeps them, each person by their id. */
  readonly said: () => Promise<string>;
  readonly field: (more: { readonly id: string; readonly label: string; readonly placeholder?: string; readonly rows: number; readonly max: number; readonly describedBy?: string | undefined; readonly auto?: boolean; readonly need?: boolean }) => ReactNode;
}

/** A note's words while they are written: the field, and the people it names. */
export function useWords(at: NotePlace, draft: string, first = '', names: readonly Nameable[] = []): Words {
  const [text, set] = useDraft(draft, first);
  const [offered, setOffered] = useState<readonly Nameable[]>([]);
  const [active, setActive] = useState(0);
  const picked = useRef(new Map(names.map((n) => [n.label, n.id])));
  const el = useGrow(text);
  const list = useId();
  const url = peopleUrl(at);
  // Sprout answers in a comment's thread; an item's agents are its own.
  const sprout = useFrame().sprout.configured && at.port === 'comments' ? [SPROUT] : [];
  const look = async (now: string, caret: number): Promise<void> => {
    const q = url ? mentionQuery(now, caret) : undefined;
    setOffered(q ? matchPeople([...sprout, ...(await peopleAt(url!))], q.query) : []);
    setActive(0);
  };
  const pick = (p: Nameable): void => {
    const box = el.current!;
    const q = mentionQuery(text, box.selectionStart);
    setOffered([]);
    if (!q) return;
    const put = `@${p.label} `;
    if (p !== SPROUT) picked.current.set(p.label, p.id);
    // Drawn at once, so the next key lands after the name.
    flushSync(() => set(text.slice(0, q.start) + put + text.slice(box.selectionStart)));
    const caret = q.start + put.length;
    box.focus();
    box.setSelectionRange(caret, caret);
  };
  const keys = (e: KeyboardEvent): void => {
    if (!offered.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setActive((active + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length);
    else if (e.key === 'Enter' || e.key === 'Tab') pick(offered[active]!);
    else if (e.key === 'Escape') setOffered([]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return {
    text,
    set,
    // A name typed by hand, or kept in a draft from before, is the person's as much as a picked one.
    said: async () => (url && text.includes('@') ? encodeMentions(text.trim(), new Map([...(await peopleAt(url)).map((p) => [p.label, p.id] as const), ...picked.current])) : text.trim()),
    field: ({ id, label, placeholder, rows, max, describedBy, auto = false, need = true }) => (
      <div className="nt-field">
        <label className="sr-only" htmlFor={id}>
          {label}
        </label>
        <textarea
          ref={el}
          className="field"
          id={id}
          name="text"
          rows={rows}
          maxLength={max}
          required={need}
          autoFocus={auto}
          value={text}
          {...(placeholder ? { placeholder } : {})}
          {...(describedBy ? { 'aria-describedby': describedBy } : {})}
          {...(url ? { 'aria-autocomplete': 'list' as const } : {})}
          {...(offered.length ? { 'aria-controls': list, 'aria-activedescendant': `${list}-${active}` } : {})}
          onChange={(e) => {
            set(e.target.value);
            void look(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={keys}
          onBlur={() => setOffered([])}
        />
        {offered.length ? (
          <ul className="nt-names" id={list} role="listbox" aria-label="People to name">
            {offered.map((p, i) => (
              // Pointer down, not click, so the box keeps its caret.
              <li
                key={p.id}
                id={`${list}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
              >
                {p.label}
                {p === SPROUT ? <small>answers here</small> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    ),
  };
}

/** The buttons that send a note: on a request each says who reads it. `ask` is the one that asks a question: `no` says why it cannot go as it is. */
function SendButtons({ as, label, off, ask, primary = false }: { readonly as: NoteWrite['as']; readonly ask?: { readonly no?: string | undefined } | undefined; readonly label: string; readonly off: boolean; readonly primary?: boolean }) {
  if (as === 'own')
    return (
      <button className="btn sm primary" disabled={off}>
        Send
      </button>
    );
  if (as === 'asks')
    return (
      <span className="nt-two">
        <button className="btn sm" name="audience" value="team" disabled={off}>
          Note for the team
        </button>
        <button className="btn sm" name="audience" value="public" disabled={off}>
          Reply to the asker
        </button>
        {ask ? (
          <button className="btn sm" name="audience" value="ask" disabled={off || !!ask.no} title={ask.no ?? 'They get it by email, and the request waits until they answer'}>
            Ask and wait for the answer
          </button>
        ) : null}
      </span>
    );
  return (
    <button className={primary ? 'btn sm primary' : 'btn sm'} disabled={off}>
      {label}
    </button>
  );
}

/** Sends a note's words; on a request, for whom its button says. */
export function useSay(at: NotePlace, words: Words, w: Write, { replyTo, replaces, mail, done, files }: { readonly replyTo?: string; /** The note it stands in place of. */ readonly replaces?: string; /** Whom it goes to by mail, while that is open. */ readonly mail?: Mailing; readonly done?: (() => void) | undefined; /** The ids of its files, once they are up. */ readonly files?: () => Promise<readonly string[]> }) {
  const [busy, setBusy] = useState(false);
  return {
    off: busy || w.busy,
    submit: async (e: FormEvent<HTMLFormElement>): Promise<void> => {
      e.preventDefault();
      const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
      const mailed = mail?.on === true;
      const audience = at.as === 'asks' && !mailed ? by?.value : undefined;
      if ((at.as === 'asks' && !audience && !mailed) || !words.text.trim()) return;
      const sendTo = mailed ? mail.take() : undefined;
      if (mailed && !sendTo) return;
      setBusy(true);
      try {
        const ids = (await files?.()) ?? [];
        const text = await words.said();
        const body = { text, ...(replyTo ? { replyTo: at.port === 'item' ? Number(replyTo) : replyTo } : (at.extra ?? {})), ...(replaces ? { replaces: Number(replaces) } : {}), ...(sendTo ? { sendTo } : {}), ...(audience ? { audience } : {}), ...(ids.length ? { files: ids } : {}), ...(at.to && !replyTo ? { to: at.to } : {}) };
        const landed = (): void => {
          words.set('');
          done?.();
        };
        const [url, sent] = audience === 'ask' ? [`${at.api}/move`, { ask: text }] : [`${at.api}${at.port === 'item' ? '/notes' : ''}`, body];
        // The box empties before the page reads again, so a slow read never shows words that are sent.
        const ok = at.after ? await w.run('POST', url, sent, () => (landed(), at.after!())) : await w.run('POST', url, sent);
        if (ok && !at.after) landed();
      } catch (x) {
        w.fail(x instanceof Error ? x.message : 'The file did not go up. Try again.');
      } finally {
        setBusy(false);
      }
    },
  };
}

export interface NoteAbout {
  readonly on: boolean;
  readonly el: ReactNode;
}

/** The box a new note is written in. */
export function NoteBox({ at, reach, placeholder, label = 'Add note', about, onDone }: { readonly at: NotePlace; readonly reach?: string | undefined; readonly placeholder?: string; readonly label?: string; /** What the note points at, under its words; `on` keeps the box open to show it. */ readonly about?: NoteAbout | undefined; /** Said once the note landed, where the page does not show it. */ readonly onDone?: () => void }) {
  const w = useWrite();
  const id = useId();
  const words = useWords(at, `note:${at.api}`);
  const [files, setFiles] = useState<readonly File[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  // A file that went up is not sent again when the note itself is refused.
  const up = useRef(new Map<File, string>());
  const mail = useMailing(at);
  const say = useSay(at, words, w, {
    mail,
    files: async () => {
      for (const f of files) {
        if (up.current.has(f)) continue;
        const a = await sendBytes<{ file?: string }>(`${at.api}/files?name=${encodeURIComponent(f.name)}`, f, f.type || undefined);
        if (a.file) up.current.set(f, a.file);
      }
      return files.flatMap((f) => up.current.get(f) ?? []);
    },
    done: () => {
      setFiles([]);
      mail.clear();
      up.current.clear();
      onDone?.();
    },
  });
  const plain = at.as === 'note';
  const hint = placeholder ?? (at.as === 'own' ? 'Write to the people who work on it' : 'Write a note');
  return (
    <form className={words.text || files.length || about?.on || mail.on ? 'nt-say on' : 'nt-say'} onSubmit={(e) => void say.submit(e)}>
      {words.field({ id, label: hint, placeholder: hint, rows: 1, max: WORDS_MAX[at.port], describedBy: plain && reach ? `${id}-reach` : undefined })}
      {files.length ? (
        <ul className="nt-files" aria-label="Files on this note">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              {f.name}
              <button type="button" className="ib" aria-label={`Leave out ${f.name}`} disabled={say.off} onClick={() => setFiles(files.filter((x) => x !== f))}>
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {about?.el}
      {mail.on ? mail.field : null}
      <div className="nt-foot">
        {mail.on ? (
          <span />
        ) : plain ? (
          <span id={`${id}-reach`}>{reach}</span>
        ) : (
          <span className="nt-two">
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                setFiles([...files, ...(e.currentTarget.files ?? [])].slice(0, FILES_MAX));
                e.currentTarget.value = '';
              }}
            />
            <button type="button" className="btn sm ghost" disabled={say.off || files.length >= FILES_MAX} onClick={() => picker.current?.click()}>
              Add files
            </button>
            {/* A mail carries words alone. */}
            {at.mails && !files.length ? (
              <button type="button" className="btn sm ghost" disabled={say.off} onClick={() => mail.set(true)}>
                Send by email
              </button>
            ) : null}
          </span>
        )}
        {mail.on ? <MailButtons off={say.off} onClose={mail.clear} /> : <SendButtons as={at.as} label={label} off={say.off} ask={at.ask && { no: files.length ? 'A question is words only. Send the files with a reply first.' : words.text.trim().length > QUESTION_MAX ? `A question has room for ${QUESTION_MAX} letters. Say the rest in a reply.` : undefined }} />}
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

export const Cancel = ({ onClick }: { readonly onClick: () => void }) => (
  <button type="button" className="btn sm ghost" onClick={onClick}>
    Cancel
  </button>
);

/** The box that answers a note, inside it. */
export function ReplyBox({ at, to, onClose }: { readonly at: NotePlace; readonly to: string; readonly onClose: () => void }) {
  const w = useWrite();
  const words = useWords(at, `reply:${at.api}:${to}`);
  const field = useId();
  const say = useSay(at, words, w, { replyTo: to, done: onClose });
  return (
    <form className="nt-settle" onSubmit={(e) => void say.submit(e)}>
      {words.field({ id: field, label: 'Write a reply', placeholder: 'Write a reply', rows: 2, max: WORDS_MAX[at.port], auto: true })}
      <div className="nt-two">
        <SendButtons as={at.as} label="Reply" off={say.off} primary />
        <Cancel onClick={onClose} />
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

/** The box that changes a note's words where they stand. */
export function EditBox({ at, call, id, text, names, onClose }: { readonly at: NotePlace; readonly call: readonly [method: string, url: string]; readonly id: string; readonly text: string; readonly names?: readonly Nameable[] | undefined; readonly onClose: () => void }) {
  const w = useWrite({ held: true });
  const field = useId();
  const words = useWords(at, `edit:${at.api}:${id}`, text, names);
  const close = (): void => {
    words.set('');
    onClose();
  };
  const save = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (!words.text.trim()) return;
    const body = { text: await words.said() };
    if (await w.run(call[0], call[1], body, at.after)) close();
  };
  return (
    <form className="nt-settle" onSubmit={(e) => void save(e)}>
      {words.field({ id: field, label: 'The note', rows: 2, max: WORDS_MAX[at.port], auto: true })}
      <div className="nt-two">
        <button className="btn sm primary" disabled={w.busy}>
          Save
        </button>
        <Cancel onClick={close} />
      </div>
      <WriteError text={w.error} />
    </form>
  );
}

/** One line asked for before an act on a note: what came of it, or why it goes. */
export function LineBox({ after, draft, label, max, need, button, callOf, onClose }: { readonly after?: (() => void | Promise<void>) | undefined; readonly draft: string; readonly label: string; readonly max: number; readonly need: boolean; readonly button: string; readonly callOf: (line: string) => readonly [method: string, url: string, body?: unknown]; readonly onClose: () => void }) {
  const w = useWrite();
  const [line, set] = useDraft(draft);
  const el = useGrow(line);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => (el.current ?? input.current)?.focus(), [el]);
  const close = (): void => {
    set('');
    onClose();
  };
  const go = async (e: FormEvent): Promise<void> => {
    e.preventDefault();
    if (need && !line.trim()) return;
    const [method, url, body] = callOf(line.trim());
    if (await w.run(method, url, body, after)) close();
  };
  return (
    <form className="nt-settle" onSubmit={(e) => void go(e)}>
      {need ? (
        <textarea ref={el} className="field" rows={2} maxLength={max} required aria-label={label} placeholder={label} value={line} onChange={(e) => set(e.target.value.replace(/\n/g, ' '))} />
      ) : (
        <input ref={input} className="field" maxLength={max} aria-label={label} placeholder={label} value={line} onChange={(e) => set(e.target.value)} />
      )}
      <div className="nt-two">
        <button className="btn sm primary" disabled={w.busy}>
          {button}
        </button>
        <Cancel onClick={close} />
      </div>
      <WriteError text={w.error} />
    </form>
  );
}
