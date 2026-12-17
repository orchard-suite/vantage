/**
 * An order's own page (VAN-5049), in place of a work item's: one sentence
 * on where it stands and whose move it is, the graph of when agents worked
 * it, three tiles on what it holds, its goals in the order they run with
 * who moves each, and the two ways to change course, each saying what it
 * does before it does it. What the hub did sits folded at the foot.
 */
import { useState, type FormEvent } from 'react';
import type { ItemModel, MoveModel } from '../../../hub/src/web/item-model.ts';
import type { GoalLane, OrderPage } from '../../../hub/src/web/order-page.ts';
import { ACT_WORDS, actKey, LANE_WORD } from '../../../hub/src/web/order-words.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { PinMenu } from '../widgets/pin.tsx';
import { ItemTitle } from './item-title.tsx';
import { YourMove } from './item-runs.tsx';
import { Timeline } from './item-timeline.tsx';
import { OrderGraph, spanText } from './order-graph.tsx';

const TONE_ICON = { done: 'check', ok: 'play', wait: 'clock', yours: 'user', warn: 'warn' } as const;
const asked = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

/** A bar split by counts, each part in its lane's color, with its legend. */
function Split({ parts }: { readonly parts: readonly { readonly lane: GoalLane | 'met' | 'left'; readonly n: number; readonly text: string }[] }) {
  const total = parts.reduce((t, x) => t + x.n, 0) || 1;
  return (
    <>
      <div className="oc-bar">
        {parts.map((x) => (x.n ? <i key={x.lane} data-lane={x.lane} style={{ width: `${(x.n / total) * 100}%` }} /> : null))}
      </div>
      <ul className="oc-legend">
        {parts.filter((x) => x.n || parts.length === 1).map((x) => (
          <li key={x.lane} data-lane={x.lane}>
            {x.text}
          </li>
        ))}
      </ul>
    </>
  );
}

function Tiles({ p }: { readonly p: OrderPage }) {
  const l = p.lanes;
  return (
    <div className="oc-tiles">
      <section className="oc-card oc-tile">
        <p className="oc-lab">Goals</p>
        <p className="oc-num">{p.goals.length}</p>
        <Split parts={(['done', 'yours', 'working', 'proof', 'others'] as const).map((lane) => ({ lane, n: l[lane], text: `${l[lane]} ${LANE_WORD[lane]}` })).filter((x) => x.n)} />
      </section>
      <section className="oc-card oc-tile">
        <p className="oc-lab">Promises met</p>
        <p className="oc-num">{p.lines.total ? `${p.lines.met} of ${p.lines.total}` : 'None written'}</p>
        <Split parts={[{ lane: 'met', n: p.lines.met, text: p.lines.met === p.lines.total && p.lines.total ? 'every "done when" has proof' : `${p.lines.met} with proof` }, { lane: 'left', n: p.lines.total - p.lines.met, text: `${p.lines.total - p.lines.met} still open` }]} />
      </section>
      <section className="oc-card oc-tile">
        <p className="oc-lab">Code shipped</p>
        <p className="oc-num">{p.commits.landed === 1 ? '1 change' : `${p.commits.landed} changes`}</p>
        <Split parts={[{ lane: 'met', n: p.commits.released, text: `${p.commits.released} in a release` }, { lane: 'proof', n: p.commits.landed - p.commits.released, text: `${p.commits.landed - p.commits.released} waiting on one` }]} />
      </section>
    </div>
  );
}

function Flow({ p }: { readonly p: OrderPage }) {
  return (
    <section className="oc-card oc-flow" aria-label="Its goals, in the order they run">
      <span className="oc-end">You asked</span>
      {p.goals.map((g) => (
        <a key={g.key} className="oc-goal" data-lane={g.lane} href={g.url}>
          <span className="oc-n">{p.together ? '' : g.n}</span>
          <span className="oc-gt">{g.title}</span>
          <span className="oc-gl">{g.line}</span>
          <span className="oc-gk">
            {g.key} · {g.state}
            {g.lines ? ` · ${g.met} of ${g.lines} promises met` : ''}
          </span>
        </a>
      ))}
      <span className="oc-end">Done</span>
    </section>
  );
}

