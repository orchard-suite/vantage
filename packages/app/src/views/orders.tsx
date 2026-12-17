/**
 * The orders a space or a person reads (VAN-5049 point 17; orders-model.ts
 * reads them): one row per order, whose move it is, its items so far, and
 * the newest line of its log. The order's own page holds the whole log.
 * Orchestrate draws the same orders in motion, each with its act.
 * Titles and lines wrap and never cut, so a phone reads every word.
 */
import { useState, type FormEvent } from 'react';
import type { OrderRow, OrdersView } from '../../../hub/src/web/orders-model.ts';
import { goalsText, MOVE_CHIP, MOVE_TONE, MOVE_WORD } from '../../../hub/src/web/order-words.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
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

/** One order in motion: its act, by whose move it is. An agent's run is paused with a why; anything else opens the order. */
function MotionAct({ o }: { readonly o: OrderRow }) {
  const w = useWrite();
  const [pausing, setPausing] = useState(false);
  if (o.move === 'person')
    return (
      <a className="btn sm primary" href={o.href}>
        Answer
      </a>
    );
  if (o.move !== 'run')
    return (
      <a className="btn sm" href={o.href}>
        Open
      </a>
    );
  if (!pausing)
    return (
      <button type="button" className="btn sm" title="Nothing new starts until you let it through" onClick={() => setPausing(true)}>
        Pause
      </button>
    );
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '');
    void w.run('POST', `/api/v1/items/${encodeURIComponent(o.key)}/move`, { to: 'held', note }).then((ok) => ok && setPausing(false));
  };
  return (
    <form className="ord-pause" onSubmit={submit}>
      <input className="field" name="note" maxLength={4000} placeholder="Why pause it?" aria-label={`Why pause ${o.key}`} required autoFocus />
      <button className="btn sm primary" disabled={w.busy}>
        Pause the order
      </button>
      <button type="button" className="btn sm ghost" onClick={() => setPausing(false)}>
        Never mind
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** Which item an order is on, in a few words. */
export const orderAt = (o: OrderRow): string => (o.goals.total ? `Item ${Math.min(o.goals.done + 1, o.goals.total)} of ${o.goals.total}` : 'no items yet');

/** Where an order is, in a few words: which item it is on and whose move it is. */
const whereText = (o: OrderRow): string => (o.goals.total ? `${orderAt(o)}, ${o.move ? MOVE_WORD[o.move] : 'closed'}` : 'no items yet');

function MotionRow({ o }: { readonly o: OrderRow }) {
  return (
    <li className="ord-mo">
      <KeyChip k={o.key} href={o.href} card={{ title: o.title }} />
      <a className="ord-title" href={o.href}>
        {o.title}
      </a>
      <span className="ord-where">{whereText(o)}</span>
      {o.move ? (
        <span className="ord-move" data-tone={MOVE_TONE[o.move]}>
          {MOVE_CHIP[o.move]}
        </span>
      ) : (
        <span className="ord-move" data-tone="done">
          {o.class === 'parked' ? CLOSED_WORD.parked : CLOSED_WORD.done}
        </span>
      )}
      {o.move ? <MotionAct o={o} /> : null}
    </li>
  );
}

/**
 * The orders in motion, over Orchestrate's Initiatives (the approved site
 * plan): each open order that moves, with its act on the row, and one fold
 * for the orders that are paused or closed.
 */
export function InMotion({ v }: { readonly v: OrdersView }) {
  const moving = v.rows.filter((o) => o.move && o.move !== 'held');
  const rest = v.rows.filter((o) => !moving.includes(o));
  if (!v.rows.length) return null;
  const n = (k: number, one: string): string => `${k} ${one}${k === 1 ? '' : 's'}`;
  return (
    <section className="ord-motion" aria-label="Orders in motion">
      <header>
        <h2>In motion</h2>
        <span>
          {n(moving.length, 'order')}, {n(v.moves.run, 'agent')} building
        </span>
      </header>
      {moving.length ? (
        <ul className="ord-mos">
          {moving.map((o) => (
            <MotionRow key={o.key} o={o} />
          ))}
        </ul>
      ) : null}
      {rest.length ? (
        <details>
          <summary>All orders, paused and done</summary>
          <ul className="ord-mos">
            {rest.map((o) => (
              <MotionRow key={o.key} o={o} />
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
