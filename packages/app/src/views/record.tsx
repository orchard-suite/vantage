/**
 * One record's page (VAN-5017, VAN-5044, VAN-5067). When it waits on a
 * person, the top of the page is what it asks them (VAN-0024): the one
 * question card, its choices with what each costs, and the writer's pick,
 * answered in one press by the person it waits on and read by everyone
 * else. A record with no ask puts Accept and Decline there instead. Then
 * what it decides, in full, the rule it adds, and the work it owes. Then
 * the text, with how it connects and who rules it beside it. J opens the
 * next record in its list and K the one before, never while the reader
 * types.
 */
import { createPortal } from 'react-dom';
import { useBar, usePhone } from '../frame/page-bar.ts';
import { Alert } from '../kit/alert.tsx';
import { Fragment, useEffect } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PropValue, RailList, RailRow } from '../../../hub/src/web/record-view.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader, PersonLine, PersonName, Ring, Seal } from '../kit/marks.tsx';
import { CopyButton } from '../kit/controls.tsx';
import { RestsOn } from '../kit/rests-on.tsx';
import { Notes, sceneOf, useSince, type SceneAround } from '../kit/notes.tsx';
import { NamedIn } from '../kit/named-in.tsx';
import { Time } from '../kit/time.tsx';
import { Diff, Ruling } from '../kit/record.tsx';
import { lit } from '../frame/comments/lit.ts';
import { bare } from '../frame/comments/model.ts';
import { goneHere } from '../frame/comments/shared-marks.tsx';
import { useRecordSprout, useSayNotes } from '../frame/comments/shared.ts';
import { here, navigate } from '../lib/router.ts';
import { typing } from '../lib/keys.ts';
import { ProseBlock } from './desk-marks.tsx';
import { RecordMap } from './record-map.tsx';
import { ItemQuestion } from './item-question.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

type Rec = ViewOf<'record'>;

/** How many rows a rail list shows before the rest fold. */
const RAIL_SHOWN = 5;

function Mark({ r }: { readonly r: RailRow }) {
  if ('seal' in r.mark) return <Seal status={r.mark.seal} />;
  if ('ring' in r.mark) return <Ring cls={r.mark.ring} />;
  return (
    <span className="rl-ico">
      <Icon name={r.mark.icon} size={14} />
    </span>
  );
}

const Rel = ({ r }: { readonly r: RailRow }) => (
  <div className="cs-rel">
    <Mark r={r} />
    {r.key.includes(' ') ? <span className="key">{r.key}</span> : <KeyChip k={r.key} href={r.href} card={{ title: r.title }} />}
    <span className="cs-relt">
      <a href={r.href}>{r.title}</a>
      {r.note ? <span>{r.note}</span> : null}
    </span>
  </div>
);

function Rail({ l, bare = false }: { readonly l: RailList; readonly bare?: boolean }) {
  if (bare)
    return l.rows.length || l.extra ? (
      <div className="rc-cited">
        {l.rows.map((r) => (
          <Rel key={r.href + r.key} r={r} />
        ))}
        {l.extra ? <p className="rl-hidden">{l.extra}</p> : null}
      </div>
    ) : (
      <p className="rl-none">{l.none ?? 'Nothing cites it yet.'}</p>
    );
  if (!l.rows.length && !l.extra)
    return l.none ? (
      <section className="cs-card">
        <h2>{l.title}</h2>
        <p className="rl-none">{l.none}</p>
      </section>
    ) : null;
  return (
    <section className="cs-card" aria-labelledby={l.id}>
      <h2 id={l.id}>
        {l.title}
        <span>{l.rows.length || ''}</span>
      </h2>
      {l.rows.slice(0, RAIL_SHOWN).map((r) => (
        <Rel key={r.href + r.key} r={r} />
      ))}
      {l.rows.length > RAIL_SHOWN ? (
        <details className="rl-more">
          <summary>Show {l.rows.length - RAIL_SHOWN} more</summary>
          {l.rows.slice(RAIL_SHOWN).map((r) => (
            <Rel key={r.href + r.key} r={r} />
          ))}
        </details>
      ) : null}
      {l.extra ? <p className="rl-hidden">{l.extra}</p> : null}
    </section>
  );
}

