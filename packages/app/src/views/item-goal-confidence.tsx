/**
 * How sure a goal's owner is of it (VAN-3161 point 3): a mark of three
 * steps beside the goal's progress, and for the owner, one click to say
 * it. High needs no reason; medium and low say what is in the way.
 */
import { useRef, useState, type FormEvent } from 'react';
import { CONFIDENCES, type Confidence } from '../../../hub/src/tracking/goal-owner.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

const WORD: Record<Confidence, string> = { high: 'High', medium: 'Medium', low: 'Low' };
/** How many of the mark's three steps a level fills, so it reads with no color. */
const STEPS: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

/** The mark: three steps, as many filled as the owner is sure, with the level in words. */
export function ConfidenceMark({ level, day, short }: { readonly level: Confidence; readonly day: string; readonly short?: boolean }) {
  const words = `Its owner's confidence is ${level}, set ${day}`;
  return (
    <span className={`gl-conf ${level}`} title={words} aria-label={words} role="img">
      <span className="gl-conf-steps" aria-hidden="true">
        {[1, 2, 3].map((n) => (
          <i key={n} className={n <= STEPS[level] ? 'on' : undefined} />
        ))}
      </span>
      {short ? WORD[level] : `${WORD[level]} confidence`}
    </span>
  );
}

/** The owner says how sure they are: three buttons, one click each, and a line for why. */
export function ConfidenceForm({ api, now, id = '' }: { readonly api: string; readonly now?: Confidence | undefined; /** Set apart the ids of one form among several on a page. */ readonly id?: string }) {
  const w = useWrite();
  const why = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState<Confidence>();
  const say = (level: Confidence): void => {
    const note = why.current?.value.trim() ?? '';
    if (!note && level !== 'high') {
      setMissing(level);
      why.current?.focus();
      return;
    }
    setMissing(undefined);
    void w.run('POST', `${api}/confidence`, { level, ...(note ? { note } : {}) }).then((ok) => {
      if (ok && why.current) why.current.value = '';
    });
  };
  return (
    <form className="work-confidence gl-form" onSubmit={(e: FormEvent) => e.preventDefault()} aria-label="How sure are you of this goal?">
      <span className="gl-basis" id={`gl-sure${id}`}>
        How sure are you?
      </span>
      <span className="gl-conf-pick" role="group" aria-labelledby={`gl-sure${id}`}>
        {CONFIDENCES.map((c) => (
          <button key={c} type="button" className={c === now ? 'btn sm' : 'btn sm ghost'} disabled={w.busy} aria-pressed={c === now} onClick={() => say(c)}>
            {WORD[c]}
          </button>
        ))}
      </span>
      <label className="sr-only" htmlFor={`gl-why${id}`}>
        What is in the way
      </label>
      <input className="field" id={`gl-why${id}`} name="note" ref={why} maxLength={4000} placeholder="What is in the way" aria-describedby={missing ? `gl-why-need${id}` : undefined} />
      {missing ? (
        <span className="gl-pacew behind" id={`gl-why-need${id}`} role="status">
          {`Say what is in the way, then press ${WORD[missing]} again.`}
        </span>
      ) : null}
      <WriteError text={w.error} />
    </form>
  );
}
