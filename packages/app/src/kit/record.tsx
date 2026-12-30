/**
 * What every page that shows decision records shares: the one act of
 * VAN-3069 (Accept, and Decline with a note that opens only when asked
 * for), a record's comments with their replies, the binding word as a
 * chip, and who signed a record into being.
 */
import { KeptNote, WriteError } from './controls.tsx';
import { useState, type FormEvent } from 'react';
import type { CommentLine, CommentsView } from '../../../hub/src/web/record-page.ts';
import type { Approver } from '../../../hub/src/web/records-page.ts';
import type { DiffLine } from '../../../hub/src/web/record-view.ts';
import type { RulingSuggestion } from '../../../hub/src/decisions/types.ts';
import { useDraft } from '../lib/draft.ts';
import { useWrite } from '../lib/write.ts';
import { Icon } from './icon.tsx';
import { PersonFace, PersonName } from './marks.tsx';
import { Time } from './time.tsx';

const ruleUrl = (ref: string): string => `/api/v1/decisions/${encodeURIComponent(ref)}/rule`;

/** A revision's diff, line by line: what it adds, what it takes away, and the lines around them. */
export const Diff = ({ lines, label = 'What the revision changes' }: { readonly lines: readonly DiffLine[]; readonly label?: string }) => (
  <pre className="rec-rev" aria-label={label}>
    {lines.map((l, i) =>
      'add' in l ? (
        <span key={i} className="add">
          {l.add}
        </span>
      ) : 'del' in l ? (
        <span key={i} className="del">
          {l.del}
        </span>
      ) : (
        `${l.same}\n`
      ),
    )}
  </pre>
);

/**
 * Accept, and Decline with a note. Each sends once until it fails, then the page reads again. An admin rules for the owner (VAN-3073).
 * A suggested ruling leads: its act is the primary one, and a suggested decline opens with its note filled in (VAN-3158).
 */
export function Ruling({ refKey, forOwner = false, suggested, drop = false }: { readonly refKey: string; readonly forOwner?: boolean; readonly suggested?: RulingSuggestion | undefined; /** The reader's own revision came back to them: it is dropped, never accepted. */ readonly drop?: boolean }) {
  const w = useWrite();
  const declines = suggested?.ruling === 'decline';
  const [note, setNote] = useDraft(`decline:${refKey}`, declines ? suggested.note : '');
  const [open] = useState(() => declines || note !== '');
  const owner = forOwner ? { forOwner: true } : {};
  const decline = (e: FormEvent): void => {
    e.preventDefault();
    void w.run('POST', ruleUrl(refKey), { decline: note, ...owner }).then((ok) => ok && setNote(''));
  };
  const accept = (): void => void w.run('POST', ruleUrl(refKey), { accept: true, ...(suggested?.ruling === 'accept' ? { note: suggested.note } : {}), ...owner });
  return (
    <>
      {suggested ? (
        <p className="dec-suggested">
          <b>{suggested.by}</b> picks {declines ? 'Decline' : 'Accept'}: {suggested.note}
        </p>
      ) : null}
      {drop ? null : (
        <button className={`btn sm${declines ? '' : ' primary'}`} type="button" disabled={w.busy} onClick={accept}>
          <Icon name="check" size={14} />
          Accept
        </button>
      )}
      <details className="dec-decline" open={open} onToggle={(e) => e.currentTarget.open && e.currentTarget.querySelector('input')?.focus()}>
        <summary className="btn sm">{drop ? 'Drop it' : 'Decline'}</summary>
        <form className="dec-ruling" onSubmit={decline}>
          <input className="field" name="note" maxLength={4000} placeholder={drop ? 'Why it is dropped' : 'Why it is declined'} aria-label={`Why ${refKey} is ${drop ? 'dropped' : 'declined'}`} required value={note} onChange={(e) => setNote(e.target.value)} />
          <button className={`btn sm${declines ? ' primary' : ''}`} disabled={w.busy}>
            {drop ? 'Drop it' : 'Decline it'}
          </button>
          <KeptNote error={w.error} text={note} />
        </form>
      </details>
      <WriteError text={w.error} />
    </>
  );
}

/** The binding word as a chip: must solid, should bordered, may dashed. */
export function Binding({ word }: { readonly word: string }) {
  const w = word.toLowerCase();
  return <span className={`bind ${w === 'must' || w === 'should' ? w : 'may'}`}>{w.toUpperCase()}</span>;
}

/** Who signed a record into being: up to three faces and the first names. */
export const ApproverMark = ({ a }: { readonly a: Approver }) => (
  <span className="rc-who" title={a.title}>
    {a.faces.map((f) => (
      <PersonFace key={typeof f === 'string' ? f : f.name} who={f} size="sm" />
    ))}
    <span>{a.text}</span>
  </span>
);

function Said({ c }: { readonly c: CommentLine }) {
  return (
    <div className="dec-comment" id={`c-${c.id}`}>
      <p className="dec-said">
        <b>
          <PersonName who={c.who} />
        </b> <Time at={c.at}>{c.when}</Time>
        {c.resolved ? (
          <>
            {' '}
            <span className="caps">resolved</span>
          </>
        ) : null}
      </p>
      <p>
        {c.text.split('\n').map((l, i) => (
          <span key={i}>
            {i ? <br /> : null}
            {l}
          </span>
        ))}
      </p>
    </div>
  );
}

/** A form that posts a comment, or a reply to a thread, once until it fails. */
function Say({ api, reply }: { readonly api: string; readonly reply?: string }) {
  const w = useWrite();
  const [text, setText] = useState('');
  const id = `say-${reply ?? 'new'}`;
  const label = reply ? 'Reply' : 'Comment';
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    void w.run('POST', api, reply ? { text, replyTo: reply } : { text }).then((ok) => ok && setText(''));
  };
  return (
    <form className="dec-say" onSubmit={submit}>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <textarea className="field" id={id} name="text" rows={2} maxLength={10000} placeholder={reply ? 'Reply' : 'Comment on this record. Write <@email> to mention a person who can read it.'} required value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn sm" disabled={w.busy}>
        {label}
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

function Resolve({ url }: { readonly url: string }) {
  const w = useWrite();
  return (
    <button className="btn sm ghost" type="button" disabled={w.busy} onClick={() => void w.run('POST', url, { resolved: true })}>
      Resolve
    </button>
  );
}

/** Each thread, oldest first, its replies under it and a form to reply while it is open; then a form for a new thread. */
export function Comments({ m }: { readonly m: CommentsView }) {
  return (
    <>
      <h2 id="comments">Comments</h2>
      {m.threads.length ? (
        m.threads.map((t) => (
          <div key={t.root.id} className={`dec-thread${t.resolve ? '' : ' gone'}`}>
            <Said c={t.root} />
            {t.replies.length ? (
              <div className="dec-replies">
                {t.replies.map((r) => (
                  <Said key={r.id} c={r} />
                ))}
              </div>
            ) : null}
            {t.resolve ? (
              <>
                <Say api={m.api} reply={t.root.id} />
                <Resolve url={t.resolve} />
              </>
            ) : null}
          </div>
        ))
      ) : (
        <p className="none">No comments yet.</p>
      )}
      <Say api={m.api} />
    </>
  );
}
