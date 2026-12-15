/**
 * The page of one tracked item (VAN-5017), as item-model.ts lays it out,
 * in one column: what it is part of, its title, the track of its kind's
 * states with the one it stands in, a band with the reader's moves as
 * buttons, its facts on one line, then when it should be done, what it
 * waits on and frees, its Done when, and what the work is. Its activity,
 * with the agent's runs, its other links, and the rest of its record sit
 * in folds at the foot. The page offers only the moves the gate opens to the reader,
 * and every button calls the same verbs the API and the agents call; a
 * peek of the Work tab draws the same view.
 */
import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { FeedbackOpener } from './feedback-form.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ItemModel, MoveModel, Prop, TrackStep } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { SproutStart } from '../frame/sprout-start.tsx';
import { STEP_SAYS } from './desk-stage-ends.tsx';
import { SEND_BACK, SendBackForm } from './item-send-back.tsx';
import { Icon } from '../kit/icon.tsx';
import { AgentFace, KeyChip, Nobody, PageHeader, PersonFace, PersonLine, Ring } from '../kit/marks.tsx';
import { ActButton, Delegation, HandMenu, LiveStrip, Runs, StartMenu, YourMove } from './item-runs.tsx';
import { RunSheet } from './item-run.tsx';
import { Alignment, Body, Criteria, Files, Frontier, Links, Parts, Proposal, Stale, Stamp, Standing, Steps, Unknown, Waits } from './item-sections.tsx';
import { GoalSection } from './item-goal.tsx';
import { HoldersFact, OwnerFact } from './item-assign.tsx';
import { SnoozeMenu, UnsnoozeButton } from './snooze-menu.tsx';
import { PinMenu } from '../widgets/pin.tsx';
import { Timeline } from './item-timeline.tsx';
import { CHAIN, Chain, Forecast, PartOf, Path } from './item-lead.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

/** A move that asks for a note opens its form under the band; Cancel folds it away. */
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

/** The kind's road to done across the head: what it passed, where it stands, what is ahead. */
function Track({ steps }: { readonly steps: readonly TrackStep[] }) {
  const now = steps.findIndex((s) => s.at === 'now');
  return (
    <div className="it-trackbox">
      <ol className="it-track" aria-label="Where it stands">
        {steps.map((s) => (
          <li key={s.text} className={s.at} {...(s.at === 'now' ? { 'aria-current': 'step' as const } : {})}>
            <i aria-hidden="true" />
            <span>{s.text}</span>
          </li>
        ))}
      </ol>
      {/* A narrow screen has no room for every name: it names the one it stands in, under the dots. */}
      <p className="it-track-now" aria-hidden="true">
        <b>{steps[now]?.text}</b> {`${now + 1} of ${steps.length}`}
      </p>
    </div>
  );
}

