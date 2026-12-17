/**
 * The page of one tracked item (VAN-5017), as item-model.ts lays it out.
 * Its head names what it is part of, the parent first with its state and
 * what it waits on the reader to do, then its title. The move panel says
 * where it stands and whose move it is, in a sentence, with every move the
 * gate opens to the reader as a button and the track of its kind's states;
 * beside it, what the move needs from elsewhere: a parent whose move is
 * the reader's, and the open work it waits on. One layout for every kind:
 * all of it sits in a column (the head, what waits on the reader, its
 * start, its run, the moves, what the work is, Done when, parts, files,
 * and its activity, open) beside a rail of its facts, when it should be
 * done, and its links, from the top. A part that is ready has Start, the
 * same order its run sheet opens. Every button calls the same verbs the API and the agents
 * call; a peek of the Work tab draws the same view.
 */
import { ItemTitle } from './item-title.tsx';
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
import { KeyChip } from '../kit/marks.tsx';
import { RunSheet } from './item-run.tsx';
import { PinMenu } from '../widgets/pin.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { ActButton, LiveStrip, Runs, StartMenu, YourMove } from './item-runs.tsx';
import { Alignment, Body, Criteria, Failed, Frontier, Parts, Proposal, Question, Stale, Stamp, Standing, Steps, Waits } from './item-sections.tsx';
import { Files } from './item-files.tsx';
import { GoalSection } from './item-goal.tsx';
import { SnoozeMenu } from './snooze-menu.tsx';
import { Timeline } from './item-timeline.tsx';
import { ParentLine } from './item-lead.tsx';
import { OrderCase } from './order-case.tsx';
import { Rail } from './item-rail.tsx';
import { HeroHead } from './item-hero.tsx';
import { AtWork, atWork } from './item-at-work.tsx';
import { StartBox } from './item-start.tsx';
import type { RunSheet as Sheet } from '../../../hub/src/web/item-run.ts';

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

/** Hold it, watch it to hear about it without holding it, move it out of its track (drop it, park it), or, last, start it by hand. */
function MoreMenu({ m, aside, hand, press }: { readonly m: ItemModel; readonly aside: readonly MoveModel[]; readonly hand: readonly MoveModel[]; readonly press: (o: MoveModel) => void }) {
  const w = useWrite();
  const act = (path: 'hold' | 'release', body: unknown) => () => void w.run('POST', `${m.api}/${path}`, body);
  return (
    <details className="item-more ic-menu">
      <summary className="btn" aria-label="More acts">
        <Icon name="more" size={15} />
      </summary>
      <div className="menu" role="menu">
        {aside.map((o) => (
          <button key={o.to} role="menuitem" type="button" title={o.label} onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); press(o); }}>
            {o.button}
          </button>
        ))}
        {m.author ? (
          <button role="menuitem" type="button" onClick={act(m.held ? 'release' : 'hold', { person: 'me' })}>
            {m.held ? 'Stop working on it' : "I'm working on it"}
          </button>
        ) : null}
        <button role="menuitem" type="button" title={m.watching ? 'Stop hearing about it' : 'Get updates without working on it'} onClick={act(m.watching ? 'release' : 'hold', { watch: true })}>
          {m.watching ? 'Stop watching' : 'Watch'}
        </button>
        {hand.map((o) => (
          <button key={o.to} role="menuitem" type="button" title={`${o.label}: you take it and work it yourself`} onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); press(o); }}>
            {`${o.button} by hand`}
          </button>
        ))}
      </div>
      <WriteError text={w.error} />
    </details>
  );
}

/** The parent's ask, when its move is the reader's: what it waits on them to do, its question in its asker's words, and the way there. */
function ParentAsk({ up }: { readonly up: NonNullable<ItemModel['partOf']>['parent'] }) {
  return (
    <div className="ic-ask-up">
      <blockquote className="ic-q">{up.question ?? `${up.key}, ${up.title}`}</blockquote>
      <a className="btn primary" href={up.url}>
        {up.asks === 'answer its question' ? `Answer on ${up.key}` : `Open ${up.key}`}
        <Icon name="right" size={14} />
      </a>
    </div>
  );
}

