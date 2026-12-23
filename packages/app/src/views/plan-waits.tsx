/**
 * A plan row's place in the plan's graph (VAN-3211; frontier.ts reads it):
 * the cell that says it starts at once or what it comes after, and the
 * panel under the row that names each wait, who set it and why, and the
 * fixes for a wait on work outside the plan. Whoever fills the plan adds a
 * wait or takes one away, in one act each; the hub's later passes keep both.
 */
import type { PlanRow, PlanState } from '../../../hub/src/web/plan-page.ts';
import type { WaitOn } from '../../../hub/src/tracking/frontier.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

/** Who set a wait, as its row says it. */
const setBy = (x: WaitOn): string => (x.by === 'hub' ? 'The hub set it' : x.by === 'agent' ? 'An agent set it' : 'A person set it');

/** The row's cell: a few words, and the way into its waits. */
export function Starts({ r, state, open, toggle }: { readonly r: PlanRow; readonly state: PlanState; readonly open: boolean; readonly toggle: () => void }) {
  if (!r.starts) return <span />;
  const waits = r.waits ?? [];
  const text = r.starts === 'waits' && waits[0] ? `After ${waits[0].name}${waits.length > 1 ? ` +${waits.length - 1}` : ''}` : r.starts === 'working' ? 'Started' : r.starts === 'own' ? "A person's" : state === 'draft' ? 'At once' : 'Can start';
  return (
    <button type="button" className={`pl-go ${r.starts}${waits.some((x) => x.outside) ? ' out' : ''}`} aria-expanded={open} aria-label={`${r.key}: ${text}. Its waits`} onClick={toggle}>
      {r.starts === 'now' ? <span className="pl-dot" /> : null}
      <span>{text}</span>
    </button>
  );
}

/** The panel under a row: each wait, and the one field that adds one. */
export function Waits({ r, plan, state, fills, rows }: { readonly r: PlanRow; readonly plan: string; readonly state: PlanState; readonly fills: boolean; readonly rows: readonly PlanRow[] }) {
  const w = useWrite();
  const waits = r.waits ?? [];
  const link = (target: string, remove?: true): void => void w.run('POST', `/api/v1/items/${encodeURIComponent(r.key)}/links`, { rel: 'waits-on', target, ...(remove ? { remove } : {}) });
  const put = (body: Record<string, unknown>): void => void w.run('PUT', '/api/v1/items', body);
  const can = rows.filter((o) => !o.done && o.key !== r.key && !waits.some((x) => x.name === o.key));
  const free = r.starts === 'own' ? "and it is a person's own work, so no builder takes it" : state === 'draft' ? 'so it starts at once when the plan runs' : r.starts === 'working' ? 'and it has started' : 'so it starts as a builder is free';
  return (
    <div className="pl-w">
      {waits.length ? (
        waits.map((x) => (
          <div className="pl-wr" key={x.name}>
            {x.url ? (
              <a className="pl-key" href={x.url}>
                {x.name}
              </a>
            ) : (
              <span className="pl-key">{x.name}</span>
            )}
            <div className="pl-wb">
              {x.title ? <div className="pl-wt">{x.title}</div> : null}
              <div className="pl-wy">
                {setBy(x)}
                {x.why ? `: ${x.why}` : '.'}
              </div>
              {x.outside ? <div className="pl-wo">It is outside this plan, so nothing here starts it.</div> : null}
            </div>
            {fills ? (
              <span className="pl-wa">
                {x.outside ? (
                  <button type="button" className="btn sm" disabled={w.busy} onClick={() => put({ item: x.name, plan })}>
                    Add it to the plan
                  </button>
                ) : null}
                {x.outside && state === 'running' ? (
                  <button type="button" className="btn sm" disabled={w.busy} onClick={() => put({ item: r.key, start: 'anyway' })}>
                    Start past it
                  </button>
                ) : null}
                <button type="button" className="btn sm ghost" disabled={w.busy} aria-label={`${r.key} no longer waits on ${x.name}`} onClick={() => link(x.name, true)}>
                  Remove
                </button>
              </span>
            ) : null}
          </div>
        ))
      ) : (
        <div className="pl-wn">It waits on nothing, {free}.</div>
      )}
      {fills && can.length ? (
        <select className="field pl-ws" aria-label={`Make ${r.key} wait on another item of the plan`} value="" disabled={w.busy} onChange={(e) => e.target.value && link(e.target.value)}>
          <option value="">Make it wait on…</option>
          {can.map((o) => (
            <option key={o.key} value={o.key}>
              {o.key} {o.title}
            </option>
          ))}
        </select>
      ) : null}
      <WriteError text={w.error} />
    </div>
  );
}