/** Who is on it, in one short line; nothing when nobody is, since the buttons say what is left. */
/** Hold it, or watch it to hear about it without holding it. */
function MoreMenu({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const act = (path: 'hold' | 'release', body: unknown) => () => void w.run('POST', `${m.api}/${path}`, body);
  return (
    <details className="item-more">
      <summary className="btn sm" aria-label="More acts">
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

/**
 * The band under the track: whose move it is, and every move open to the
 * reader as a button. The first move on along the track is the primary one;
 * a move back or aside is quiet. One that needs no note goes at once.
 */
function Band({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState<string | null>(null);
  const moves = m.state.moves;
  // While a question is open, the answer is the move (VAN-3147): no move on shows, only moves back or aside, and the card says whose turn it is.
  const asking = !!m.agents?.runs?.question;
  // A move an approval card offers is made on the card alone (VAN-0014 point 11).
  const carded = m.agents?.runs?.decides ?? [];
  const shown = (asking ? moves.filter((o) => o.way !== 'on') : moves).filter((o) => !carded.includes(o.to));
  // A step whose plan lacks what its approval needs leads with its Sprout button, not a move (VAN-5043).
  const leadSprout = !asking && !!m.sprout?.lead;
  const lead = asking || leadSprout ? undefined : shown.find((o) => o.way === 'on');
  const step = m.sprout ? <SproutStart about={{ item: m.key, step: true }} label={m.sprout.button} says={STEP_SAYS} lead={leadSprout} /> : null;
  const note = moves.find((o) => o.to === open);
  const press = (o: MoveModel): void => {
    if (o.note !== 'none') return setOpen(o.to);
    setOpen(null);
    void w.run('POST', `${m.api}/move`, { to: o.to });
  };
  return (
    <section className={m.state.yours ? 'it-band yours' : 'it-band'} aria-label="Your move">
      <p className="it-who">
        <span className="it-state">
          {m.track ? null : <Ring cls={m.cls} />}
          {m.state.says}
        </span>
        {m.state.yours && !asking ? <b>Your move.</b> : null}
        {m.state.ask && !asking && !carded.length ? <span>{m.state.ask}</span> : null}
      </p>
      <div className="it-moves">
        {leadSprout ? step : null}
        {shown.map((o) => (
          <button key={o.to} type="button" className={o === lead ? 'btn primary' : o.way === 'on' ? 'btn' : 'btn ghost'} disabled={w.busy} aria-expanded={o.note === 'none' ? undefined : open === o.to} title={o.label} onClick={() => press(o)}>
            {o.button}
          </button>
        ))}
        {m.sendBack && !carded.length ? (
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
        <PinMenu what={{ kind: 'item', ref: m.key }} />
        <MoreMenu m={m} />
      </div>
      {note ? <MoveNote key={note.to} api={m.api} o={note} close={() => setOpen(null)} /> : null}
      {open === SEND_BACK && m.sendBack ? <SendBackForm api={m.api} writer={m.sendBack} close={() => setOpen(null)} /> : null}
      <WriteError text={w.error} />
    </section>
  );
}

/** The day it starts and the day it is due (VAN-3140): one fact, and for a reader who may set them, one form that sends both. */
function Days({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const d = m.days;
  const words = [d.start ? `Starts ${d.start}` : '', d.due ? `Due ${d.due}` : ''].filter(Boolean).join(', ');
  if (!d.edit) return words ? <span>{words}</span> : null;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const day = (name: string): string | null => String(f.get(name) ?? '') || null;
    void w.run('PUT', '/api/v1/items', { item: m.key, labels: { start: day('start'), due: day('due') } }).then((ok) => ok && setOpen(false));
  };
  return (
    <>
      <button type="button" className="it-fact-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="clock" size={13} />
        {words || 'Set dates'}
      </button>
      {open ? (
        <form className="work-move it-note it-days" onSubmit={submit}>
          <label>
            Starts <input className="field" type="date" name="start" defaultValue={d.start ?? ''} />
          </label>
          <label>
            Due <input className="field" type="date" name="due" defaultValue={d.due ?? ''} />
          </label>
          <button className="btn sm primary" disabled={w.busy}>
            Save dates
          </button>
          <button type="button" className="btn sm ghost" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <WriteError text={w.error} />
        </form>
      ) : null}
    </>
  );
}

/** Its facts on one quiet line: who owns it, how big, when, and when it is likely done. */
function Facts({ m }: { readonly m: ItemModel }) {
  // A forecast is a guess that cannot hold while the item waits on an answer or on work not started (VAN-3147).
  const held = m.agents?.runs?.question ? 'Waits on your answer' : m.waits ? 'Waits on other work' : null;
  return (
    <div className="it-facts" aria-label="Its facts">
      <OwnerFact m={m} />
      <HoldersFact m={m} />
      {m.size ? (
        <span>
          Size <b>{m.size}</b>
        </span>
      ) : null}
      {m.horizon ? (
        <span>
          When <b>{m.horizon}</b>
        </span>
      ) : null}
      {held ? <span className="it-held">{held}</span> : null}
      {m.snooze?.until ? (
        <span>
          {m.snooze.auto ? `Snoozed until ${m.snooze.until}, the day its first part starts` : `Snoozed until ${m.snooze.until}`} <UnsnoozeButton item={m.key} />
        </span>
      ) : null}
      <Days m={m} />
    </div>
  );
}

function PropValue({ p }: { readonly p: Prop }) {
  const v = p.value;
  switch (v.kind) {
    case 'people':
      return (
        <>
          {v.who.map((w) => (
            <PersonLine key={w} who={toWho(w)} />
          ))}
          {v.also?.map((a) => (
            <span key={a} className="role">
              {a}
            </span>
          ))}
        </>
      );
    case 'nobody':
      return <Nobody />;
    case 'agent':
      return (
        <span className="who-line">
          <AgentFace label={v.who} size="sm" />
          <span>{v.words}</span>
        </span>
      );
    case 'faces':
      return (
        <span className="cs-faces">
          {v.who.map((w) => (
            <PersonFace key={w} who={toWho(w)} size="sm" />
          ))}
        </span>
      );
    case 'state':
      return (
        <>
          <Ring cls={v.cls} />
          <b>{v.text}</b>
          <span className="since">since {v.since}</span>
        </>
      );
    case 'parent':
      return (
        <>
          <KeyChip k={v.ref.key} href={v.ref.url} />
          <a href={v.ref.url}>{v.ref.title}</a>
        </>
      );
    case 'text':
      return (
        <>
          {v.text}
          {v.bad ? (
            <>
              {' '}
              <span className="pill bad">{v.bad}</span>
            </>
          ) : null}
        </>
      );
    case 'keyed':
      return <span dangerouslySetInnerHTML={{ __html: v.html }} />;
    case 'code':
      return (
        <>
          {v.before ? `${v.before} ` : ''}
          <code>{v.text}</code>
        </>
      );
    case 'link':
      return (
        <a className="link" href={v.href}>
          {v.text}
        </a>
      );
  }
}

function Group({ id, title, rows, open }: { readonly id: string; readonly title: string; readonly rows: readonly Prop[]; readonly open: boolean }) {
  if (!rows.length) return null;
  return (
    <details className="cs-group" open={open}>
      <summary>
        <Icon name="chevron" size={12} />
        <b id={id}>{title}</b>
        <span>{rows.length}</span>
      </summary>
      <dl className="rec-props">
        {rows.map((r, i) => (
          <Fragment key={i}>
            <dt>{r.label}</dt>
            <dd>
              <PropValue p={r} />
            </dd>
          </Fragment>
        ))}
      </dl>
    </details>
  );
}

/** A fold at the foot: its title and count, opened to read. */
function Fold({ id, title, n, open, children }: { readonly id: string; readonly title: string; readonly n?: number; readonly open?: boolean; readonly children: ReactNode }) {
  return (
    <details className="it-fold" id={id} data-sprout-panel={title} open={open}>
      <summary>
        <Icon name="chevron" size={12} />
        <b>{title}</b>
        {n ? <span>{n}</span> : null}
      </summary>
      <div className="it-fold-body">{children}</div>
    </details>
  );
}

/** Everything else it has on record, folded: its people, its plan, where it comes from, and who it is delegated to. */
function Details({ m }: { readonly m: ItemModel }) {
  const s = m.side;
  return (
    <div className="cs-props">
      <Group id="g-who" title="People" rows={s.who} open />
      <Group id="g-plan" title="Plan" rows={s.plan} open />
      <Group id="g-src" title="Where it comes from" rows={s.whence} open />
      {s.delegation ? <Delegation d={s.delegation} me={m.me} /> : null}
    </div>
  );
}

/** A forecast cannot hold while the item waits on an answer or on work not started (VAN-3147). */
const held = (m: ItemModel): boolean => !!m.agents?.runs?.question || !!m.waits;

/** The page of one item; a peek draws it too. */
export function ItemCase({ m }: { readonly m: ItemModel }) {
  const runs = m.agents?.runs;
  // What waits on the reader leads the page, above the item: a run's question (VAN-3147), or a run that ended needing them.
  // What it waits on and frees lead the page; the fold keeps the rest of its links.
  const rest = m.links ? m.links.groups.filter((g) => !CHAIN.has(g.label)) : [];
  const links = rest.reduce((n, g) => n + g.targets.length, 0);
  return (
    <div className="case item-case">
      {m.partOf ? <PartOf p={m.partOf} /> : null}
      <YourMove item={m} />
      <PageHeader
        tile={{ form: 'item', ring: m.cls }}
        title={m.title}
        large
        sub={[
          <KeyChip key="k" k={m.key} {...(m.href ? { href: m.href } : {})} />,
          m.kind,
          m.flow ? <a href={m.flow.href}>{m.flow.text}</a> : null,
          m.plan ? <a href={m.plan}>Open in plan</a> : null,
          m.source ? (
            <>
              <span className="src-mark" title={m.source.said} role="img" aria-label={m.source.said}>
                <Icon name="jira" size={14} />
              </span>{' '}
              <a className="link" href={m.source.url}>
                {m.source.ticket}
              </a>
            </>
          ) : null,
        ]}
      />
      {m.run ? <RunSheet r={m.run} /> : null}
      {m.track ? <Track steps={m.track} /> : null}
      <Band m={m} />
      <Facts m={m} />
      <div className="it-main">
        {runs ? <LiveStrip floor={m.agents?.floor} live={runs.live} reader={m.reader} asking={!!runs.question} /> : null}
        {m.stale ? <Stale s={m.stale} /> : null}
        {m.waits ? <Waits p={m.waits} /> : null}
        {m.forecast && !held(m) ? <Forecast f={m.forecast} /> : null}
        {m.path ? <Path p={m.path} /> : null}
        {m.links ? <Chain groups={m.links.groups} /> : null}
        {m.feedback ? (
          <div className="item-quiet">
            <FeedbackOpener itemKey={m.key} />
          </div>
        ) : null}
        {m.standing ? <Standing s={m.standing} /> : null}
        {m.proposal ? <Proposal api={m.api} p={m.proposal} /> : null}
        {m.criteria ? <Criteria api={m.api} c={m.criteria} author={m.author} /> : null}
        {m.body ? <Body b={m.body} /> : null}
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
      </div>
      <div className="it-folds">
        {/* The agent's runs sit in the activity, newest heard first, never as a card of their own. */}
        <Fold id="activity" title="Activity" n={m.timeline.total} open={!!runs?.rounds.length}>
          {runs ? <Runs p={runs} /> : null}
          <Timeline t={m.timeline} api={m.api} author={m.author} reach={m.noteReach} />
        </Fold>
        {m.alignment ? (
          <Fold id="alignment" title={m.alignment.stands ? 'Alignment' : 'Alignment, out of date'}>
            <Alignment a={m.alignment} />
          </Fold>
        ) : null}
        {m.links && (rest.length || m.links.hidden) ? (
          <Fold id="links" title="Links" n={links}>
            <Links l={{ ...m.links, groups: rest }} />
          </Fold>
        ) : null}
        <Fold id="details" title="Details">
          <Details m={m} />
        </Fold>
      </div>
    </div>
  );
}

export function ItemView({ view: v }: { readonly view: ViewOf<'item'> }) {
  return <ItemCase m={v.item} />;
}
