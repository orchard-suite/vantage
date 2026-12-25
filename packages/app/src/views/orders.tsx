/**
 * The orders a space or a person reads (VAN-5049 point 17; orders-model.ts
 * reads them): one row per order, whose move it is, its items so far, and
 * the newest line of its log. The order's own page holds the whole log.
 * Titles and lines wrap and never cut, so a phone reads every word.
 */
import type { OrderRow, OrdersView } from '../../../hub/src/web/orders-model.ts';
import { goalsText, MOVE_TONE, MOVE_WORD } from '../../../hub/src/web/order-words.ts';
import { whenText } from '../../../hub/src/day.ts';
import { KeyChip } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';

const CLOSED_WORD = { done: 'done', parked: 'stopped' } as const;

/** Whose move, for each kind of move that has an open order, as one line. */
export function movesText(v: OrdersView): string {
  const parts = (['person', 'held', 'machine', 'run', 'proof'] as const).filter((m) => v.moves[m]).map((m) => `${v.moves[m]} ${MOVE_WORD[m]}`);
  return parts.length ? parts.join(', ') : 'none open';
}

export function OrderList({ v }: { readonly v: OrdersView }) {
  return (
    <ul className="ord-list">
      {v.rows.map((o) => (
        <li key={o.key} className="ord-row">
          <div className="ord-top">
            <KeyChip k={o.key} href={o.href} card={{ title: o.title }} />
            <a className="ord-title" href={o.href}>
              {o.title}
            </a>
            {o.move ? (
              <span className="ord-move" data-tone={MOVE_TONE[o.move]}>
                {MOVE_WORD[o.move]}
              </span>
            ) : (
              <span className="ord-move" data-tone="done">
                {o.class === 'parked' ? CLOSED_WORD.parked : CLOSED_WORD.done}
              </span>
            )}
          </div>
          <div className="ord-sub">
            <span>{goalsText(o.goals)}</span>
            {o.line ? <Time at={o.line.at}>{whenText(o.line.at)}</Time> : null}
          </div>
          {o.line ? <p className="ord-line">{o.line.text}</p> : null}
        </li>
      ))}
    </ul>
  );
}

/** Which item an order is on, in a few words. */
export const orderAt = (o: OrderRow): string => (o.goals.total ? `Item ${Math.min(o.goals.done + 1, o.goals.total)} of ${o.goals.total}` : 'no items yet');
