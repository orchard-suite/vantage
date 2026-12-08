/**
 * The page of one tracked item as a case file (VAN-5017), as item-model.ts
 * lays it out: what it is part of, a header with its ring, key, and title,
 * a state button that moves it, the reader's move above everything else,
 * then what it waits on, its live run, what the work is, its parts and
 * links, and its activity. Its properties sit in a side column, folded
 * into groups. The page offers only the moves the gate opens to the
 * reader, and every button calls the same verbs the API and the agents
 * call; a peek of the Work tab draws the same view.
 */
import { Fragment, useState, type FormEvent } from 'react';
import { FeedbackOpener } from './feedback-form.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ItemModel, MoveModel, Prop } from '../../../hub/src/web/item-model.ts';
import { useWrite } from '../lib/write.ts';
import { MenuButton, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { AgentFace, KeyChip, Nobody, PageHeader, PersonFace, PersonLine, Ring } from '../kit/marks.tsx';
import { ActButton, Delegation, HandMenu, LiveStrip, Runs, YourMove } from './item-runs.tsx';
import { Body, Criteria, Files, Frontier, Links, Parts, Proposal, Stale, Stamp, Standing, Steps, Unknown, Waits } from './item-sections.tsx';
import { GoalSection } from './item-goal.tsx';
import { SnoozeMenu, UnsnoozeButton } from './snooze-menu.tsx';
import { Timeline } from './item-timeline.tsx';

function PartOf({ p }: { readonly p: NonNullable<ItemModel['partOf']> }) {
  return (
    <p className="cs-part">
      <Icon name="layers" size={14} />
      <span>Part of</span>
      {p.above.map((x) => (
        <span key={x.key}>
          <KeyChip k={x.key} href={x.url} card={{ title: x.title }} />
          <Icon name="right" size={12} />
        </span>
      ))}
      <KeyChip k={p.parent.key} href={p.parent.url} card={{ title: p.parent.title }} />
      <a href={p.parent.url}>{p.parent.title}</a>
    </p>
  );
}

/** A move that asks for a note opens its form under the header; Cancel folds it away. */
function MoveNote({ api, o, close }: { readonly api: string; readonly o: MoveModel; readonly close: () => void }) {
  const w = useWrite();
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get('note') ?? '');
    void w.run('POST', `${api}/move`, { to: o.to, ...(note ? { note } : {}) }).then((ok) => ok && close());
  };
  return (
    <form className="work-move cs-note" onSubmit={submit}>
      <label className="sr-only" htmlFor={`mv-${o.to}`}>
        Why: {o.button.toLowerCase()}
      </label>
      <input className="field" id={`mv-${o.to}`} name="note" maxLength={4000} placeholder={`Why: ${o.button.toLowerCase()}`} required={o.note === 'required'} autoFocus />
      <button className={o.to === 'done' ? 'btn sm primary' : 'btn sm'} disabled={w.busy}>
        {o.button}, with this note
      </button>
      <button type="button" className="btn sm ghost" onClick={close}>
        Cancel
      </button>
      <WriteError text={w.error} />
    </form>
  );
}

/** The state it stands in, opening the moves open to the reader: one that needs no note moves at once. */
function StateButton({ m, setOpen }: { readonly m: ItemModel; readonly setOpen: (to: string | null) => void }) {
  const w = useWrite();
  const s = m.state;
  if (!s.moves.length)
    return (
      <span className="cs-state">
        <Ring cls={m.cls} />
        {s.text}
      </span>
    );
  const pick = (to: string): void => {
    const o = s.moves.find((x) => x.to === to);
    if (!o) return;
    if (o.note !== 'none') return setOpen(to);
    setOpen(null);
    void w.run('POST', `${m.api}/move`, { to });
  };
  return (
    <>
      <div className="cs-statebtn">
        <Ring cls={m.cls} />
        <MenuButton label={s.text} ariaLabel={`${s.text}: move it`} align="left" items={s.moves.map((o) => ({ label: o.label, value: o.to }))} onPick={pick} />
      </div>
      <WriteError text={w.error} />
    </>
  );
}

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

