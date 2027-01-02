/**
 * Your Sprout (VAN-5096): the first page, eight cards that each say what
 * Sprout knows and when it reads it, and the meter of all a conversation
 * reads; that text whole, as Sprout reads it; and the two cards that are
 * not forms, the person's own words and the engine.
 */
import type { StackPick } from '../../../hub/src/sprout/stack-see.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ReadsMeter, SproutCard, SproutReadsModel, Whose } from '../../../hub/src/web/your-sprout.ts';
import { dock, NEW_CHAT } from '../frame/dock-store.ts';
import { usePhone } from '../frame/page-bar.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { WriteError } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Row, Sec } from '../kit/settings.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { DeskReadRow, HostRow, PersonaRow } from './prefs-desk-read.tsx';
import { Chat } from './prefs-chat.tsx';
import { ModelRow } from './prefs-holds.tsx';
import { useSaver } from './prefs-kit.tsx';
import { AgentTabs } from './your-tools.tsx';
import { StandingRow } from './prefs-standing.tsx';

const n = (v: number): string => v.toLocaleString('en-US');

export const Leaf = ({ size }: { readonly size: number }) => (
  <span className="ys-leaf">
    <SproutFace state="resting" size={size} />
  </span>
);

function Card({ c }: { readonly c: SproutCard }) {
  return (
    <a className="ys-card" href={c.href}>
      <b>
        {c.title}
        {c.waits ? (
          <span className="ys-pill">
            {c.waits}
            <span className="ys-wide">{c.waits === 1 ? ' suggestion' : ' suggestions'}</span>
          </span>
        ) : (
          <span className="ys-go" aria-hidden="true">
            ›
          </span>
        )}
      </b>
      <p className={c.summary ? undefined : 'blank'}>{c.summary ?? c.blank}</p>
      <p className="when">{c.read}</p>
    </a>
  );
}

const WHOSE: Readonly<Record<Whose, string>> = { organization: 'Your organization', space: 'the space you are in', domains: 'handed out with your tools', style: 'your style', you: 'you' };

function Meter({ m }: { readonly m: ReadsMeter }) {
  return (
    <span className="ys-meter" role="img" aria-label={m.parts.map((x) => `${WHOSE[x.whose]}: ${n(x.size)} characters`).join('. ')}>
      {m.parts.map((x) => (x.size ? <i key={x.whose} className={x.whose} style={{ width: `${(x.size / m.budget) * 100}%` }} title={`${WHOSE[x.whose]}: ${n(x.size)} characters`} /> : null))}
    </span>
  );
}

export function YourSproutView({ view: m }: { readonly view: ViewOf<'your-sprout'> }) {
  const phone = usePhone();
  return (
    <div className="ys ys-home">
      <PageHeader
        {...(phone ? {} : { lead: <Leaf size={38} /> })}
        title="Your Sprout"
        sub={['What it knows, how it talks to you, how it writes as you.']}
        actions={
          <button type="button" className="btn" onClick={() => dock.open(NEW_CHAT)}>
            Try it
          </button>
        }
      />
      <div className="ys-grid ys-cards">
        {m.cards.map((c) => (
          <Card key={c.id} c={c} />
        ))}
      </div>
      <a className="ys-card" href="/settings/sprout/tools">
        <b>
          What your agent can do
          <span className="ys-go" aria-hidden="true">
            ›
          </span>
        </b>
        <p>Every tool it has, where each one comes from, and how often you used it.</p>
      </a>
      <a className="ys-card ys-reads" href="/settings/sprout/reads">
        <b>
          What Sprout reads in every conversation
          <span className="ys-count">
            {n(m.reads.size)} of {n(m.reads.budget)} characters
          </span>
        </b>
        <Meter m={m.reads} />
        <p className="when">
          Your organization, your style, the layers that come with your tools, <strong>you</strong>. Press to read it all as Sprout does, in any space.
        </p>
      </a>
    </div>
  );
}

