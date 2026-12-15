/**
 * What leads an item's page once agents work it (VANW-2145). First, what
 * waits on its person: the approvals, answers, and rulings its path needs
 * from them before any lane moves. Then the work itself: the run on it,
 * with Steer and Stop, and the order that holds it, or why nothing can
 * start that order and how its person mends it. Taking the item by hand
 * is never here; it is the last choice, in the move card's menu.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { toWho } from '../../../hub/src/auth/address.ts';
import { Icon } from '../kit/icon.tsx';
import { ActButton, LiveStrip } from './item-runs.tsx';

type Order = NonNullable<ItemModel['order']>;

/** The steps of its path that its owner takes, when the reader owns it; none otherwise. */
export function ownSteps(m: ItemModel): readonly { readonly html: string }[] {
  const mine = !!m.owner && !!m.me && toWho(m.owner) === m.me;
  return mine ? (m.path?.person ?? []).filter((s) => s.act) : [];
}

/** The approvals and answers its path waits on the reader for, each with its link, ahead of everything else. */
export function YourSteps({ steps }: { readonly steps: readonly { readonly html: string }[] }) {
  if (!steps.length) return null;
  return (
    <section className="ym aw-yours" aria-labelledby="aw-yours-h">
      <p className="ym-top" id="aw-yours-h">
        {steps.length === 1 ? 'Waits on you first' : `Waits on you first, ${steps.length} steps`}
      </p>
      <ul className="aw-steps">
        {steps.map((s) => (
          <li key={s.html} dangerouslySetInnerHTML={{ __html: s.html.charAt(0).toUpperCase() + s.html.slice(1) }} />
        ))}
      </ul>
    </section>
  );
}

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
