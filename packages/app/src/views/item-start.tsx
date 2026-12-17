/**
 * Whether an item can start, and what stops it (VAN-0024, VAN-5067), as
 * item-start.ts lays it out: one line that says ready or not, then each
 * thing in the order to clear it, numbered, with its act beside it. A
 * record or a question that waits on the reader is answered right here
 * with the one question card; anything else opens where it is done, or
 * only waits. The start comes last, in the same box: Order it, for an
 * initiative whose line waits on its hand-out, ready once the rows above
 * it clear; for any other item, Start, on an agent template or a machine,
 * which waits for the rows above in the same way.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RunRef } from '../../../hub/src/web/item-run.ts';
import { Icon } from '../kit/icon.tsx';
import { WriteError } from '../kit/controls.tsx';
import { ItemQuestion } from './item-question.tsx';
import { useOrder } from './item-run.tsx';
import { StartMenu } from './item-runs.tsx';

type Start = NonNullable<ItemModel['blockers']>;
type Sheet = NonNullable<ItemModel['run']>;

const Ref = ({ r }: { readonly r: RunRef }) => (r.url ? <a href={r.url}>{r.title}</a> : <span>{r.title}</span>);

/** The start itself: the order that carries it, Order it, or why nothing can order it. Order it waits for the rows above. */
function Go({ run, ready, left }: { readonly run: Sheet; readonly ready: boolean; readonly left: number }) {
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

export function StartBox({ s, run, api, start }: { readonly s: Start; readonly run?: Sheet | undefined; readonly api: string; readonly start?: ItemModel['start'] }) {
  const go = s.go && run;
  // Nothing stops it and nothing waits to be started: the work moves, and its sheet or forecast says how.
  if (!s.steps.length && !go && !s.handout && !start) return null;
  return (
    <section className={`blk${s.ready ? ' ready' : ''}`} aria-labelledby="go-h">
      <h2 className="blk-head" id="go-h">
        <i aria-hidden="true" />
        {s.head}
      </h2>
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
                <a className="btn sm" href={x.open.href}>
                  {x.open.label}
                  <Icon name="right" size={14} />
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {s.handout ? <p className="blk-said" dangerouslySetInnerHTML={{ __html: s.handout.html }} /> : null}
      {go ? (
        <div className="blk-go">
          <Go run={run} ready={s.ready} left={s.steps.length} />
        </div>
      ) : start ? (
        <div className="blk-go">
          {s.steps.length ? <p className="blk-said">{`When the ${s.steps.length === 1 ? 'step above is' : `${s.steps.length} steps above are`} done, come back and start it here.`}</p> : null}
          <StartMenu api={api} start={start} wait={s.steps.length > 0} />
        </div>
      ) : null}
      <p className="blk-time">{s.time}</p>
    </section>
  );
}