/** Whose stack the page shows, and where: a press on either opens that one. */
function Ask({ ask }: { readonly ask: NonNullable<SproutReadsModel['ask']> }) {
  const go = (to: { readonly who?: string; readonly at?: string }): void => {
    const asked = new URLSearchParams(Object.entries({ who: ask.who, at: ask.at, ...to }).filter(([, v]) => v));
    navigate(`/settings/sprout/reads${asked.size ? `?${asked}` : ''}`);
  };
  const pick = (name: 'who' | 'at', label: string, value: string, options: readonly StackPick[]) => (
    <label className="ys-pick">
      {label}
      <select className="field" name={name} value={value} onChange={(e) => go({ [name]: e.currentTarget.value })}>
        {options.filter((o) => !o.group).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {(['Builders', 'Roles'] as const).map((g) => {
          const under = options.filter((o) => o.group === g);
          return under.length ? <optgroup key={g} label={g}>{under.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup> : null;
        })}
      </select>
    </label>
  );
  return (
    <div className="ys-ask">
      {pick('who', 'Who', ask.who, ask.picks.who)}
      {pick('at', 'Where', ask.at, ask.picks.at)}
    </div>
  );
}

/** All of it, whole, in the order a conversation reads it. */
export function SproutReadsView({ view: m }: { readonly view: ViewOf<'sprout-reads'> }) {
  return (
    <div className="ys">
      <PageHeader title="What your agent reads" actions={<AgentTabs tabs={m.tabs} />} />
      <ReadsBody m={m} />
    </div>
  );
}

/** The words themselves, each layer folded with who sets it, its version, and its size; the person's own open. */
export function ReadsBody({ m }: { readonly m: SproutReadsModel }) {
  return (
    <>
      {m.ask ? <Ask ask={m.ask} /> : null}
      <div className="ys-card ys-reads">
        <b>
          In all
          <span className="ys-count">
            {n(m.reads.size)} of {n(m.reads.budget)} characters
          </span>
        </b>
        <Meter m={m.reads} />
        <p className="when">Every conversation starts with these words, in this order.</p>
      </div>
      {m.parts.map((x, i) => (
        <details key={`${i}:${x.title}`} className="ys-part" open={x.whose === 'you'}>
          <summary>
            <i className={x.whose} aria-hidden="true" />
            <b>
              {x.title}
              <small>{x.by}</small>
            </b>
            {x.text ? <span className="ys-count">{n(x.text.length)} characters</span> : <span className="ys-pill w">No words yet</span>}
          </summary>
          <pre>{x.text || 'Its admins have written nothing here, so nobody who is handed it reads anything from it.'}</pre>
        </details>
      ))}
    </>
  );
}

/** Anything the cards do not ask, in the person's own words. */
export function SproutWordsView({ view: m }: { readonly view: ViewOf<'sprout-words'> }) {
  const w = useWrite();
  const s = useSaver(m, w);
  const kept = m.prefs['sprout.instructions'];
  return (
    <div className="ys">
      <PageHeader title="In my own words" sub={['Anything the cards do not ask. Sprout reads this in every conversation.']} />
      <WriteError text={w.error} />
      <Sec id="standing" title="Your words">
        <StandingRow key={kept} kept={kept} s={s} w={w} />
      </Sec>
    </div>
  );
}

/** What Sprout runs on and how its chat looks: settings, not words. */
export function SproutEngineView({ view: m }: { readonly view: ViewOf<'sprout-engine'> }) {
  const w = useWrite();
  const s = useSaver(m, w);
  const at = m.sprout;
  return (
    <div className="ys">
      <PageHeader title="Engine" sub={['Settings, not words. Nothing here is sent to Sprout.']} />
      <WriteError text={w.error} />
      {at ? (
        <Sec id="engine" title="Model and computer" guide="your-sprout#engine-and-tools">
          <ModelRow mine={m.prefs['sprout.model']} admin={at.model.admin} locked={at.model.locked} onPick={(v) => (v ? s.save('sprout.model', v) : s.reset('sprout.model'))} />
          <HostRow machines={at.machines} mine={m.prefs['sprout.host']} onPick={(v) => (v ? s.save('sprout.host', v) : s.reset('sprout.host'))} />
          <PersonaRow open={at.personas.open} org={at.personas.org} mine={m.prefs['sprout.persona']} onPick={(v) => (v ? s.save('sprout.persona', v) : s.reset('sprout.persona'))} />
        </Sec>
      ) : null}
      <Chat m={m} s={s} />
      <Sec id="jobs" title="Jobs">
        <DeskReadRow allowed={at?.deskRead ?? false} on={m.prefs['sprout.desk-read']} onFlip={(v) => s.save('sprout.desk-read', v)} />
        <Row label="Jobs that work for you" small="Inbox triage, Briefing, and the rest, each with its switch.">
          <a className="btn sm" href="/settings/jobs">
            Your jobs
          </a>
        </Row>
      </Sec>
    </div>
  );
}