/** The day it starts and the day it is due (VAN-3140): one chip, and for a reader who may set them, one form that sends both. */
function Days({ m }: { readonly m: ItemModel }) {
  const w = useWrite();
  const [open, setOpen] = useState(false);
  const d = m.days;
  const words = [d.start ? `Starts ${d.start}` : '', d.due ? `Due ${d.due}` : ''].filter(Boolean).join(', ');
  if (!d.edit) return words ? <span className="cs-chip">{words}</span> : null;
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const day = (name: string): string | null => String(f.get(name) ?? '') || null;
    void w.run('PUT', '/api/v1/items', { item: m.key, labels: { start: day('start'), due: day('due') } }).then((ok) => ok && setOpen(false));
  };
  return (
    <>
      <button type="button" className="cs-chip btn sm ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="clock" size={14} />
        {words || 'Set dates'}
      </button>
      {open ? (
        <form className="work-move cs-note cs-days" onSubmit={submit}>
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

function Chips({ m }: { readonly m: ItemModel }) {
  const [open, setOpen] = useState<string | null>(null);
  const note = m.state.moves.find((o) => o.to === open);
  return (
    <div className="cs-chips work-actions item-acts" aria-label="Where it stands">
      <StateButton m={m} setOpen={setOpen} />
      <span className="cs-chip">{m.owner ? <PersonLine who={m.owner} /> : <Nobody />}</span>
      {m.horizon ? <span className="cs-chip">{m.horizon}</span> : null}
      {m.size ? <span className="cs-chip">Size {m.size}</span> : null}
      <Days m={m} />
      {m.stops ? (
        <ActButton url={`${m.api}/release`} body={{ person: m.stops }} label="Stop this run" title="Stop the agent from changing this item">
          <Icon name="close" size={14} />
        </ActButton>
      ) : null}
      <HandMenu api={m.api} hand={m.hand} />
      {m.snooze?.until ? (
        <span className="cs-chip">
          {m.snooze.auto ? `Snoozed until ${m.snooze.until}, the day its first part starts` : `Snoozed until ${m.snooze.until}`} <UnsnoozeButton item={m.key} />
        </span>
      ) : m.snooze ? (
        <SnoozeMenu item={m.key} choices={m.snooze.choices} />
      ) : null}
      <MoreMenu m={m} />
      {note ? <MoveNote key={note.to} api={m.api} o={note} close={() => setOpen(null)} /> : null}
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
            <PersonLine key={w} who={w} />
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
            <PersonFace key={w} who={w} size="sm" />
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

function Side({ m }: { readonly m: ItemModel }) {
  const s = m.side;
  return (
    <aside className="cs-side" aria-label="About this item">
      <section className="cs-card cs-props">
        <h2>Properties</h2>
        <Group id="g-who" title="People" rows={s.who} open />
        <Group id="g-plan" title="Plan" rows={s.plan} open />
        <Group id="g-src" title="Details" rows={s.whence} open={false} />
      </section>
      {s.delegation ? <Delegation d={s.delegation} me={m.me} /> : null}
      {s.when ? (
        <section className="cs-card item-when" aria-labelledby="w-when">
          <h2 id="w-when">When it should be done</h2>
          <div className="tiles">
            {s.when.tiles.map((t) => (
              <div key={t.label}>
                <small>{t.label}</small>
                <strong>{t.day}</strong>
              </div>
            ))}
          </div>
          <p dangerouslySetInnerHTML={{ __html: s.when.basis.html }} />
        </section>
      ) : null}
    </aside>
  );
}

/** The case file of one item; a peek draws it too. */
export function ItemCase({ m }: { readonly m: ItemModel }) {
  const runs = m.agents?.runs;
  return (
    <div className="case item-case">
      {m.partOf ? <PartOf p={m.partOf} /> : null}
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
      <Chips m={m} />
      <YourMove item={m} />
      <div className="cs-body">
        <div className="cs-main">
          {runs ? <LiveStrip floor={m.agents?.floor} live={runs.live} reader={m.reader} asking={!!runs.question} /> : null}
          {m.stale ? <Stale s={m.stale} /> : null}
          {m.waits ? <Waits p={m.waits} /> : null}
          {m.feedback ? (
            <div className="item-quiet">
              <FeedbackOpener itemKey={m.key} />
            </div>
          ) : null}
          {runs ? <Runs p={runs} /> : null}
          {m.standing ? <Standing s={m.standing} /> : null}
          {m.proposal ? <Proposal api={m.api} p={m.proposal} /> : null}
          {m.body ? <Body b={m.body} /> : null}
          {m.goal ? <GoalSection g={m.goal} /> : null}
          {m.criteria ? <Criteria api={m.api} c={m.criteria} author={m.author} /> : null}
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
          {m.links ? <Links l={m.links} /> : null}
          <Files files={m.files} />
          <Timeline t={m.timeline} api={m.api} author={m.author} reach={m.noteReach} />
        </div>
        <Side m={m} />
      </div>
    </div>
  );
}

export function ItemView({ view: v }: { readonly view: ViewOf<'item'> }) {
  return <ItemCase m={v.item} />;
}
