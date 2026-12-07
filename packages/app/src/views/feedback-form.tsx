/**
 * What is wrong with shipped work (VAN-3135 point 7, VANR-397): one row
 * for each problem, each a choice of what kind it is, a comment, and its
 * files, a photo taken on the phone among them. Before the send the hub's
 * plan says what it will do: one problem reopens the item, several each
 * become a new item, and whether an agent starts now. Shipped work needs
 * nothing sent to be accepted, so the form opens only when asked.
 */
import { useEffect, useRef, useState } from 'react';
import { PROBLEM_IDS, PROBLEMS, wayOf, type FeedbackPlan, type FeedbackSent, type Problem } from '../../../hub/src/desk/feedback-words.ts';
import { get, sendForm } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Icon } from '../kit/icon.tsx';
import { WriteError } from '../kit/controls.tsx';

interface Row {
  readonly id: number;
  readonly problem: Problem;
  readonly comment: string;
  readonly files: readonly File[];
}

const blank = (id: number): Row => ({ id, problem: 'broken', comment: '', files: [] });

/** What a send will do, in the hub's words, for this many rows. */
export function sendLine(plan: FeedbackPlan, rows: number): string {
  if (wayOf(!!plan.reopen, rows) === 'reopen' && plan.reopen) return `This reopens ${plan.key}. ${plan.reopen.line}`;
  return `${rows === 1 ? 'Your problem' : `Your ${rows} problems`}: ${plan.parts.line}`;
}

function RowFields({ row, n, only, onChange, onRemove }: { readonly row: Row; readonly n: number; readonly only: boolean; readonly onChange: (r: Row) => void; readonly onRemove: () => void }) {
  const add = (list: FileList | null) => list && onChange({ ...row, files: [...row.files, ...Array.from(list)] });
  return (
    <li className="fb-row">
      <span className="fb-top">
        <strong>{`Problem ${n}`}</strong>
        {only ? null : (
          <button type="button" className="btn sm ghost" onClick={onRemove}>
            Remove
          </button>
        )}
      </span>
      <fieldset className="fb-kinds">
        <legend className="sr-only">{`What kind of problem is problem ${n}`}</legend>
        {PROBLEM_IDS.map((p) => (
          <label key={p} className="choice">
            <input type="radio" className="radio" name={`fb-kind-${row.id}`} value={p} checked={row.problem === p} onChange={() => onChange({ ...row, problem: p })} />
            {PROBLEMS[p]}
          </label>
        ))}
      </fieldset>
      <textarea className="field" rows={3} maxLength={4000} aria-label={`What is wrong, problem ${n}`} placeholder="What is wrong, and what you expected" value={row.comment} onChange={(e) => onChange({ ...row, comment: e.currentTarget.value })} />
      <span className="fb-files">
        {row.files.map((f, i) => (
          <span key={`${f.name}-${i}`} className="fb-file pill">
            <span>{f.name}</span>
            <button type="button" className="ib" aria-label={`Remove ${f.name}`} onClick={() => onChange({ ...row, files: row.files.filter((_, j) => j !== i) })}>
              <Icon name="close" size={12} />
            </button>
          </span>
        ))}
        <label className="btn sm ghost fb-pick">
          <Icon name="clip" size={14} />
          Add files
          <input type="file" multiple aria-label={`Add files to problem ${n}`} onChange={(e) => add(e.currentTarget.files)} />
        </label>
        <label className="btn sm ghost fb-pick">
          <Icon name="camera" size={14} />
          Take a photo
          <input type="file" accept="image/*" capture="environment" aria-label={`Take a photo for problem ${n}`} onChange={(e) => add(e.currentTarget.files)} />
        </label>
      </span>
    </li>
  );
}

/** The form for one shipped item: rows, the plan's line, and the send. */
export function FeedbackForm({ itemKey, onClose }: { readonly itemKey: string; readonly onClose: () => void }) {
  const { refresh } = useActs();
  const [plan, setPlan] = useState<FeedbackPlan | null>(null);
  const [rows, setRows] = useState<readonly Row[]>([blank(0)]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<FeedbackSent | null>(null);
  const next = useRef(1);
  // One key for this form's send, so a send made twice lands once.
  const key = useRef(crypto.randomUUID());
  const api = `/api/v1/desk/feedback/${encodeURIComponent(itemKey)}`;

  useEffect(() => {
    const c = new AbortController();
    get<FeedbackPlan>(api, c.signal)
      .then(setPlan)
      .catch((e: Error) => c.signal.aborted || setError(e.message));
    return () => c.abort();
  }, [api]);

  if (sent) {
    return (
      <div className="fb" role="status">
        <p className="fb-says">{sent.line}</p>
        <span className="fb-acts">
          {sent.items.map((i) => (
            <a key={i.key} className="link" href={i.href}>
              {i.key}
            </a>
          ))}
          <button type="button" className="btn sm ghost" onClick={onClose}>
            Close
          </button>
        </span>
      </div>
    );
  }

  const submit = () => {
    const form = new FormData();
    form.set('rows', JSON.stringify(rows.map((r) => ({ problem: r.problem, comment: r.comment }))));
    rows.forEach((r, i) => r.files.forEach((f) => form.append(`file-${i}`, f, f.name)));
    setBusy(true);
    setError(null);
    sendForm<FeedbackSent>(api, form, { 'idempotency-key': key.current })
      .then((s) => {
        setSent(s);
        void refresh();
      })
      .catch((e: Error) => setError(e.message || 'That did not work.'))
      .finally(() => setBusy(false));
  };

  return (
    <form
      className="fb"
      aria-label={`What is wrong with ${itemKey}`}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <ol className="dj-list">
        {rows.map((r, i) => (
          <RowFields key={r.id} row={r} n={i + 1} only={rows.length === 1} onChange={(x) => setRows(rows.map((y) => (y.id === r.id ? x : y)))} onRemove={() => setRows(rows.filter((y) => y.id !== r.id))} />
        ))}
      </ol>
      <button type="button" className="btn sm ghost" onClick={() => setRows([...rows, blank(next.current++)])}>
        <Icon name="plus" size={14} />
        Add another problem
      </button>
      {plan ? <p className="fb-says">{sendLine(plan, rows.length)}</p> : null}
      <WriteError text={error} />
      <span className="fb-acts">
        <button type="submit" className="btn primary sm" disabled={busy || !plan}>
          {busy ? 'Sending' : 'Send'}
        </button>
        <button type="button" className="btn sm ghost" onClick={onClose}>
          Cancel
        </button>
      </span>
    </form>
  );
}

/** The button that opens the form under it, and the form while it is open. */
export function FeedbackOpener({ itemKey }: { readonly itemKey: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <FeedbackForm itemKey={itemKey} onClose={() => setOpen(false)} />;
  return (
    <button type="button" className="btn sm ghost" onClick={() => setOpen(true)}>
      Something is wrong
    </button>
  );
}