function Prop({ v }: { readonly v: PropValue }) {
  if ('people' in v)
    return (
      <>
        {v.people.map((p, i) => (
          <PersonLine key={i} who={p} />
        ))}
      </>
    );
  if ('at' in v) return <Time at={v.at}>{v.day}</Time>;
  if ('none' in v) return <span className="none">{v.none}</span>;
  if ('accepted' in v)
    return (
      <>
        <span title={v.accepted.title}>{v.accepted.by ? <PersonLine who={v.accepted.by} /> : <span className="none">A person no longer here</span>}</span>
        {v.accepted.via ? <span className="since">through {v.accepted.via}</span> : null}
      </>
    );
  if ('id' in v)
    return (
      <>
        <CopyButton text={v.id.ref} label={`Copy ${v.id.ref}`} className="cite">
          <span title={v.id.machine}>{v.id.ref}</span>
          <Icon name="copy" size={13} />
        </CopyButton>
        {v.id.was ? <span className="rl-was">{v.id.was}</span> : null}
      </>
    );
  return (
    <>
      {v.seal ? <Seal status={v.seal} /> : null}
      {v.text}
    </>
  );
}

/** What the record asks, as a reader who does not rule it sees it: the question, each choice with what it costs, and the pick. */
function AskRead({ card }: { readonly card: AskCard }) {
  const pick = card.choices.find((c) => c.pick);
  return (
    <section className="rc-ask rc-asked" aria-label="What it asks">
      <span className="caps">What it asks its decider</span>
      <p className="rc-q">{card.text}</p>
      <ul>
        {card.choices.map((c) => (
          <li key={c.label}>
            <b>
              {c.label}
              {c.pick ? <span className="pill warn">Recommended</span> : null}
            </b>
            <span>{c.line}</span>
          </li>
        ))}
      </ul>
      {pick?.because ? (
        <p className="rc-why">
          <b>Why {pick.label}:</b> {pick.because}
        </p>
      ) : null}
    </section>
  );
}

/** The top of a record that waits: its question for the person it waits on, read only for anyone else, or Accept and Decline when it asks none. */
function Decide({ m }: { readonly m: Rec }) {
  if (m.ask)
    return m.ask.answers ? (
      <section className="rc-ask" aria-label={`Rule on ${m.ref}`}>
        <ItemQuestion card={m.ask.card} />
      </section>
    ) : (
      <AskRead card={m.ask.card} />
    );
  const r = m.ruling;
  if (!r) return null;
  return (
    <section className="rc-ask rc-decide" aria-label={`Rule on ${m.ref}`}>
      <p>
        {r.bold ? <b>{r.bold}</b> : null}
        {r.bold && r.what ? ' ' : ''}
        {r.what}
      </p>
      {r.since ? <span className="caps">What you proposed</span> : null}
      {r.diff ? <Diff lines={r.diff} /> : null}
      {r.since ? <span className="caps">What changed in the record since</span> : null}
      {r.since ? <Diff lines={r.since} label="What changed in the record since" /> : null}
      <div className="cs-btns">
        <Ruling refKey={m.ref} forOwner={r.forOwner} suggested={r.suggested} drop={!!r.since} />
      </div>
    </section>
  );
}

function Banner({ m }: { readonly m: Rec }) {
  const b = m.banner;
  if (!b) return null;
  if ('superseded' in b)
    return (
      <Alert tone="warn" closable={false} act={<a href={b.superseded.href}>{b.superseded.ref}</a>}>
        {`Superseded by ${b.superseded.ref}, ${b.superseded.title}. This record keeps the reasons it had.`}
      </Alert>
    );
  return (
    <Alert closable={false} {...(b.diff ? { more: <Diff lines={b.diff} /> } : {})}>
      {b.text}
    </Alert>
  );
}

