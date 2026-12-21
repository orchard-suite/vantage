/**
 * The page of one tracked item (VAN-5017), as item-model.ts lays it out.
 * Its head names what it is part of, the parent first with its state and
 * what it waits on the reader to do, then its title. The move panel says
 * where it stands and whose move it is, in a sentence, with every move the
 * gate opens to the reader as a button and the track of its kind's states;
 * beside it, what the move needs from elsewhere: a parent whose move is
 * the reader's, and the open work it waits on. One layout for every kind:
 * all of it sits in a column (the head, what waits on the reader, its
 * run, its one card, what the work is, Done when, parts, files,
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
import { whoName } from '../lib/people.ts';
import { RunSheet } from './item-run.tsx';
import { PinMenu } from '../widgets/pin.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';
import { ActButton, LiveStrip, Runs, StartMenu, YourMove } from './item-runs.tsx';
import { Alignment, Body, Criteria, Failed, Frontier, Parts, Question, Stale, Stamp, Standing, Steps, Waits } from './item-sections.tsx';
import { AcceptChanges, ProposalCards } from './item-proposal.tsx';
import { Files } from './item-files.tsx';
import { GoalSection } from './item-goal.tsx';
import { SnoozeMenu } from './snooze-menu.tsx';
import { Timeline } from './item-timeline.tsx';
import { ParentLine } from './item-lead.tsx';
import { OrderCase } from './order-case.tsx';
import { Rail } from './item-rail.tsx';
import { HeroHead } from './item-hero.tsx';
import { FindProof } from './item-proof.tsx';
import { AtWork, atWork } from './item-at-work.tsx';
import { Go, StartSteps, startTime } from './item-start.tsx';
import { dock, useDock } from '../frame/dock-store.ts';
import type { RunSheet as Sheet } from '../../../hub/src/web/item-run.ts';

/** What the Sprout button says it does once the reader has a conversation on the item (VAN-5085). */
const OPEN_SAYS = 'Opens your Sprout conversation on this item, where it stands now.';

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
function MoreMenu({ m, aside, hand, press, more }: { readonly m: ItemModel; readonly aside: readonly MoveModel[]; readonly hand: readonly MoveModel[]; readonly press: (o: MoveModel) => void; /** What the card offers beside its lead: each a label and its act. */ readonly more: readonly { readonly label: string; readonly title: string; readonly act: () => void }[] }) {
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
        {more.map((x) => (
          <button key={x.label} role="menuitem" type="button" title={x.title} onClick={(e) => { e.currentTarget.closest("details")?.removeAttribute("open"); x.act(); }}>
            {x.label}
          </button>
        ))}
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

type Gone = NonNullable<ItemModel['dropped']>;

/** Work the item waits on that was set aside: it cannot be built as written, and the line says what is left to do. */
function Dropped({ d, shaping, aside }: { readonly d: Gone; readonly shaping: boolean; readonly aside?: string | undefined }) {
  const was = (x: Gone[number]): string => `${/ed$/.test(x.state) ? `was ${x.state}` : `was set aside as ${x.state}`}${x.since ? (/^(today|yesterday)$/.test(x.since) ? ` ${x.since}` : ` on ${x.since}`) : ''}`;
  return (
    <p className="ic-stop">
      It waits on{' '}
      {d.map((x, i) => (
        <span key={x.key}>
          {i ? ' and ' : ''}
          {x.url ? (
            <a href={x.url} title={x.title}>
              {x.key}
            </a>
          ) : (
            x.key
          )}
          , which {was(x)}
        </span>
      ))}
      . It cannot be built as written{aside ? `: ${shaping ? 'shape it again' : 'change its design'}, or ${aside.toLowerCase()} it.` : '.'}
    </p>
  );
}

/**
 * The item's one card (VAN-5017, VAN-5084): whose move it is, with the track of its
 * kind's states and the card's tools on one line; then one sentence, what
 * it asks or whether it can start, and where it stands under it; then what
 * stops its start, in order (VAN-0024), and work it waits on that was set
 * aside; then, for a proposal, each change as a card; and the acts on one
 * bar at its foot, one of them the lead: the step's own button, the first
 * move on, or Start. What is beside the point of the step is in the menu.
 * A move back or aside is quiet. One that needs no note goes at once.
 */
function Band({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [opened, setOpen] = useState<string | null>(null);
  const [proving, setProving] = useState(false);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const moves = m.state.moves;
  // While a question is open, the answer is the move (VAN-3147): no move on shows, only moves back or aside, and the card says whose turn it is.
  const asking = !!m.agents?.runs?.question;
  // A move an approval card offers is made on the card alone (VAN-0014 point 11); an open proposal is accepted on its own cards.
  const proposal = m.proposal?.open ? m.proposal : undefined;
  const carded = m.agents?.runs?.decides ?? [];
  const shown = (asking || proposal ? moves.filter((o) => o.way !== 'on') : moves).filter((o) => !carded.includes(o.to));
  // When its parent waits on the reader, that is the move: the parent's ask leads, and this item's own moves follow, quiet.
  const up = m.partOf?.parent.asks ? m.partOf.parent : undefined;
  // A step whose plan lacks what its approval needs leads with its Sprout button, not a move (VAN-5043).
  const leadSprout = !asking && !up && !!m.sprout?.lead;
  // An order its person moves sends them to the steps its items wait on: the move is there.
  const steps = !asking && !up ? m.state.steps : undefined;
  // A move that takes it by hand, where agents can work it, is the last choice, in the menu (VANW-2145).
  const hand = shown.filter((o) => o.byHand);
  // Whether to take the work on has two answers, and so does work whose ground was set aside: the first move aside sits beside the lead.
  const drop = !proposal && (m.track?.[0]?.at === 'now' || !!m.dropped) ? shown.find((o) => !o.byHand && o.way === 'aside') : undefined;
  const onCard = shown.filter((o) => !o.byHand);
  const first = asking || leadSprout || up || steps || proposal ? undefined : ((m.state.lead ? onCard.find((o) => o.to === m.state.lead) : undefined) ?? onCard.find((o) => o.way === 'on'));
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
  // The one way to the reader's conversation on the item, whatever opened it: the step's button, Start, or a chat that claimed it (VAN-5085).
  // The conversation already open in the dock beside the page needs no button (VAN-5087) to reach it: one only shows when the dock is closed or shows another.
  const docked = useDock();
  const beside = !!m.sprout?.open && docked.open && docked.conversation === m.sprout.open.id;
  const step = m.sprout && !beside ? <SproutStart about={{ item: m.key, step: true }} label={m.sprout.open ? 'Continue in Sprout' : m.sprout.button} says={m.sprout.open ? OPEN_SAYS : STEP_SAYS} lead={leadSprout && whose !== 'Not your move'} opens={m.sprout.open?.id} /> : null;
  // When the move is on another item, this item's own state and tools follow it on one line.
  const away = !!up || !!mine || !!steps;
  // Where it stands, in its look, heads the panel in place of the track; an item that ended keeps its moves back quiet.
  const hero = !away && !asking ? m.hero : undefined;
  const ended = hero?.look === 'certified' || hero?.look === 'unproven' || hero?.look === 'word' || hero?.look === 'dropped';
  // The card's headline is what it asks, when it asks; where it stands follows it, or a proposal's reason does.
  const ask = !away && !asking && !carded.length ? m.state.ask : undefined;
  // What stops its start, and the start itself, once the step's own ask is behind it (VAN-0024).
  const sb = !asking && !up && !steps ? m.blockers : undefined;
  const order = sb?.go && m.run ? m.run : undefined;
  const starts = !!sb && !ask && !proposal && (sb.steps.length > 0 || !!order || !!sb.handout || !!m.start);
  const ready = starts && sb.ready;
  // With nothing to lead, the panel is one row: where it stands, and its quiet moves beside it.
  const quiet = !hero && !yours && !lead && !leadSprout && !proposal && !starts && !m.dropped;
  // Beside the point of the step, in the menu: what Sprout said before, charting it, and proof for work done elsewhere.
  const more = [
    ...(m.start?.runs ?? []).filter((r) => r.id !== m.sprout?.open?.id).map((r) => ({ label: `Open ${r.title || 'the Sprout conversation'}`, title: r.state === 'working' ? 'It works now: open it to talk to it as it does' : 'Read what Sprout said about it', act: () => dock.open(r.id) })),
    ...(m.chart ? [{ label: 'Shape this', title: 'Hand it to your agents to chart: its destination, what it does not know yet, and what waits on what', act: () => void w.run('POST', '/api/v1/items/batch', m.chart) }] : []),
    ...(m.findProof && !away && hero?.look !== 'word' ? [{ label: 'Find proof in mail and Teams', title: 'For work done outside the hub', act: () => setProving(true) }] : []),
  ];
  const tools = (
    <div className="ic-tools">
      {m.snooze && !m.snooze.until && !m.snooze.follows ? <SnoozeMenu item={m.key} choices={m.snooze.choices} /> : null}
      <PinMenu what={{ kind: 'item', ref: m.key }} />
      <MoreMenu m={m} aside={proposal ? [] : onCard.filter((o) => (o.way === 'aside' && o !== drop) || (starts && o.way === 'back'))} hand={hand} press={press} more={more} />
    </div>
  );
  const acts = [
    leadSprout ? step : null,
    proposal ? <AcceptChanges key="accept" api={m.api} p={proposal} off={off} /> : null,
    // A proposal's answers are all on its card: accept, and declining it beside.
    // A card about the start holds the start alone: a move back is in the menu, beside the moves aside.
    ...onCard.filter((o) => (o.way !== 'aside' || proposal || o === drop) && !(starts && o.way === 'back')).map((o) => (
      <button key={o.to} type="button" className={o === lead ? 'btn primary' : ended && o.way === 'back' ? 'btn ghost sm' : o.way === 'aside' ? 'btn ghost' : 'btn'} disabled={w.busy} aria-expanded={o.note === 'none' ? undefined : opened === o.to} title={o.label} onClick={() => press(o)}>
        {o.button}
      </button>
    )),
    m.sendBack && !carded.length ? (
      <button key="send" type="button" className="btn" disabled={w.busy} aria-expanded={opened === SEND_BACK} title={`Tell ${m.sendBack} what to change in the design`} onClick={() => setOpen(opened === SEND_BACK ? null : SEND_BACK)}>
        Send back
      </button>
    ) : null,
    leadSprout ? null : step,
    m.stops && !atWork(m) ? (
      <ActButton key="stop" url={`${m.api}/release`} body={{ person: m.stops }} label="Stop the agent" title="Stop the agent working on this">
        <Icon name="close" size={14} />
      </ActButton>
    ) : null,
    m.stamp ? <Stamp key="stamp" k={m.key} s={m.stamp} /> : null,
    // Done on a word leads with Find proof; an open item finds it from the menu.
    m.findProof && !away && (hero?.look === 'word' || proving) ? <FindProof key="proof" url={m.findProof} api={m.api} lead={hero?.look === 'word'} go={proving} /> : null,
  ].filter(Boolean);
  // Start shows once the step's own ask is behind it; it leads when nothing stops it, and waits when something does.
  const start = (starts || !m.blockers) && !order && !ask ? <StartMenu item={m.key} api={m.api} start={m.start} waits={starts && !ready} lead={ready && !lead} running={m.sprout?.open?.works === 'start'} /> : null;
  const hint = proposal && proposal.cards.length > 1 ? <span className="ic-hint">Untick a card to accept only some.</span> : null;
  return (
    <section className={`${quiet ? 'ic-move quiet' : away ? 'ic-move up' : 'ic-move'}${hero ? ` ih-${hero.look}` : ''}`} aria-label="Your move">
      <div className={yours ? 'ic-now yours' : 'ic-now'}>
        {hero ? <HeroHead h={hero} tools={tools} /> : (
          // Whose move it is, the road it is on, and the card's own tools, on one line; the tools sit beside this item's line when the move is elsewhere.
          <div className="ic-top">
            <p className="ic-whose">{whose}</p>
            {m.track ? <Track steps={m.track} /> : null}
            {away ? null : tools}
          </div>
        )}
        {hero || mine ? null : up ? (
          <p className="ic-says">
            Its parent{' '}
            <a className="ic-says-up" href={up.url}>
              {up.key}
            </a>{' '}
            <b>{up.title.replace(/[.\s]+$/, '')}</b> waits on you to {up.asks}.
          </p>
        ) : steps ? (
          <p className="ic-says">{`It waits on you for ${steps.length === 1 ? 'one step' : `${steps.length} steps`}. Each one says what to do.`}</p>
        ) : ask ? (
          <>
            <h2 className="ic-ask">{ask}</h2>
            {m.dropped ? <Dropped d={m.dropped} shaping={m.state.text === 'Shaping'} aside={drop?.button} /> : null}
            {proposal?.reason ? <p className="ic-said" dangerouslySetInnerHTML={{ __html: proposal.reason.html }} /> : <p className="ic-said">{m.state.says}</p>}
          </>
        ) : starts ? (
          <>
            <h2 className="ic-ask">{ready && (order || m.start) ? 'Ready to start. Nothing stops it.' : `${sb.head}.`}</h2>
            {m.dropped ? <Dropped d={m.dropped} shaping={false} aside={drop?.button} /> : null}
            <p className="ic-said">{`${sb.untouched ? 'No waiting decision touches it. ' : ''}${ready ? startTime(sb, !!(order?.order || m.start?.default)) : m.state.says}`}</p>
          </>
        ) : (
          <>
            <p className="ic-says">{m.state.says}</p>
            {m.dropped ? <Dropped d={m.dropped} shaping={false} aside={drop?.button} /> : null}
          </>
        )}
        {sb && (sb.steps.length || sb.handout) ? <StartSteps s={sb} /> : null}
        {order && starts ? (
          <div className="blk-go">
            <Go item={m.key} run={order} ready={sb.ready} left={sb.steps.length} />
          </div>
        ) : null}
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
        ) : null}
        {m.proposal ? <ProposalCards p={m.proposal} off={off} set={(id, on) => setOff((s) => { const n = new Set(s); if (on) n.delete(id); else n.add(id); return n; })} /> : null}
        {m.charting ? <p className="item-quiet">Handed to your agents to shape. The next agent that takes it charts it.</p> : null}
        {note ? <MoveNote key={note.to} api={m.api} o={note} close={() => setOpen(null)} /> : null}
        {opened === SEND_BACK && m.sendBack ? <SendBackForm api={m.api} writer={m.sendBack} close={() => setOpen(null)} /> : null}
        <WriteError text={w.error} />
      </div>
      {acts.length || start || hint ? (
        <div className="it-moves">
          {acts}
          {start}
          {hint ? <span className="ic-end">{hint}</span> : null}
        </div>
      ) : null}
      {m.dropped ? <p className="ic-time">No finish date while what it waits on is dropped.</p> : starts && !ready ? <p className="ic-time">{startTime(sb, !!(order?.order || m.start?.default))}</p> : null}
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
const heldBy = (m: ItemModel): string | null => (m.agents?.runs?.question ? (m.agents.runs.question.step ? 'It waits on you to do a step' : 'It waits on your answer') : m.dropped ? 'What it waits on was dropped' : m.waits ? 'It waits on other work' : null);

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
  const done = m.criteria ? <Criteria api={m.api} c={m.criteria} author={m.author} sealed={m.hero?.look === 'certified'} /> : null;
  // What the work is holds its Done when where the words put it; an item with no words draws the list on its own.
  const written = m.body?.kind === 'work' && !!(m.body.lead ?? m.body.before ?? m.body.after ?? m.body.agent);
  const body = m.body ? <Body b={m.body} item={m.days.edit ? m.key : undefined} done={done} proposal={!!m.proposal} /> : null;
  // A parent with nothing written leads with its parts; the line that asks for words follows them.
  const bodyLast = !!m.parts && m.body?.kind === 'work' && !written;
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
                <span key="by">{m.asker ? `Filed by ${m.me && toWho(m.asker) === m.me ? 'you' : whoName(toWho(m.asker))}, ${m.filed}` : `Filed ${m.filed}`}</span>,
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
            {/* Then the run at work on it (VANW-2145), and the one card: whose move, what stops its start, and the start (VAN-0024). */}
            <AtWork m={m} />
            {m.run ? <RunSheet r={m.run} /> : null}
            <Band m={m} />
          </div>
          {runs && !atWork(m) ? <LiveStrip floor={m.agents?.floor} live={runs.live} reader={m.reader} asking={!!runs.question} /> : null}
          {m.stale ? <Stale s={m.stale} /> : null}
          {m.failed ? <Failed f={m.failed} /> : null}
          {m.waits ? <Waits p={m.waits} /> : null}
          {m.standing ? <Standing s={m.standing} /> : null}
          {bodyLast ? null : body}
          {written ? null : done}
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
