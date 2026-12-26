/**
 * The start ask (VAN-3211): what a person should know before they start an
 * item, each thing with its fixes beside it, the two hard limits, and the
 * start itself. A person's start wins, so the ask never refuses: it says,
 * and the person picks. Orchestrate's Plan look and an item's own page
 * draw this one ask from the one start answer.
 */
import type { StartAnswer, StartFix } from '../../../hub/src/tracking/start.ts';
import { useState, type ReactNode } from 'react';
import { readStart, useStarted } from '../lib/started.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

export { readStart };

/** Runs one fix: its call, or its page. `after` runs once the call is saved, in place of reading the page again. */
export async function runFix(w: Write, f: StartFix, after?: () => Promise<void>): Promise<boolean> {
  if (f.href) {
    location.assign(f.href);
    return true;
  }
  return f.call ? w.run(f.call.method, f.call.url, f.call.body, after) : false;
}

/** The start ask: each thing to know first with its fixes, the two hard limits, and the start. */
export function StartAsk({ a, close }: { readonly a: StartAnswer; readonly close: () => void }) {
  const w = useWrite();
  const started = useStarted();
  const act = async (f: StartFix): Promise<void> => {
    if (await runFix(w, f, () => started(a.item))) close();
  };
  const n = a.warnings.length + (a.queue ? 1 : 0);
  const things = n === 1 ? 'One thing' : `${['Two', 'Three', 'Four'][n - 2] ?? n} things`;
  const rows = [...a.warnings.map((x) => ({ id: x.id, why: x.why, fixes: x.fixes })), ...(a.queue ? [{ id: 'queue', ...a.queue }] : [])];
  return (
    <div className="pr-pop" role="dialog" aria-label={`Start ${a.item}`}>
      <h4>Start {a.item} now?</h4>
      <div className="pr-pops">You can. {things} to know first, each with its fix.</div>
      {rows.map((x) => (
        <div className="pr-w" key={x.id + x.why}>
          <span className="pr-i">!</span>
          <div>
            <p>{x.why}</p>
            <div className="pr-acts">
              {x.fixes.map((f) => (
                <button key={f.label} type="button" className={`btn sm${f.label === 'Start anyway' ? ' ghost' : ''}`} disabled={w.busy} onClick={() => void act(f)}>
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      ))}
      <div className="pr-wall">
        <b>The two hard limits</b>
        <span>
          Builders at once: {a.limits.builders.at}
          {a.limits.builders.of !== undefined ? ` of ${a.limits.builders.of}` : ''}
        </span>
        {a.limits.spend ? <span>Spend: {a.limits.spend.line}</span> : null}
      </div>
      <WriteError text={w.error} />
      <div className="pr-foot">
        <button type="button" className="btn sm ghost" onClick={close}>
          Cancel
        </button>
        <button type="button" className="btn sm primary" disabled={w.busy} onClick={() => void act(a.go)}>
          {a.go.label}
        </button>
      </div>
    </div>
  );
}

/**
 * A start from an item's own page. A press reads the start answer: with
 * nothing to know first it starts, and with anything it opens the ask.
 * Work no builder takes has no answer, and starts as `plain` says.
 */
export function useStart(item: string, plain?: () => void): { readonly press: () => Promise<void>; readonly busy: boolean; readonly error: string | null; readonly open: boolean; readonly ask: ReactNode } {
  const w = useWrite();
  const started = useStarted();
  const [asked, setAsked] = useState<StartAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const press = async (): Promise<void> => {
    setError(null);
    try {
      const a = await readStart(item);
      if (!a) return plain?.();
      if (!a.can) return setError(`${a.not ?? `${item} cannot start now`}.`);
      if (!a.warnings.length && !a.queue) return void (await runFix(w, a.go, () => started(item)));
      setAsked(a);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The start could not be read.');
    }
  };
  const ask = asked ? (
    <div className="pr-anchor item-ask">
      <StartAsk a={asked} close={() => setAsked(null)} />
    </div>
  ) : null;
  return { press, busy: w.busy, error: error ?? w.error, open: !!asked, ask };
}
