/**
 * An item's Done when (VAN-5084): how many lines are met, and the lines.
 * Before work starts it shows the first few, and the rest on a press that
 * stays pressed. A met line names its proof under it. Once every line is
 * met on work that shipped, the list folds to one line.
 */
import { useState, type FormEvent } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { EVIDENCE_MAX } from '../../../hub/src/tracking/criteria.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { CritPicture } from './crit-picture.tsx';
import { Fold, useFolds } from './item-fold.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

type Lines = NonNullable<ItemModel['criteria']>;

/** How many lines show before work starts. */
const FIRST = 3;

/** The fold that keeps the whole list open, once a person asked for it. */
const ALL = 'done-when:all';

/** How much is done, as a short bar. */
export function Meter({ done, total, what }: { readonly done: number; readonly total: number; readonly what: string }) {
  return (
    <span className="oi-bar" role="meter" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={`${done} of ${total} ${what}`}>
      <i style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
    </span>
  );
}

/** The kinds of proof a line takes, each with what its box asks for. */
const PROOFS = [
  { kind: 'note', label: 'Note', asks: 'How it was met, in your words' },
  { kind: 'commit', label: 'Commit', asks: 'The commit SHA, or repository@sha' },
  { kind: 'check', label: 'Check', asks: 'The check that showed it, a name or a link' },
  { kind: 'picture', label: 'Picture', asks: "A picture's file name on this item" },
] as const;

/** Marks an open line met with one piece of evidence: a note first, or a commit on work a builder ships in a repository. */
function Tick({ api, open, code, close }: { readonly api: string; readonly open: Lines['rows']; readonly code: boolean; readonly close: () => void }) {
  const w = useWrite();
  const [kind, setKind] = useState<(typeof PROOFS)[number]['kind']>(code ? 'commit' : 'note');
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const text = (name: string): string => String(d.get(name) ?? '').trim();
    void w.run('POST', `${api}/ticks`, { criterion: Number(text('line')), [text('kind')]: text('value') }).then((ok) => ok && close());
  };
  return (
    <form className="work-tick" onSubmit={submit}>
      <select className="field" name="line" aria-label="Which line">
        {open.map((x) => (
          <option key={x.n} value={x.n}>
            {x.n}. {x.text.length > 60 ? `${x.text.slice(0, 59)}…` : x.text}
          </option>
        ))}
      </select>
      <label className="work-tick-proof">
        Proof
        <select className="field" name="kind" value={kind} onChange={(e) => setKind(e.currentTarget.value as typeof kind)}>
          {PROOFS.map((x) => (
            <option key={x.kind} value={x.kind}>
              {x.label}
            </option>
          ))}
        </select>
      </label>
      <input className="field" name="value" required maxLength={EVIDENCE_MAX} placeholder={PROOFS.find((x) => x.kind === kind)!.asks} aria-label="The evidence" />
      <button className="btn sm" type="submit" disabled={w.busy}>
        Met
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** A met line's way back: it is not met after all. */
function Reopen({ api, n }: { readonly api: string; readonly n: number }) {
  const w = useWrite();
  return (
    <>
      <button type="button" className="oi-link" disabled={w.busy} title="It is not met after all" onClick={() => void w.run('POST', `${api}/ticks`, { criterion: n, open: true })}>
        Open again
      </button>
      <WriteError text={w.error} />
    </>
  );
}

/** The lines, each met one with its proof. */
export function DoneLines({ api, rows, author }: { readonly api: string; readonly rows: Lines['rows']; readonly author: boolean }) {
  return (
    <ul className="oi-checks">
      {rows.map((x) => (
        <li key={x.n} className={x.met ? 'met' : undefined}>
          <i aria-label={x.met ? 'Met' : 'Open'} role="img" />
          <span>
            <span dangerouslySetInnerHTML={{ __html: x.line.html }} />
            {x.met ? (
              <small>
                <span dangerouslySetInnerHTML={{ __html: x.met.html }} />
                {author ? <Reopen api={api} n={x.n} /> : null}
              </small>
            ) : null}
            {x.picture ? <CritPicture src={x.picture.src} name={x.picture.name} /> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DoneWhen({ m }: { readonly m: ItemModel }) {
  const folds = useFolds();
  const [ticking, setTicking] = useState(false);
  const c = m.criteria;
  if (!c) return null;
  const open = c.rows.filter((x) => !x.met);
  const met = c.rows.length - open.length;
  // Work that ended with every line met says so in one line; the proof is a press away.
  if (m.cls === 'done' && !open.length)
    return (
      <Fold id="done-when" title="Done when" n={c.rows.length} right={`${met} of ${c.rows.length} met, each with proof`}>
        <DoneLines api={m.api} rows={c.rows} author={false} />
      </Fold>
    );
  const few = m.cls === 'not-started' && c.rows.length > FIRST && !folds.open(ALL);
  return (
    <section className="oi-sec" id="done-when" data-sprout-panel="Done when" aria-labelledby="done-when-h">
      <div className="oi-head">
        <h2 id="done-when-h">Done when</h2>
        <GuideMark at="proof#see-how-far-it-is" />
        <Meter done={met} total={c.rows.length} what="met" />
        <span className="oi-n">{`${met} of ${c.rows.length} met`}</span>
        {m.author && !m.locked && open.length && !few ? (
          <button type="button" className="oi-link oi-end" aria-expanded={ticking} onClick={() => setTicking(!ticking)}>
            Mark a line met
          </button>
        ) : null}
      </div>
      {ticking ? <Tick api={m.api} open={open} code={!!c.code} close={() => setTicking(false)} /> : null}
      <DoneLines api={m.api} rows={few ? c.rows.slice(0, FIRST) : c.rows} author={m.author} />
      {few ? (
        <button type="button" className="oi-link" onClick={() => folds.set(ALL, true)}>
          {`Show all ${c.rows.length}`}
        </button>
      ) : null}
    </section>
  );
}
