/**
 * The form a move shows before it is made (VAN-3175 point 5), on a board, a
 * list, or the item's page: the fields the kind names for the move, filled
 * in with what the item holds. The hub says what to ask
 * (`GET /items/:item/moves?to=`), and the values go with the move in one
 * act. A move with nothing to ask is made at once, with no form.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ActNeeds } from '../../../hub/src/desk/needs.ts';
import type { Act, NeedValues } from '../../../hub/src/web/desk-stage-model.ts';
import { get, send } from '../lib/api.ts';
import { named } from '../lib/people.ts';
import { useSeen } from '../lib/seen.ts';
import { sendNeeds } from '../lib/needs-send.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { NeedFields, ready, suggestedNote, suggestedValues } from '../views/desk-stage-needs.tsx';

interface Asked {
  readonly item: string;
  readonly title: string;
  readonly moves: readonly { readonly to: string; readonly toText: string; readonly label: string }[];
  readonly ask?: ActNeeds;
}

interface Open {
  readonly item: { readonly key: string; readonly title: string };
  readonly toText: string;
  readonly act: Act;
  readonly done: (landed: boolean) => void;
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const urlOf = (key: string): string => `/api/v1/items/${encodeURIComponent(key)}`;

function MoveForm({ open }: { readonly open: Open }) {
  const { act, item } = open;
  const n = act.needs!;
  const seen = useSeen();
  const at = useRef<HTMLDialogElement>(null);
  const [vals, setVals] = useState<NeedValues>(() => suggestedValues([act]));
  const [note, setNote] = useState(() => suggestedNote([act]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    at.current?.showModal?.();
  }, []);
  const can = ready(act, vals) && (!n.note || note.trim() !== '');
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!can || busy) return;
    setBusy(true);
    setError(null);
    sendNeeds(act, item, note.trim(), vals, crypto.randomUUID(), seen)
      .then(() => open.done(true))
      .catch((err: Error) => {
        setError(err.message);
        setBusy(false);
      });
  };
  return (
    <dialog className="pin-dlg mv-dlg" aria-label={`${act.label} ${item.key}`} ref={at} onClose={() => open.done(false)} onClick={(e) => e.target === at.current && !busy && open.done(false)}>
      <form className="pin-sheet" onSubmit={submit}>
        <header>
          <h2>{act.label}</h2>
          <button type="button" className="btn sm ghost" aria-label="Close" onClick={() => open.done(false)}>
            <Icon name="close" size={14} />
          </button>
        </header>
        <p className="mv-what">
          <code>{item.key}</code> {item.title}
        </p>
        <NeedFields acts={[act]} vals={vals} set={(need, v) => setVals((o) => ({ ...o, [need]: v }))} title={`To move it to ${open.toText}`} />
        {n.note || n.says ? (
          <label className="sg-note">
            <span className="sg-nl">{n.note ? 'Note' : 'Note (optional)'}</span>
            <textarea className="field" rows={2} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        ) : null}
        {n.elsewhere.length ? <p className="mv-what">{`It also needs ${n.elsewhere.map((e) => named(e.words)).join(', and ')}, on its own page.`}</p> : null}
        {n.sets ? <p className="mv-what">{`The move also ${n.sets}.`}</p> : null}
        <div className="sg-confirm">
          <button className="btn primary" disabled={busy || !can}>
            {act.label}
          </button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => open.done(false)}>
            Cancel
          </button>
        </div>
        <WriteError text={error} />
      </form>
    </dialog>
  );
}

/** Makes a move whose kind may ask for values: true once it landed, false when the person closed its form. `form` is the open form, for the page to draw. */
export function useMoveForm(): { readonly move: (key: string, to: string) => Promise<boolean>; readonly form: ReactNode } {
  const [open, setOpen] = useState<Open | null>(null);
  const move = useCallback(async (key: string, to: string): Promise<boolean> => {
    const r = await get<Asked>(`${urlOf(key)}/moves?to=${encodeURIComponent(to)}`);
    const m = r.moves[0];
    if (!m || !r.ask || (!r.ask.inputs.length && !r.ask.note && !r.ask.says)) {
      // Nothing a form can ask: the hub makes the move, or says why not.
      await send('POST', `${urlOf(key)}/move`, { to });
      return true;
    }
    const act: Act = { label: cap(m.label), icon: 'check', method: 'POST', api: `${urlOf(key)}/move`, body: { to }, note: 'note', needs: r.ask };
    return new Promise((done) =>
      setOpen({
        item: { key: r.item, title: r.title },
        toText: m.toText,
        act,
        done: (landed) => {
          setOpen(null);
          done(landed);
        },
      }),
    );
  }, []);
  return { move, form: open ? <MoveForm key={`${open.item.key}:${open.toText}`} open={open} /> : null };
}
