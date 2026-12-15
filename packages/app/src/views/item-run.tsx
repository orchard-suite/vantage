/**
 * An initiative's run sheet (VAN-3181), the head of its page: how it
 * stands, its parts done of the total, the part at work and its builder,
 * the agent time left, what shipped and when, the parts still to run in
 * order, and what crosses other work. Order it opens one order for the
 * whole initiative; a part after the first starts from the top, with every
 * part before it (VAN-5063).
 */
import { useState } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RunRef } from '../../../hub/src/web/item-run.ts';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';
import { WriteError } from '../kit/controls.tsx';
import { Time } from '../kit/time.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { whoName } from '../lib/people.ts';

type Sheet = NonNullable<ItemModel['run']>;
type Ask = NonNullable<Sheet['order']>;

const Ref = ({ r }: { readonly r: RunRef }) => (r.url ? <a href={r.url}>{r.title}</a> : <span>{r.title}</span>);

/** Opens an order: a new item of the orders kind that waits on each goal, in the order they run. */
function useOrder(): { readonly open: (ask: Ask) => Promise<boolean>; readonly busy: boolean; readonly error: string | null } {
  const w = useWrite();
  const { refresh } = useActs();
  const open = (ask: Ask): Promise<boolean> =>
    w.run<{ key?: string; item?: { key?: string } }>('PUT', '/api/v1/items', { kind: ask.orders, title: ask.title }, async (answer) => {
      const key = answer.key ?? answer.item?.key;
      if (!key) throw new Error('The order did not land; try again.');
      for (const goal of ask.goals) await send('POST', `/api/v1/items/${encodeURIComponent(key)}/links`, { rel: 'waits-on', target: goal });
      await refresh();
    });
  return { open, busy: w.busy, error: w.error };
}

export function RunSheet({ r }: { readonly r: Sheet }) {
  const order = useOrder();
  const [picked, pick] = useState<string | undefined>(undefined);
  const first = r.next.find((p) => !p.live);
  return (
    <section className="run-sheet" aria-labelledby="run-sheet-h">
      <header className="run-top">
        <h2 id="run-sheet-h">
          <span className={`run-word ${r.tone}`}>
            <i aria-hidden="true" />
            {r.word}
          </span>
        </h2>
        <div className="run-act">
          {r.carried ? (
            <span className="run-carried">
              In order <Ref r={{ ...r.carried, title: `${r.carried.key} (${r.carried.title})` }} />
            </span>
          ) : r.order ? (
            <button className="btn primary" type="button" disabled={order.busy} title={`One order runs its ${r.next.length + r.more} open parts one at a time, in this order`} onClick={() => void order.open(r.order!)}>
              Order it
            </button>
          ) : r.why ? (
            <span className="run-why">{r.why}</span>
          ) : null}
        </div>
      </header>
      <WriteError text={order.error} />
      <dl className="run-facts">
        <div>
          <dt>Done</dt>
          <dd>
            {r.done} of {r.total}
          </dd>
        </div>
        <div>
          <dt>Left</dt>
          <dd>{r.left}</dd>
        </div>
        <div>
          <dt>At work</dt>
          <dd>{r.live ? <><Ref r={r.live} />{r.live.builder ? <small> · {whoName(toWho(r.live.builder))}</small> : null}</> : first ? <>Nothing now. Next: <Ref r={first} /></> : 'Nothing'}</dd>
        </div>
      </dl>
      <div className="run-cols">
        <div>
          <h3>Runs next, in this order</h3>
          <ol className="run-next">
            {r.next.map((p, i) => (
              <li key={p.key} className={[p.live ? 'live' : '', picked === p.key ? 'pick' : ''].filter(Boolean).join(' ') || undefined}>
                <span className="run-n">{i + 1}</span>
                <span className="run-t">
                  <Ref r={p} /> <span className="key">{p.key}{p.live ? ' · at work' : ''}</span>
                </span>
                {p.start && !r.carried ? (
                  picked === p.key ? (
                    <span className="run-start">
                      <span>Starts with the {p.start.goals.length - 1} part{p.start.goals.length === 2 ? '' : 's'} before it.</span>
                      <button className="btn sm primary" type="button" disabled={order.busy} onClick={() => void order.open(p.start!)}>
                        Start from the top
                      </button>
                      <button className="btn sm" type="button" onClick={() => pick(undefined)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button className="btn sm run-pick" type="button" onClick={() => pick(p.key)} aria-label={`Start ${p.key} from the top`}>
                      Start here
                    </button>
                  )
                ) : null}
              </li>
            ))}
            {r.more ? <li className="run-quiet">{r.more} more</li> : null}
            {!r.next.length ? <li className="run-quiet">Nothing left to run</li> : null}
          </ol>
        </div>
        <div>
          <h3>Shipped</h3>
          <ul className="run-list">
            {r.shipped.map((s) => (
              <li key={s.key}>
                <Ref r={s} />
                <Time at={s.at}>{s.day}</Time>
              </li>
            ))}
            {r.earlier ? <li className="run-quiet">{r.earlier} earlier</li> : null}
            {!r.shipped.length ? <li className="run-quiet">Nothing yet</li> : null}
          </ul>
          <h3>Crosses</h3>
          <ul className="run-list">
            {r.waits.map((w) => (
              <li key={`w-${w.key}`} className="bad">
                <span>
                  <Ref r={w} /> <span className="key">{w.key}</span>
                </span>
                <small>{w.says}</small>
              </li>
            ))}
            {r.waitedBy.map((w) => (
              <li key={`b-${w.key}`}>
                <span>
                  <Ref r={w} /> <span className="key">{w.key}</span>
                </span>
                <small>{w.says}</small>
              </li>
            ))}
            {!r.waits.length && !r.waitedBy.length ? <li className="run-quiet">Nothing waits either way</li> : null}
          </ul>
        </div>
      </div>
    </section>
  );
}
