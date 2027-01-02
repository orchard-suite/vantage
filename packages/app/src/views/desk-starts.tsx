/**
 * The card of a plan that started by itself and found work to change
 * (VAN-3211): how much of it still holds, a ticked row for each change, what
 * waits until the reader answers, and the two answers.
 */
import type { Act } from '../../../hub/src/web/desk-stage-model.ts';
import { tickLabel } from '../../../hub/src/web/desk-stage-model.ts';
import type { StartsCard, StartsRow } from '../../../hub/src/desk/starts-card.ts';

interface Ticks {
  readonly on: ReadonlySet<string>;
  readonly set: (id: string, on: boolean) => void;
}

const kept = (r: StartsRow, on: ReadonlySet<string>): boolean => r.ids.every((id) => on.has(id));

export function StartsRows({ c, ticks }: { readonly c: StartsCard; readonly ticks: Ticks }) {
  return (
    <div className="st-plan">
      <p className="st-says">{c.says}</p>
      <div className="st-rows">
        {c.rows.map((r) => (
          <label key={r.ids.join(' ')}>
            <input type="checkbox" checked={kept(r, ticks.on)} onChange={(e) => r.ids.forEach((id) => ticks.set(id, e.target.checked))} />
            <span>
              <b>{r.line}</b>
              {r.why ? <small>{r.why}</small> : null}
            </span>
          </label>
        ))}
      </div>
      <p className="until">
        <b>Until you approve:</b> {c.until}
      </p>
    </div>
  );
}

export function StartsActs({ acts, rows, on, busy, choose }: { readonly acts: readonly Act[]; readonly rows: readonly StartsRow[]; readonly on: ReadonlySet<string>; readonly busy: boolean; readonly choose: (a: Act) => void }) {
  const n = rows.filter((r) => kept(r, on)).length;
  return (
    <div className="day-acts" role="group" aria-label="Your answer">
      {acts.map((a) => (
        <button key={a.label} type="button" className={`btn${a.primary ? ' primary' : ''}`} disabled={busy || Boolean(a.ticks && !n)} onClick={() => choose(a)}>
          {a.ticks ? tickLabel(n, rows.length, a.label) : a.label}
        </button>
      ))}
    </div>
  );
}
