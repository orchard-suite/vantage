/**
 * The page of one tracked item (VAN-5017), as item-model.ts lays it out.
 * Its head names what it is part of, the parent first with its state and
 * what it waits on the reader to do, then its title. The move panel says
 * where it stands and whose move it is, in a sentence, with every move the
 * gate opens to the reader as a button and the track of its kind's states;
 * beside it, what the move needs from elsewhere: a parent whose move is
 * the reader's, and the open work it waits on. Under them the work sits in
 * a column (its live run, what the work is, Done when, parts, files, and
 * its activity, open) beside a rail of its facts, when it should be done,
 * and its links. Every button calls the same verbs the API and the agents
 * call; a peek of the Work tab draws the same view.
 */
import { useState, type FormEvent, type ReactNode } from 'react';
import { FeedbackOpener } from './feedback-form.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ItemModel, MoveModel, TrackStep } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { SproutStart } from '../frame/sprout-start.tsx';
import { STEP_SAYS } from './desk-stage-ends.tsx';
import { SEND_BACK, SendBackForm } from './item-send-back.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, MarkTile, Ring } from '../kit/marks.tsx';
import { ActButton, HandMenu, LiveStrip, Runs, StartMenu, YourMove } from './item-runs.tsx';
import { Alignment, Body, Criteria, Files, Frontier, Parts, Proposal, Stale, Stamp, Standing, Steps, Unknown, Waits } from './item-sections.tsx';
import { GoalSection } from './item-goal.tsx';
import { SnoozeMenu } from './snooze-menu.tsx';
import { Timeline } from './item-timeline.tsx';
import { ParentLine } from './item-lead.tsx';
import { Rail } from './item-rail.tsx';

