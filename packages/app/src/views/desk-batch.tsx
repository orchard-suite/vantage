/**
 * A batch of records on the Inbox's card: one table, a row for each record
 * that waits on the reader, each with its tick, its key, what accepting it
 * binds, and who it names to decide it. The card's acts rule the ticked
 * rows in one press, each row as its own record.
 */
import type { StageView } from '../../../hub/src/web/desk-stage-model.ts';
import { named } from '../lib/people.ts';
import { KeyChip } from '../kit/marks.tsx';
import type { Ticks } from './desk-stage-body.tsx';

type Batch = Extract<StageView, { readonly form: 'batch' }>;

/** Who a row names to decide it, by the names people go by. */
const decides = (d: readonly string[]): string => (d.length ? d.map(named).join(', ') : 'Nobody named: it waits on its owner');

export function BatchTable({ s, ticks }: { readonly s: Batch; readonly ticks: Ticks }) {
  const all = s.rows.length;
  const on = s.rows.filter((r) => ticks.on.has(r.ref)).length;
  return (
    <section className="sg-board sg-batch" aria-label={s.batch}>
      <header>
        <b>{s.batch}</b>
        <span>{on === all ? `All ${all} ticked` : `${on} of ${all} ticked`}</span>
      </header>
      <table className="sg-bt">
        <thead>
          <tr>
            <th>
              <input type="checkbox" aria-label="Tick every record" checked={on === all} ref={(el) => void (el && (el.indeterminate = on > 0 && on < all))} onChange={(e) => s.rows.forEach((r) => ticks.set(r.ref, e.currentTarget.checked))} />
            </th>
            <th>Record</th>
            <th>If you accept</th>
            <th>Decides it</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r) => (
            <tr key={r.ref} className={ticks.on.has(r.ref) ? undefined : 'off'}>
              <td>
                <input type="checkbox" aria-label={`Tick ${r.ref}`} checked={ticks.on.has(r.ref)} onChange={(e) => ticks.set(r.ref, e.currentTarget.checked)} />
              </td>
              <td>
                <KeyChip k={r.ref} href={r.url} />
              </td>
              <td>
                <div className="sg-ch">
                  <span className="sg-ct">{r.title}</span>
                  {r.lead && r.lead !== r.title ? <span className="sg-cp">{r.lead}</span> : null}
                </div>
              </td>
              <td className="sg-cp">{decides(r.deciders)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