/** The reason that no longer holds, when one moved; a decision whose reasons hold says nothing here. */
function Moved({ m }: { readonly m: Rec }) {
  const [first, ...more] = m.rests?.claim.stale ?? [];
  if (!first) return null;
  return (
    <Alert tone="warn" closable={false} act={<a href="#rc-rests">What it rests on</a>}>
      {`${more.length ? `${more.length + 1} of its reasons are` : 'A reason for this decision is'} out of date: ${first}.`}
    </Alert>
  );
}

/** What it decides: the sentence, the rule it adds to the standard, the work it owes with each item's state, and the work accepting it moves. */
function Says({ m }: { readonly m: Rec }) {
  const c = m.changes;
  const shaken = m.rails.find((l) => l.id === 'rl-shake');
  return (
    <div className="rc-says">
      <span className="caps">What it decides</span>
      <ProseBlock p={m.lead} className="rc-lead cs-lead" />
      {c?.line ? (
        <div className={`rc-rule${c.line.add ? ' add' : ''}`}>
          <span className="caps">
            {c.said && c.standard ? (
              <>
                {c.said} <a href={c.standard}>the standard</a>
              </>
            ) : (
              (c.said ?? 'Its rule')
            )}
          </span>
          <p>{c.line.text}</p>
          <small>
            {c.line.binds}
            {c.line.reach ? ` ${c.line.reach}` : ''}
          </small>
        </div>
      ) : null}
      {c?.work.length ? (
        <div className="rc-owes">
          <span className="caps">{m.status === 'proposed' ? 'The work it would owe' : 'The work it owes'}</span>
          <ol>
            {c.work.map((r) => (
              <li key={r.href}>
                <a href={r.href}>
                  <Mark r={r} />
                  <span className="key">{r.key}</span>
                  <span className="rc-wt">{r.title}</span>
                  {r.note ? <span className="rc-st">{r.note}</span> : null}
                </a>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {shaken ? <Rail l={shaken} /> : null}
    </div>
  );
}

export function RecordView({ view: m }: { readonly view: Rec }) {
  const steps = m.steps;
  const seen = useSince(m.notes.api, m.notes.since);
  const page = bare(here());
  const around: SceneAround = { part: (r) => ({ gone: goneHere(r, undefined), show: () => lit.set({ key: r.id, page }) }) };
  useSayNotes(m.notes.rows, sceneOf(m.notes, around), page);
  useRecordSprout(m.notes.rows, m.notes.api);
  const phone = usePhone();
  const tail = useBar('tail');
  useEffect(() => {
    if (!steps) return;
    const press = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'j' && e.key !== 'k') || typing(e.target)) return;
      const to = e.key === 'j' ? steps.next : steps.prev;
      if (!to) return;
      e.preventDefault();
      navigate(to);
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, [steps]);
  const cited = m.rails.find((l) => l.id === 'rl-by');
  return (
    <>
      {steps && phone ? (
        tail ? createPortal(<span className="tally">{`${steps.at} of ${steps.total}`}</span>, tail) : null
      ) : steps ? (
        <p className="rc-steps">
          {steps.at} of {steps.total} in this list
          <span className="rc-keys">
            <kbd>J</kbd> <kbd>K</kbd> next and previous
          </span>
        </p>
      ) : null}
      <div className="case rec-case">
        <PageHeader tile={{ form: 'record', seal: m.status }} title={m.title} {...(m.waits ? { waits: m.waits } : {})} sub={[phone ? null : <KeyChip key="k" k={m.ref} href={m.href} />, <span key="p" className={`pill${m.pill.tone ? ` ${m.pill.tone}` : ''}`}>{m.pill.text}</span>, m.category, m.day, m.rulers]} />
        <Banner m={m} />
        <Moved m={m} />
        <Decide m={m} />
        <Says m={m} />
        <div className="rc-body">
          <article className="dec-body rec-body rc-text" data-comment-body="">
            <section id="rc-context">
              <h2>Context</h2>
              <ProseBlock p={m.context} className="cs-prose" />
            </section>
            {m.decision || m.said ? (
              <section id="rc-decision">
                <h2>
                  Decision <span>only this part must be followed</span>
                </h2>
                {m.decision ? <ProseBlock p={m.decision} className="cs-prose" /> : null}
                {m.said ? (
                  <div className="dec-alt">
                    <span className="caps">What they said</span>
                    {(m.said.words.length ? m.said.words : (m.said.exact ?? [])).map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                    {m.said.exact && m.said.words.length ? (
                      <details className="dec-exact">
                        <summary>Exact words. Only the people who decided this see them.</summary>
                        {m.said.exact.map((s, i) => (
                          <p key={i}>{s}</p>
                        ))}
                      </details>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : null}
            {m.rests ? (
              <section id="rc-rests">
                <h2>What it rests on</h2>
                <RestsOn claim={m.rests.claim} href={m.rests.href} />
              </section>
            ) : null}
            {m.challenges ? (
              <section id="rc-challenges">
                <h2>
                  Challenges <span>{m.challenges.length === 1 ? 'a better way an agent found' : `${m.challenges.length} better ways agents found`}; its rulers decide</span>
                </h2>
                {m.challenges.map((c) => (
                  <div key={c.href} className="dec-alt">
                    <h3>
                      <a href={c.href}>{c.name}</a>
                    </h3>
                    <span className="caps">It says</span>
                    <p>{c.passage}</p>
                    <span className="caps">The better way</span>
                    <p>{c.better}</p>
                    <p>{c.reason}</p>
                    <p className="rl-none">{c.note}</p>
                  </div>
                ))}
              </section>
            ) : null}
            {m.design ? (
              <section id="rc-design">
                <h2>
                  Design <span>what the writing agent worked out; advice, never a rule</span>
                </h2>
                {m.design.unproven ? <p className="rl-none">{m.design.unproven}</p> : null}
                <ProseBlock p={m.design.body} className="cs-prose" />
              </section>
            ) : null}
            <section id="rc-consequences">
              <h2>Consequences</h2>
              <ProseBlock p={m.consequences} className="cs-prose" />
            </section>
            {m.alternatives.length ? (
              <section id="rc-alternatives">
                <h2>
                  Alternatives <span>{m.alternatives.length} rejected</span>
                </h2>
                {m.alternatives.map((a, i) => (
                  <div key={i} className="dec-alt">
                    <h3>{a.option}</h3>
                    <ProseBlock p={a.body} className="cs-prose" />
                  </div>
                ))}
              </section>
            ) : null}
            <section id="rc-cited">
              <h2>Cited by</h2>
              {cited ? <Rail l={cited} bare /> : <p className="rl-none">Nothing cites it yet.</p>}
            </section>
            {m.named ? (
              <section id="rc-named">
                <h2>Named in</h2>
                <NamedIn list={m.named} />
              </section>
            ) : null}
            <section id="rc-history" className="rec-around">
              <h2>History</h2>
              {m.history.length ? (
                <details className="dec-history" open={m.history.length <= 5} data-sprout-panel="History">
                  <summary>
                    {m.history.length} revision{m.history.length === 1 ? '' : 's'}
                  </summary>
                  <ul className="dec-links">
                    {m.history.map((h, i) => (
                      <li key={i}>
                        <Time at={h.at}>{h.when}</Time> <PersonName who={h.who} />: {h.what} <span className="caps">{h.surface}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="none">No revisions kept.</p>
              )}
            </section>
            <section className="rec-around" id="notes" data-comment-talk="">
              <h2 id="comments">Notes</h2>
              <Notes m={m.notes} since={seen} start scene={around} />
            </section>
          </article>
          <aside className="rc-side" aria-label="How it connects">
            <span className="caps">How it connects</span>
            <RecordMap me={m.ref} leans={m.connects.leans} used={m.connects.used} />
            <dl className="rec-props" aria-label="Who approves">
              {m.props.map(([label, v]) => (
                <Fragment key={label}>
                  <dt>{label}</dt>
                  <dd>
                    <Prop v={v} />
                  </dd>
                </Fragment>
              ))}
            </dl>
          </aside>
        </div>
      </div>
    </>
  );
}