/** The steps an order's items wait on the reader for: each one named, with the way to it, where they do it. */
function YourSteps({ rows }: { readonly rows: NonNullable<ItemModel['state']['steps']> }) {
  return (
    <>
      {rows.map((x, i) => (
        <div className="ic-ask-up" key={x.key}>
          <p className="ic-q">
            <a className="ic-says-up" href={x.url}>
              {x.key}
            </a>{' '}
            {x.title}
          </p>
          <a className={i === 0 ? 'btn primary' : 'btn'} href={x.url}>
            {`Open ${x.key}`}
            <Icon name="right" size={14} />
          </a>
        </div>
      ))}
    </>
  );
}

type PartRow = NonNullable<ItemModel['parts']>['rows'][number];

/** The reader's own open part of a parent that is not theirs to move: their move is there, and the way there. */
function MyPart({ x }: { readonly x: PartRow }) {
  const when = x.when ? `${x.when.replace(/^By /, 'due ')}` : '';
  return (
    <div className="ic-ask-up">
      <p className="ic-q">
        Your part{' '}
        <a className="ic-says-up" href={x.url}>
          {x.key}
        </a>{' '}
        {x.title}
        {x.setsDate ? ` sets the date${when ? `, ${when}` : ''}.` : when ? `, ${when}.` : '.'}
      </p>
      <a className="btn primary" href={x.url}>
        {`Open ${x.key}`}
        <Icon name="right" size={14} />
      </a>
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
  const [opened, setOpen] = useState<string | null>(null);
  const moves = m.state.moves;
  // While a question is open, the answer is the move (VAN-3147): no move on shows, only moves back or aside, and the card says whose turn it is.
  const asking = !!m.agents?.runs?.question;
  // A move an approval card offers is made on the card alone (VAN-0014 point 11).
  const carded = m.agents?.runs?.decides ?? [];
  const shown = (asking ? moves.filter((o) => o.way !== 'on') : moves).filter((o) => !carded.includes(o.to));
  // When its parent waits on the reader, that is the move: the parent's ask leads, and this item's own moves follow, quiet.
  const up = m.partOf?.parent.asks ? m.partOf.parent : undefined;
  // A step whose plan lacks what its approval needs leads with its Sprout button, not a move (VAN-5043).
  const leadSprout = !asking && !up && !!m.sprout?.lead;
  // An order its person moves sends them to the steps its items wait on: the move is there.
  const steps = !asking && !up ? m.state.steps : undefined;
  // A move that takes it by hand, where agents can work it, is the last choice, in the menu (VANW-2145).
  const hand = shown.filter((o) => o.byHand);
  const onCard = shown.filter((o) => !o.byHand);
  const first = asking || leadSprout || up || steps ? undefined : ((m.state.lead ? onCard.find((o) => o.to === m.state.lead) : undefined) ?? onCard.find((o) => o.way === 'on'));
  const note = moves.find((o) => o.to === opened);
  const press = (o: MoveModel): void => {
    if (o.note !== 'none') return setOpen(o.to);
    setOpen(null);
    void w.run('POST', `${m.api}/move`, { to: o.to });
  };
  // A parent whose move is someone else's may still hold the reader's own open part: the reader's move is there.
  const mine = !m.state.yours && !asking && !up && !steps ? m.parts?.rows.find((x) => x.cls !== 'done' && x.cls !== 'parked' && !!(x.holder ?? x.owner) && toWho((x.holder ?? x.owner)!) === m.me) : undefined;
  const yours = m.state.yours || asking || !!up || !!mine;
  // An item at rest (done or set aside) has no move to be anyone's; one still moving says plainly that the move is not the reader's.
  const whose = asking ? (m.agents?.runs?.question?.step ? 'Waits on you to do a step' : 'Waits on your answer') : mine ? 'Your move is on a part' : yours ? 'Your move' : m.cls === 'done' || m.cls === 'parked' ? 'Where it stands' : 'Not your move';
  // A move that is not the reader's offers no primary button (VANW-2145): its moves stay, quiet.
  const lead = whose === 'Not your move' ? undefined : first;
  const step = m.sprout ? <SproutStart about={{ item: m.key, step: true }} label={m.sprout.button} says={STEP_SAYS} lead={leadSprout && whose !== 'Not your move'} /> : null;
  // When the move is on another item, this item's own state and tools follow it on one line.
  const away = !!up || !!mine || !!steps;
  // Where it stands, in its look, heads the panel in place of the track; an item that ended keeps its moves back quiet.
  const hero = !away && !asking ? m.hero : undefined;
  const ended = hero?.look === 'certified' || hero?.look === 'unproven' || hero?.look === 'dropped';
  // With nothing to lead, the panel is one row: where it stands, and its quiet moves beside it.
  const quiet = !hero && !yours && !lead && !leadSprout;
  const tools = (
    <div className="ic-tools">
      {m.snooze && !m.snooze.until && !m.snooze.follows ? <SnoozeMenu item={m.key} choices={m.snooze.choices} /> : null}
      <PinMenu what={{ kind: 'item', ref: m.key }} />
      <MoreMenu m={m} aside={onCard.filter((o) => o.way === 'aside')} hand={hand} press={press} />
    </div>
  );
  return (
    <section className={`${quiet ? 'ic-move quiet' : away ? 'ic-move up' : 'ic-move'}${hero ? ` ih-${hero.look}` : ''}`} aria-label="Your move">
      <div className={yours ? 'ic-now yours' : 'ic-now'}>
        {hero ? <HeroHead h={hero} tools={tools} /> : null}
        {m.track && !hero ? <Track steps={m.track} /> : null}
        {hero ? null : (
        <>
        {/* Whose move it is; the card's own tools (put it off for later, and the rest) sit in its corner, or beside this item's line when the move is elsewhere. */}
        <div className="ic-top">
          <p className="ic-whose">{whose}</p>
          {away ? null : tools}
        </div>
        {mine ? null : (
        <p className="ic-says">
          {up ? (
            <>
              Its parent{' '}
              <a className="ic-says-up" href={up.url}>
                {up.key}
              </a>{' '}
              <b>{up.title.replace(/[.\s]+$/, '')}</b> waits on you to {up.asks}.
            </>
          ) : steps ? (
            `It waits on you for ${steps.length === 1 ? 'one step' : `${steps.length} steps`}. Each one says what to do.`
          ) : (
            m.state.says
          )}
        </p>
        )}
        </>
        )}
        {up ? <ParentAsk up={up} /> : null}
        {steps ? <YourSteps rows={steps} /> : null}
        {mine ? <MyPart x={mine} /> : null}
        {away ? (
          <div className="ic-also">
            <p>
              <b>This item.</b> {m.state.says}
            </p>
            {tools}
          </div>
        ) : m.state.ask && !asking && !carded.length ? (
          <p className="ic-ask">{m.state.ask}</p>
        ) : null}
        <div className="it-moves">
          {leadSprout ? step : null}
          {onCard.filter((o) => o.way !== 'aside').map((o) => (
            <button key={o.to} type="button" className={o === lead ? 'btn primary' : ended && o.way === 'back' ? 'btn ghost sm' : 'btn'} disabled={w.busy} aria-expanded={o.note === 'none' ? undefined : opened === o.to} title={o.label} onClick={() => press(o)}>
              {o.button}
            </button>
          ))}
          {m.sendBack && !carded.length ? (
            <button type="button" className="btn" disabled={w.busy} aria-expanded={opened === SEND_BACK} title={`Tell ${m.sendBack} what to change in the plan`} onClick={() => setOpen(opened === SEND_BACK ? null : SEND_BACK)}>
              Send back
            </button>
          ) : null}
          {leadSprout ? null : step}
          {m.stops && !atWork(m) ? (
            <ActButton url={`${m.api}/release`} body={{ person: m.stops }} label="Stop the agent" title="Stop the agent working on this">
              <Icon name="close" size={14} />
            </ActButton>
          ) : null}
          {m.blockers ? null : <StartMenu api={m.api} start={m.start} />}
          {m.chart ? (
            <ActButton url="/api/v1/items/batch" body={m.chart} label="Plan this" title="Hand it to your agents to chart: its destination, what it does not know yet, and what waits on what">
              <Icon name="layers" size={14} />
            </ActButton>
          ) : null}
          {m.stamp ? <Stamp k={m.key} s={m.stamp} /> : null}
        </div>
        {m.charting ? <p className="item-quiet">Handed to your agents to plan. The next agent that takes it charts it.</p> : null}
        {note ? <MoveNote key={note.to} api={m.api} o={note} close={() => setOpen(null)} /> : null}
        {opened === SEND_BACK && m.sendBack ? <SendBackForm api={m.api} writer={m.sendBack} close={() => setOpen(null)} /> : null}
        <WriteError text={w.error} />
      </div>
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
const heldBy = (m: ItemModel): string | null => (m.agents?.runs?.question ? (m.agents.runs.question.step ? 'It waits on you to do a step' : 'It waits on your answer') : m.waits ? 'It waits on other work' : null);

type Ask = NonNullable<Sheet['order']>;

/** Each part that is ready to start, and the order that starts it: the first from the whole initiative, each after it from the top. None once an order carries it. */
function partStarts(m: ItemModel): ReadonlyMap<string, Ask> | undefined {
  const r = m.run;
  if (!r || r.carried) return undefined;
  const first = r.next.find((p) => !p.live);
  return new Map(r.next.flatMap((p): [string, Ask][] => (p.live ? [] : p.start ? [[p.key, p.start]] : p === first && r.order ? [[p.key, r.order]] : [])));
}

/** The page of one item; a peek draws it too. */
export function ItemCase({ m }: { readonly m: ItemModel }) {
  // An order is not a work item: it has a page of its own (VAN-5049).
  if (m.orderPage) return <OrderCase m={m} p={m.orderPage} />;
  const runs = m.agents?.runs;
  const body = m.body ? <Body b={m.body} item={m.days.edit ? m.key : undefined} /> : null;
  // A parent with nothing written leads with its parts; the line that asks for words follows them.
  const bodyLast = !!m.parts && m.body?.kind !== 'insight' && !m.body?.prose;
  return (
    <div className="case item-case">
      <div className="ic-body">
        <div className="ic-work">
          <div className="ic-front">
            <ItemTitle
              m={m}
              {...(m.partOf ? { above: <ParentLine p={m.partOf} /> } : {})}
              sub={[
                <KeyChip key="k" k={m.key} {...(m.href ? { href: m.href } : {})} />,
                m.kind,
                m.flow ? (
                  <a key="f" className="ic-flow" href={m.flow.href}>
                    {m.flow.text}
                  </a>
                ) : null,
                m.plan ? (
                  <a key="p" href={m.plan}>
                    Open in plan
                  </a>
                ) : null,
                m.source ? (
                  <span key="s" className="ic-src">
                    <span className="src-mark" title={m.source.said} role="img" aria-label={m.source.said}>
                      <Icon name="jira" size={14} />
                    </span>
                    <a className="link" href={m.source.url}>
                      {m.source.ticket}
                    </a>
                  </span>
                ) : null,
              ]}
            />
            {/* What waits on the reader leads, above the moves: a run's question (VAN-3147), or a run that ended needing them. */}
            <YourMove item={m} />
            {/* Then whether it can start and what stops it, in order, with the start last (VAN-0024); then the run at work on it (VANW-2145). */}
            {m.blockers ? <StartBox s={m.blockers} run={m.run} api={m.api} {...(m.start ? { start: m.start } : {})} /> : null}
            <AtWork m={m} />
            {m.run ? <RunSheet r={m.run} /> : null}
            <Band m={m} />
          </div>
          {runs && !atWork(m) ? <LiveStrip floor={m.agents?.floor} live={runs.live} reader={m.reader} asking={!!runs.question} /> : null}
          {m.stale ? <Stale s={m.stale} /> : null}
          {m.failed ? <Failed f={m.failed} /> : null}
          {m.waits ? <Waits p={m.waits} /> : null}
          {m.standing ? <Standing s={m.standing} /> : null}
          {m.proposal ? <Proposal api={m.api} p={m.proposal} /> : null}
          {bodyLast ? null : body}
          {m.criteria ? <Criteria api={m.api} c={m.criteria} author={m.author} sealed={m.hero?.look === 'certified'} /> : null}
          {m.goal ? <GoalSection g={m.goal} /> : null}
          {m.parts ? <Parts k={m.key} p={m.parts} author={m.author} me={m.me} starts={partStarts(m)} /> : null}
          {bodyLast ? body : null}
          {m.steps ? <Steps s={m.steps} /> : null}
          {m.frontier ? <Frontier f={m.frontier} /> : null}
          {m.question ? <Question k={m.key} q={m.question} /> : null}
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
        </div>
        <Rail m={m} held={heldBy(m)} />
        {/* The agent's runs sit in the activity, newest heard first, never as a card of their own. */}
        <div className="ic-log">
          <Sec id="activity" title="Activity" n={m.timeline.total}>
            {runs ? <Runs p={runs} /> : null}
            <Timeline t={m.timeline} api={m.api} author={m.author} reach={m.noteReach} />
          </Sec>
        </div>
      </div>
    </div>
  );
}

export function ItemView({ view: v }: { readonly view: ViewOf<'item'> }) {
  return <ItemCase m={v.item} />;
}