/** One way to change course, opened to say what it does and ask why before it does it. */
function Steer({ m, p }: { readonly m: ItemModel; readonly p: OrderPage }) {
  const w = useWrite();
  const [open, setOpen] = useState<MoveModel | null>(null);
  // The calm way first: a pause before a stop.
  const acts = m.state.moves.flatMap((o) => {
    const words = ACT_WORDS[actKey(p.at, o.to)];
    return words ? [{ o, words }] : [];
  }).sort((a, b) => Number(b.words.calm) - Number(a.words.calm));
  if (!acts.length) return null;
  const chosen = open ? ACT_WORDS[actKey(p.at, open.to)] : undefined;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (!open) return;
    const note = String(new FormData(e.currentTarget).get('note') ?? '');
    void w.run('POST', `${m.api}/move`, { to: open.to, ...(note ? { note } : {}) }).then((ok) => ok && setOpen(null));
  };
  return (
    <section className="oc-card oc-steer">
      {open && chosen ? (
        <form className="oc-ask" onSubmit={submit}>
          <p className="oc-ask-h">{chosen.ask}</p>
          <p className="oc-ask-l">{chosen.does}</p>
          <label className="sr-only" htmlFor="oc-why">
            Why
          </label>
          <input className="field" id="oc-why" name="note" maxLength={4000} placeholder="Why? Your agents and the people on it read this." required={open.note === 'required'} autoFocus />
          <div className="oc-ask-acts">
            <button className={chosen.calm ? 'btn primary' : 'btn danger'} disabled={w.busy}>
              {chosen.confirm}
            </button>
            <button type="button" className="btn ghost" onClick={() => setOpen(null)}>
              Never mind
            </button>
          </div>
          <WriteError text={w.error} />
        </form>
      ) : (
        <>
          <p className="oc-steer-q">{p.at === 'open' ? 'Need to change course?' : 'Ready to go on?'}</p>
          <div className="oc-steer-acts">
            {acts.map(({ o, words }) => (
              <button key={o.to} type="button" className="oc-act" disabled={w.busy} onClick={() => setOpen(o)}>
                <b>{words.button}</b>
                <small>{words.short}</small>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function OrderCase({ m, p }: { readonly m: ItemModel; readonly p: OrderPage }) {
  const quietWords = p.goals.length && p.goals.every((g) => g.lane === 'proof' || g.lane === 'done') ? 'Built, waiting on releases' : 'Quiet';
  const left = p.goals.filter((g) => g.lane !== 'done').length;
  return (
    <div className="case order-case">
      <header className="oc-head">
        <p className="oc-who">
          <span>{p.owner?.you ? 'Your order' : p.owner ? `${p.owner.name}'s order` : 'An order'}</span>
          <span>asked {asked.format(Date.parse(p.asked))}</span>
          <KeyChip k={m.key} {...(m.href ? { href: m.href } : {})} />
          <span className="oc-pin">
            <PinMenu what={{ kind: 'item', ref: m.key }} />
          </span>
        </p>
        <ItemTitle m={m} />
      </header>
      <YourMove item={m} />
      <div className="oc-say" data-tone={p.headline.tone}>
        <span className="oc-say-i" aria-hidden="true">
          <Icon name={TONE_ICON[p.headline.tone]} size={22} />
        </span>
        <div>
          <h2>{p.headline.head}</h2>
          <p>{p.headline.line}</p>
        </div>
      </div>
      <section className="oc-card oc-chart">
        <dl className="oc-meta">
          <div>
            <dt>Agents worked</dt>
            <dd>{p.worked ? spanText(p.worked) : 'Not yet'}</dd>
          </div>
          {p.quiet !== undefined ? (
            <div>
              <dt>Quiet for</dt>
              <dd>{spanText(p.quiet)}</dd>
            </div>
          ) : null}
          <div>
            <dt>Goals</dt>
            <dd>{left ? `${p.goals.length - left} of ${p.goals.length} done` : `All ${p.goals.length} done`}</dd>
          </div>
        </dl>
        {p.spans.length ? <OrderGraph p={p} waiting={p.at === 'open' ? quietWords : undefined} /> : <p className="oc-none">No agent has worked on it yet. The graph fills in as they do.</p>}
      </section>
      <Tiles p={p} />
      <h3 className="oc-h">{p.together ? 'Its goals, all at once' : 'How it runs, one goal at a time'}</h3>
      <Flow p={p} />
      <Steer m={m} p={p} />
      <details className="oc-log">
        <summary>Everything that happened ({m.timeline.total})</summary>
        <Timeline t={m.timeline} api={m.api} author={m.author} reach={m.noteReach} />
      </details>
    </div>
  );
}
