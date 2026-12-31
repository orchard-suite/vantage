/**
 * What every page that shows decision records shares: the one act of
 * VAN-3069 (Accept, and Decline with a note that opens only when asked
 * for), the binding word as a chip, and who signed a record into being.
 */
import { KeptNote, WriteError } from './controls.tsx';
import { useState, type FormEvent } from 'react';
import type { Approver } from '../../../hub/src/web/records-page.ts';
import type { DiffLine } from '../../../hub/src/web/record-view.ts';
import type { RulingSuggestion } from '../../../hub/src/decisions/types.ts';
import { useDraft } from '../lib/draft.ts';
import { useWrite } from '../lib/write.ts';
import { Icon } from './icon.tsx';
import { PersonFace } from './marks.tsx';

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