/** A move that asks for a note opens its form under the moves; Cancel folds it away. */
function MoveNote({ api, o, close }: { readonly api: string; readonly o: MoveModel; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '');
    void w.run('POST', `${api}/move`, { to: o.to, ...(note ? { note } : {}) }).then((ok) => ok && close());
  };
  return (
    <form className="work-move it-note" onSubmit={submit}>
      <label className="sr-only" htmlFor={`mv-${o.to}`}>
        Why: {o.button.toLowerCase()}
      </label>
      <input className="field" id={`mv-${o.to}`} name="note" maxLength={4000} placeholder={`Why: ${o.button.toLowerCase()}`} required={o.note === 'required'} autoFocus />
      <button className={o.way === 'on' ? 'btn sm primary' : 'btn sm'} disabled={w.busy}>
        {o.button}, with this note
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** The kind's road to done: what it passed, where it stands, what is ahead, each step named under its mark. */
function Track({ steps }: { readonly steps: readonly TrackStep[] }) {
  return (
    <ol className="ic-track" aria-label="Where it stands">
      {steps.map((s) => (
        <li key={s.text} className={s.at} {...(s.at === 'now' ? { 'aria-current': 'step' as const } : {})}>
          <i aria-hidden="true" />
          <span>{s.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** Hold it, or watch it to hear about it without holding it. */
function MoreMenu({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const act = (path: 'hold' | 'release', body: unknown) => () => void w.run('POST', `${m.api}/${path}`, body);
  return (
    <details className="item-more">
      <summary className="btn" aria-label="More acts">
        <Icon name="more" size={15} />
      </summary>
      <div className="menu" role="menu">
        {m.author ? (
          <button role="menuitem" type="button" onClick={act(m.held ? 'release' : 'hold', { person: 'me' })}>
            {m.held ? 'Stop working on it' : "I'm working on it"}
          </button>
        ) : null}
        <button role="menuitem" type="button" title={m.watching ? 'Stop hearing about it' : 'Get updates without working on it'} onClick={act(m.watching ? 'release' : 'hold', { watch: true })}>
          {m.watching ? 'Stop watching' : 'Watch'}
        </button>
      </div>
      <WriteError text={w.error} />
    </details>
  );
}

/** One thing elsewhere that the move needs: the item, what it waits on, and the way there. */
interface Need {
  readonly key: string;
  readonly url?: string | undefined;
  readonly title?: string | undefined;
  readonly cls?: ItemModel['cls'] | undefined;
  readonly says: string;
  /** The reader's own move on it: the way there is the panel's lead. */
  readonly yours: boolean;
}

/** What the move needs from elsewhere: a parent whose move is the reader's, then each open item it waits on. */
function needsOf(m: ItemModel): Need[] {
  const up = m.partOf?.parent;
  const parent: Need[] = up?.asks ? [{ key: up.key, url: up.url, title: up.title, cls: up.state.cls, says: `Its parent waits on you to ${up.asks}.`, yours: true }] : [];
  const waits = (m.links?.groups.find((g) => g.label === 'Waits on')?.targets ?? []).filter((t) => t.state && t.state.cls !== 'done');
  return [...parent, ...waits.map((t) => ({ key: t.text, url: t.url, title: t.title, cls: t.state?.cls, says: `It waits on this, ${t.state!.text.toLowerCase()} now.`, yours: false }))];
}

/** The pane beside the moves: each thing elsewhere the move needs, with the way there. */
function Needs({ needs }: { readonly needs: readonly Need[] }) {
  return (
    <div className="ic-needs" aria-labelledby="ic-needs-h">
      <h2 className="ic-label" id="ic-needs-h">
        Needs from elsewhere
      </h2>
      <ul>
        {needs.map((n) => (
          <li key={n.key} className={n.yours ? 'yours' : undefined}>
            {n.cls ? <Ring cls={n.cls} /> : <i className="ic-dot" aria-hidden="true" />}
            <div>
              <p className="ic-need-t">
                <span className="key">{n.key}</span> {n.title}
              </p>
              <p className="ic-need-s">{n.says}</p>
            </div>
            {n.url ? (
              <a className={n.yours ? 'btn primary' : 'btn'} href={n.url}>
                {`Open ${n.key}`}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The move panel: where it stands and whose move it is, in a sentence,
 * every move open to the reader as a button, and the track. The first move
 * on is the primary one, unless the move needs the reader elsewhere first;
 * a move back or aside is quiet. One that needs no note goes at once.
 */
function Band({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState<string | null>(null);
  const moves = m.state.moves;
  // While a question is open, the answer is the move (VAN-3147): no move on shows, only moves back or aside, and the card says whose turn it is.
  const asking = !!m.agents?.runs?.question;
  const shown = asking ? moves.filter((o) => o.way !== 'on') : moves;
  const needs = needsOf(m);
  const first = needs.some((n) => n.yours);
  // A step whose plan lacks what its approval needs leads with its Sprout button, not a move (VAN-5043).
  const leadSprout = !asking && !first && !!m.sprout?.lead;
  const lead = asking || leadSprout || first ? undefined : moves.find((o) => o.way === 'on');
  const step = m.sprout ? <SproutStart about={{ item: m.key, step: true }} label={m.sprout.button} says={STEP_SAYS} lead={leadSprout} /> : null;
  const note = moves.find((o) => o.to === open);
  const press = (o: MoveModel): void => {
    if (o.note !== 'none') return setOpen(o.to);
    setOpen(null);
    void w.run('POST', `${m.api}/move`, { to: o.to });
  };
  const whose = asking ? 'Waits on your answer' : m.state.yours ? 'Your move' : 'Where it stands';
  return (
    <section className={needs.length ? 'ic-move split' : 'ic-move'} aria-label="Your move">
      <div className={m.state.yours || asking ? 'ic-now yours' : 'ic-now'}>
        <p className="ic-whose">{whose}</p>
        <p className="ic-says">{m.state.says}</p>
        {m.state.ask && !asking ? <p className="ic-ask">{m.state.ask}</p> : null}
        <div className="it-moves">
          {leadSprout ? step : null}
          {shown.map((o) => (
            <button key={o.to} type="button" className={o === lead ? 'btn primary' : o.way === 'on' ? 'btn' : 'btn ghost'} disabled={w.busy} aria-expanded={o.note === 'none' ? undefined : open === o.to} title={o.label} onClick={() => press(o)}>
              {o.button}
            </button>
          ))}
          {m.sendBack ? (
            <button type="button" className="btn" disabled={w.busy} aria-expanded={open === SEND_BACK} title={`Tell ${m.sendBack} what to change in the plan`} onClick={() => setOpen(open === SEND_BACK ? null : SEND_BACK)}>
              Send back
            </button>
          ) : null}
          {leadSprout ? null : step}
          {m.stops ? (
            <ActButton url={`${m.api}/release`} body={{ person: m.stops }} label="Stop the agent" title="Stop the agent working on this">
              <Icon name="close" size={14} />
            </ActButton>
          ) : null}
          <StartMenu api={m.api} start={m.start} />
          <HandMenu api={m.api} hand={m.hand} />
          {m.snooze && !m.snooze.until ? <SnoozeMenu item={m.key} choices={m.snooze.choices} /> : null}
          <MoreMenu m={m} />
        </div>
        {note ? <MoveNote key={note.to} api={m.api} o={note} close={() => setOpen(null)} /> : null}
        {open === SEND_BACK && m.sendBack ? <SendBackForm api={m.api} writer={m.sendBack} close={() => setOpen(null)} /> : null}
        <WriteError text={w.error} />
        {m.track ? <Track steps={m.track} /> : null}
      </div>
      {needs.length ? <Needs needs={needs} /> : null}
    </section>
  );
}

/** A section of the work column, with its heading and count. */
function Sec({ id, title, n, children }: { readonly id: string; readonly title: string; readonly n?: number; readonly children: ReactNode }) {
  return (
    <section className="ic-sec" id={id} data-sprout-panel={title} aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>
        {title}
        {n ? <span>{n}</span> : null}
      </h2>
      {children}
    </section>
  );
}

/** A forecast cannot hold while the item waits on an answer or on work not started (VAN-3147). */
const heldBy = (m: ItemModel): string | null => (m.agents?.runs?.question ? 'It waits on your answer' : m.waits ? 'It waits on other work' : null);

/** The page of one item; a peek draws it too. */
export function ItemCase({ m }: { readonly m: ItemModel }) {
  const runs = m.agents?.runs;
  return (
    <div className="case item-case">
      <header className="ic-head">
        {m.partOf ? <ParentLine p={m.partOf} /> : null}
        <div className="ic-title">
          <MarkTile tile={{ form: 'item', ring: m.cls }} />
          <h1>{m.title}</h1>
        </div>
        <p className="ic-meta">
          <KeyChip k={m.key} {...(m.href ? { href: m.href } : {})} />
          <span>{m.kind}</span>
          {m.flow ? <a href={m.flow.href}>{m.flow.text}</a> : null}
          {m.plan ? <a href={m.plan}>Open in plan</a> : null}
          {m.source ? (
            <span className="ic-src">
              <span className="src-mark" title={m.source.said} role="img" aria-label={m.source.said}>
                <Icon name="jira" size={14} />
              </span>
              <a className="link" href={m.source.url}>
                {m.source.ticket}
              </a>
            </span>
          ) : null}
        </p>
      </header>
      {/* What waits on the reader leads, above the moves: a run's question (VAN-3147), or a run that ended needing them. */}
      <YourMove item={m} />
      <Band m={m} />
      <div className="ic-body">
        <div className="ic-work">
          {runs ? <LiveStrip floor={m.agents?.floor} live={runs.live} reader={m.reader} asking={!!runs.question} /> : null}
          {m.stale ? <Stale s={m.stale} /> : null}
          {m.waits ? <Waits p={m.waits} /> : null}
          {m.standing ? <Standing s={m.standing} /> : null}
          {m.proposal ? <Proposal api={m.api} p={m.proposal} /> : null}
          {m.body ? <Body b={m.body} /> : null}
          {m.criteria ? <Criteria api={m.api} c={m.criteria} author={m.author} /> : null}
          {m.goal ? <GoalSection g={m.goal} /> : null}
          {m.parts ? <Parts k={m.key} p={m.parts} author={m.author} /> : null}
          {m.chart ? (
            <p className="item-quiet">
              <ActButton url="/api/v1/items/batch" body={m.chart} label="Plan this" title="Hand it to your agents to chart: its destination, its unknowns, and what waits on what">
                <Icon name="layers" size={14} />
              </ActButton>
            </p>
          ) : m.charting ? (
            <p className="item-quiet">Handed to your agents to plan. The next agent that takes it charts it.</p>
          ) : null}
          {m.stamp ? <Stamp k={m.key} s={m.stamp} /> : null}
          {m.steps ? <Steps s={m.steps} /> : null}
          {m.frontier ? <Frontier f={m.frontier} /> : null}
          {m.unknown ? <Unknown k={m.key} u={m.unknown} /> : null}
          <Files files={m.files} />
          {m.feedback ? (
            <div className="item-quiet">
              <FeedbackOpener itemKey={m.key} />
            </div>
          ) : null}
          {m.alignment ? (
            <Sec id="alignment" title={m.alignment.stands ? 'Alignment' : 'Alignment, out of date'}>
              <Alignment a={m.alignment} />
            </Sec>
          ) : null}
          {/* The agent's runs sit in the activity, newest heard first, never as a card of their own. */}
          <Sec id="activity" title="Activity" n={m.timeline.total}>
            {runs ? <Runs p={runs} /> : null}
            <Timeline t={m.timeline} api={m.api} author={m.author} reach={m.noteReach} />
          </Sec>
        </div>
        <Rail m={m} held={heldBy(m)} />
      </div>
    </div>
  );
}

export function ItemView({ view: v }: { readonly view: ViewOf<'item'> }) {
  return <ItemCase m={v.item} />;
}
