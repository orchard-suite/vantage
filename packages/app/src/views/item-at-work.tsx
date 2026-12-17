/**
 * What leads an item's page once agents work it (VANW-2145): the run on
 * it, with Steer and Stop, and the order that holds it, or why nothing can
 * start that order and how its person mends it. What waits on a person
 * first is the start box above it (item-start.tsx). Taking the item by
 * hand is never here; it is the last choice, in the move card's menu.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { Icon } from '../kit/icon.tsx';
import { ActButton, LiveStrip } from './item-runs.tsx';

type Order = NonNullable<ItemModel['order']>;

/** Words with `code` in backticks, drawn as code. */
function Coded({ text }: { readonly text: string }) {
  return (
    <>
      {text.split('`').map((x, i) => (i % 2 ? <code key={i}>{x}</code> : x))}
    </>
  );
}

/** The order: its link and whose move it is; when nothing can start it, why, and the fix. */
function OrderLine({ o }: { readonly o: Order }) {
  return (
    <div className={o.stuck ? 'aw-order stuck' : 'aw-order'}>
      <p className="aw-says">
        {o.self ? null : (
          <>
            In order{' '}
            <a href={o.url}>
              {o.key} {o.title}
            </a>
            .{' '}
          </>
        )}
        {o.says}
      </p>
      {o.stuck ? (
        <ul className="aw-fixes" aria-label="How to fix it">
          {o.stuck.fixes.map((f) => (
            <li key={f}>
              <Coded text={f} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Whether the page leads with the work: a run on it now, or an order that holds it, or an order nothing can start. */
export function atWork(m: ItemModel): boolean {
  const live = m.agents?.runs.live;
  const running = !!m.agents?.floor || (!!live && live.outcome === null);
  return !m.agents?.runs.question && (running || (!!m.order && (!m.order.self || !!m.order.stuck)));
}

/** The run that works it and the order that holds it, with Steer and Stop; nothing when neither does. */
export function AtWork({ m }: { readonly m: ItemModel }) {
  if (!atWork(m)) return null;
  const runs = m.agents?.runs;
  const stuck = !!m.order?.stuck;
  // The Floor card carries its own Steer and Stop; a run with none is stopped here.
  const stop = !m.agents?.floor && m.stops;
  return (
    <section className={stuck ? 'aw stuck' : 'aw'} aria-labelledby="aw-h">
      <p className="aw-top" id="aw-h">
        {stuck ? 'Nobody can start it' : m.agents?.floor?.state === 'stopped' ? 'Its agent stopped' : m.agents?.floor || (runs?.live && runs.live.outcome === null) ? 'An agent works it' : 'Ordered'}
      </p>
      {runs ? <LiveStrip floor={m.agents?.floor} live={runs.live} reader={m.reader} asking={false} /> : null}
      {m.order ? <OrderLine o={m.order} /> : null}
      {stop || (m.order && !m.order.self) ? (
        <div className="aw-acts">
          {m.order && !m.order.self ? (
            <a className="btn sm" href={m.order.url}>
              Open the order
              <Icon name="right" size={14} />
            </a>
          ) : null}
          {stop ? (
            <ActButton url={`${m.api}/release`} body={{ person: m.stops }} label="Stop the agent" title="Stop the agent working on this">
              <Icon name="close" size={14} />
            </ActButton>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
