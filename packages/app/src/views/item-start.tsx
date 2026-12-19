/**
 * What stops an item's start (VAN-0024), as item-start.ts lays it out and
 * the item's one card draws it (VAN-5017): each thing in the order to
 * clear it, numbered, with its act beside it. A record or a question that
 * waits on the reader is answered right here with the one question card;
 * anything else opens where it is done, or only waits. The first act
 * leads. Order it, for an initiative whose line waits on its hand-out, is
 * ready once the rows above it clear.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RunRef } from '../../../hub/src/web/item-run.ts';
import { Icon } from '../kit/icon.tsx';
import { WriteError } from '../kit/controls.tsx';
import { ItemQuestion } from './item-question.tsx';
import { useOrder } from './item-run.tsx';

type Start = NonNullable<ItemModel['blockers']>;
type Sheet = NonNullable<ItemModel['run']>;

const Ref = ({ r }: { readonly r: RunRef }) => (r.url ? <a href={r.url}>{r.title}</a> : <span>{r.title}</span>);

/** The start itself: the order that carries it, Order it, or why nothing can order it. Order it waits for the rows above. */
export function Go({ run, ready, left }: { readonly run: Sheet; readonly ready: boolean; readonly left: number }) {
  const order = useOrder();
  if (run.carried)
    return (
      <p className="blk-said">
        In order <Ref r={{ ...run.carried, title: `${run.carried.key} (${run.carried.title})` }} />. It starts as that order runs.
      </p>
    );
  if (!run.order) return run.why ? <p className="blk-said">{run.why}</p> : null;
  const ask = run.order;
  return (
    <>
      <p className="blk-said">{ready ? `One order runs its ${run.next.length + run.more} open parts one at a time, in the order below.` : `When the ${left === 1 ? 'step above is' : `${left} steps above are`} done, come back and start it here.`}</p>
      <button className="btn primary" type="button" disabled={!ready || order.busy} onClick={() => void order.open(ask)}>
        <Icon name="play" size={14} />
        Order it
      </button>
      <WriteError text={order.error} />
    </>
  );
}

/** Each thing the item cannot start without, in the order to clear it; the first act that is the reader's own leads. */
export function StartSteps({ s }: { readonly s: Start }) {
  const lead = s.steps.find((x) => x.open && x.yours);
  return (
    <>
      {s.steps.length ? (
        <ol className="blk-steps">
          {s.steps.map((x, i) => (
            <li key={x.id} className={x.wait ? 'wait' : undefined}>
              <span className="blk-n">{i + 1}</span>
              <div className="blk-b">
                <p dangerouslySetInnerHTML={{ __html: x.html }} />
                {x.card ? <ItemQuestion card={x.card} /> : null}
              </div>
              {x.open ? (
                <a className={x === lead ? 'btn sm primary' : 'btn sm'} href={x.open.href}>
                  {x.open.label}
                  <Icon name="right" size={14} />
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {s.handout ? <p className="blk-said" dangerouslySetInnerHTML={{ __html: s.handout.html }} /> : null}
    </>
  );
}

/** When it ends, under the card's acts: how long once it starts, or that the start unlocks when the rows above clear. */
export const startTime = (s: Start): string => {
  const n = s.steps.length;
  return n ? `Start unlocks here when ${n === 1 ? 'it is' : n === 2 ? 'both are' : `all ${n} are`} done. Then ${s.span} of agent time.` : `Done ${s.span} after it starts.`;
};
