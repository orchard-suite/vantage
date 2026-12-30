/**
 * A new item and the one it may repeat, side by side (VANR-391): the one
 * filed first is marked and chosen, and only the words one side says are
 * marked. Its three acts are the hub's: keep the first and fold the other
 * in, keep the other instead, or say they are different work.
 */
import { WriteError } from '../kit/controls.tsx';
import { useRef, useState } from 'react';
import type { Repeat } from '../../../hub/src/web/desk-stage-model.ts';
import type { Twin, TwinAct } from '../../../hub/src/desk/repeats.ts';
import { wordDiff, type Word } from '../../../hub/src/web/word-diff.ts';
import { useActs } from '../lib/acts.tsx';
import { send } from '../lib/api.ts';
import { isMovedOn, useSeen } from '../lib/seen.ts';
import { KeyChip } from '../kit/marks.tsx';
import { Icon } from '../kit/icon.tsx';

/** The line over a card's paper that says another item asks the same, and opens the compare. */
export function RepeatLine({ r, onCompare }: { readonly r: Repeat; readonly onCompare: () => void }) {
  const o = r.other;
  return (
    <p className="sg-twin">
      <span className="sg-twin-eq" aria-hidden="true">
        =
      </span>
      <span>
        <KeyChip k={o.key} href={o.href} card={{ title: o.title }} /> {r.same ? 'says the same, word for word.' : 'asks the same thing.'} {r.first === 'other' ? 'It came first.' : 'This one came first.'}
      </span>
      <button type="button" className="btn sm" onClick={onCompare}>
        Compare
      </button>
    </p>
  );
}

function Side({ t, words, first }: { readonly t: Twin; readonly words: readonly Word[]; readonly first: boolean }) {
  return (
    <section className={`cmp-side${first ? ' cmp-first' : ''}`} aria-label={`${t.key}${first ? ', filed first' : ''}`}>
      <header>
        <KeyChip k={t.key} href={t.href} />
        <span>{first ? 'First' : 'Second'}</span>
        <span className="cmp-day">{t.filed}</span>
      </header>
      <h3>{t.title}</h3>
      <p className="cmp-text">
        {words.length
          ? words.map((w, i) => (
              <span key={i}>
                {w.own ? <ins>{w.t}</ins> : w.t}{' '}
              </span>
            ))
          : 'No words in its body.'}
      </p>
    </section>
  );
}

/** The two side by side, the first on the left, and the three acts. */
export function Compare({ r, onDone, onBack }: { readonly r: Repeat; readonly onDone: (text: string) => void; readonly onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const seen = useSeen();
  const { refresh } = useActs();
  const keys = useRef(new Map<TwinAct, string>());
  const [a, b] = r.first === 'other' ? [r.other, r.self] : [r.self, r.other];
  const d = wordDiff(`${a.title} ${a.text}`, `${b.title} ${b.text}`);
  const cut = a.title.split(/\s+/).filter(Boolean).length;
  const cutB = b.title.split(/\s+/).filter(Boolean).length;
  const run = (act: TwinAct, said: string): void => {
    const key = keys.current.get(act) ?? crypto.randomUUID();
    keys.current.set(act, key);
    setBusy(true);
    setErr(null);
    send('POST', act.api, act.body, { 'idempotency-key': key, ...seen })
      .then(() => onDone(said))
      .catch((e: Error) => {
        keys.current.delete(act);
        setBusy(false);
        setErr(e.message);
        if (isMovedOn(e.message)) void refresh().catch(() => undefined);
      });
  };
  return (
    <div className="cmp">
      <div className="cmp-pair">
        <Side t={a} words={d.a.slice(cut)} first />
        <Side t={b} words={d.b.slice(cutB)} first={false} />
      </div>
      <div className="cmp-acts">
        <button type="button" className="btn primary" disabled={busy} onClick={() => run(r.keepFirst, `${b.key} folded into ${a.key}.`)}>
          <Icon name="check" size={14} />
          <span className="lbl">{r.keepFirst.label}</span>
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => run(r.keepLater, `${a.key} folded into ${b.key}.`)}>
          <span className="lbl">{r.keepLater.label}</span>
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => run(r.differ, `${r.self.key} and ${r.other.key} are linked as related.`)}>
          <span className="lbl">{r.differ.label}</span>
        </button>
        <button type="button" className="btn ghost" onClick={onBack}>
          <Icon name="left" size={14} />
          <span className="lbl">Back</span>
        </button>
      </div>
      <p className="cmp-says">{`The one you fold in closes as a repeat. Its notes and links move to the one you keep.`}</p>
      <WriteError text={err ?? null} />
    </div>
  );
}
