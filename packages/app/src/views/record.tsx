/**
 * One record's page (VAN-5017, VAN-5044, VAN-5067), read as an official
 * paper is. Its key and title, where it stands, and a card that counts
 * what it connects to come first, then the decision point by point, each
 * number in the margin and each record it cites beside it. While it waits
 * on a person, what it asks them stands over the decision (VAN-0024): the
 * one question card, or Accept and Decline when it asks none. Who signed
 * it stands under it, then every other part in one order, and the contents
 * beside the text say where the reader is. J opens the next record in its
 * list and K the one before, never while the reader types.
 */
import { Fragment, useEffect, useRef, useState } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DecisionPart, DiffLine, MarginNote, RailList, RailRow } from '../../../hub/src/web/record-view.ts';
import type { HistoryLine } from '../../../hub/src/web/record-page.ts';
import { Alert } from '../kit/alert.tsx';
import { CopyButton } from '../kit/controls.tsx';
import { useFound } from '../kit/found.ts';
import { Icon } from '../kit/icon.tsx';
import { PageTitle, PersonName } from '../kit/marks.tsx';
import { Notes, sceneOf, useSince, type SceneAround } from '../kit/notes.tsx';
import { Diff, Ruling } from '../kit/record.tsx';
import { RestsOn } from '../kit/rests-on.tsx';
import { Time } from '../kit/time.tsx';
import { lit } from '../frame/comments/lit.ts';
import { goneHere } from '../frame/comments/shared-marks.tsx';
import { useRecordSprout, useSayNotes } from '../frame/comments/shared.ts';
import { get } from '../lib/api.ts';
import { typing } from '../lib/keys.ts';
import { navigate } from '../lib/router.ts';
import { ProseBlock } from './desk-marks.tsx';
import { ItemQuestion } from './item-question.tsx';
import { Contents, ContentsMenu, Few, Standing, type Entry } from './record-frame.tsx';
import { Ties } from './record-ties.tsx';

type Rec = ViewOf<'record'>;

/** How many rows a list shows before the rest fold: margin notes at one point, sub-headings in the contents, revisions. */
const NOTES = 4;
const SUBS = 4;
const REVISIONS = 5;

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

/** Over the decision of a record that waits: its question for the person it waits on, read only for anyone else, or Accept and Decline when it asks none. */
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

/** What a reader must know before they read: that it is no longer in force, that it waits, or that a thing it stands on moved. */
function Warnings({ m }: { readonly m: Rec }) {
  const [first, ...more] = m.rests?.claim.stale ?? [];
  return (
    <>
      {m.ended ? (
        <div className="rd-dead" role="status">
          <b>No longer in force.</b>
          <span>
            {m.ended.next ? (
              <>
                Follow{' '}
                <a href={m.ended.next.href}>
                  {m.ended.next.ref} ({m.ended.next.title})
                </a>{' '}
                instead.{' '}
              </>
            ) : null}
            {m.ended.next ? <span className="rd-room">{m.ended.says}</span> : m.ended.says}
          </span>
        </div>
      ) : null}
      {m.stale.length ? (
        <p className="rd-flag" role="status">
          {`This decision still holds. ${m.stale.length === 1 ? 'A record it cites does not' : `${m.stale.length} records it cites do not`}: `}
          {m.stale.map((s, i) => (
            <Fragment key={s.ref}>
              {i ? ', ' : null}
              <a href={s.href}>
                {s.ref} ({s.title})
              </a>
            </Fragment>
          ))}
          .
        </p>
      ) : null}
      {m.banner ? (
        <Alert closable={false} {...(m.banner.diff ? { more: <Diff lines={m.banner.diff} /> } : {})}>
          {m.banner.text}
        </Alert>
      ) : null}
      {first ? (
        <Alert tone="warn" closable={false} act={<a href="#rc-rests">What it rests on</a>}>
          {`${more.length ? `${more.length + 1} of its reasons are` : 'A reason for this decision is'} out of date: ${first}.`}
        </Alert>
      ) : null}
    </>
  );
}

const Note = ({ x }: { readonly x: MarginNote }) => (
  <span className={x.gone ? 'rd-note old' : 'rd-note'}>
    <a href={x.href}>
      <span className="rd-key">{x.ref}</span>
      {x.title}
    </a>
    {x.gone ? (
      <em>
        {x.gone}
        {x.see ? (
          <>
            , see <a href={x.see.href}>{x.see.ref}</a>
          </>
        ) : null}
      </em>
    ) : null}
  </span>
);

/** One block of the decision: its number in the margin, its words, and beside them the records it cites. */
function Block({ b, id }: { readonly b: DecisionPart; readonly id: string }) {
  if (b.kind === 'heading')
    return (
      <h3 id={id} className={b.small ? 'rd-sub small' : 'rd-sub'}>
        {b.text}
      </h3>
    );
  return (
    <div className={`rd-row ${b.kind}`}>
      {b.n !== undefined ? <span className="rd-n">{b.n}</span> : null}
      <ProseBlock p={b} className="rd-prose" />
      {b.notes.length || b.changed ? (
        <aside>
          <Few of={b.notes} first={NOTES} more={(n) => `${n} more`}>
            {(x) => <Note key={x.ref} x={x} />}
          </Few>
          {b.changed ? <span className="rd-chg">{b.changed}</span> : null}
        </aside>
      ) : null}
    </div>
  );
}

function Work({ l, id }: { readonly l: RailList; readonly id?: string }) {
  return (
    <div className="rd-work" {...(id ? { id } : {})}>
      <h3>{l.title}</h3>
      {l.rows.length ? (
        <ol>
          {l.rows.map((r: RailRow) => (
            <li key={r.key}>
              <a href={r.href}>
                <span className="rd-key">{r.key}</span>
                <span className="t">{r.title}</span>
                {r.note ? <small>{r.note}</small> : null}
              </a>
            </li>
          ))}
        </ol>
      ) : null}
      {l.extra ? <p>{l.extra}</p> : null}
    </div>
  );
}

/** Who put their name to it, and how to cite it. */
const Signed = ({ m }: { readonly m: Rec }) => (
  <div className="rd-sign" id="rc-signed">
    {m.signed.map((s) => (
      <div key={s.label}>
        <small>{s.label}</small>
        {s.people.map((p, i) => (
          <b key={i}>
            <PersonName who={p} />
          </b>
        ))}
        {s.lines.map((l) => (
          <small key={l}>{l}</small>
        ))}
      </div>
    ))}
    <div>
      <small>Cite it as</small>
      <CopyButton text={m.cite.ref} label={`Copy ${m.cite.ref}`} className="rd-cite">
        <span title={m.cite.machine}>{m.cite.ref}</span>
        <Icon name="copy" size={13} />
      </CopyButton>
      {m.cite.was ? <small>{m.cite.was}</small> : null}
    </div>
  </div>
);

const asDiff = (lines: readonly string[]): DiffLine[] => lines.map((l) => (l.startsWith('+ ') ? { add: l } : l.startsWith('- ') ? { del: l } : { same: l }));

/** One revision: its day and what it said, and on a press who made it and the lines it changed. */
function Revision({ h, of }: { readonly h: HistoryLine; readonly of: string }) {
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<readonly DiffLine[] | 'failed'>();
  useEffect(() => {
    if (!open || diff) return;
    let on = true;
    get<{ readonly lines: readonly string[] }>(`/api/v1/decisions/${encodeURIComponent(of)}/history/${encodeURIComponent(h.id)}`).then(
      (r) => on && setDiff(asDiff(r.lines)),
      () => on && setDiff('failed'),
    );
    return () => {
      on = false;
    };
  }, [open, diff, of, h.id]);
  return (
    <div className="r">
      <small>
        <Time at={h.at} title={h.when}>
          {h.day}
        </Time>
      </small>
      <span>{h.what}</span>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        What changed
      </button>
      {open ? (
        <div className="d">
          <PersonName who={h.who} />, {h.when}, {h.surface}
          {diff === 'failed' ? <Alert tone="bad" closable={false} live>The hub did not answer. Close this and press What changed again.</Alert> : diff?.length ? <Diff lines={diff} label="What this revision changed" /> : diff ? <p>No words changed.</p> : null}
        </div>
      ) : null}
    </div>
  );
}

/** A part of the record under its heading, and a line that says what the part is. */
function Part({ id, title, says, children }: { readonly id: string; readonly title: string; readonly says?: string; readonly children: React.ReactNode }) {
  return (
    <section className="rd-part" id={id}>
      <h2>{title}</h2>
      {says ? <p className="rd-mute">{says}</p> : null}
      {children}
    </section>
  );
}

/** What the page holds, for the contents. */
function entriesOf(m: Rec): Entry[] {
  const points = m.decision.filter((b) => b.kind === 'point').length;
  const subs = m.decision.flatMap((b, i) => (b.kind === 'heading' ? [{ id: `rc-h${i}`, label: b.text, sub: true }] : [])).slice(0, SUBS);
  return [
    { id: 'rc-decision', label: 'Decision', ...(points ? { count: `${points} point${points === 1 ? '' : 's'}` } : {}) },
    ...subs,
    ...(m.said ? [{ id: 'rc-said', label: 'What they said' }] : []),
    ...(m.rests ? [{ id: 'rc-rests', label: 'What it rests on' }] : []),
    ...(m.challenges ? [{ id: 'rc-challenges', label: 'Challenges', count: m.challenges.length }] : []),
    { id: 'rc-context', label: 'Context' },
    { id: 'rc-consequences', label: 'Consequences' },
    ...(m.alternatives.length ? [{ id: 'rc-alternatives', label: 'Alternatives', count: m.alternatives.length }] : []),
    ...(m.design ? [{ id: 'rc-design', label: 'Design' }] : []),
    { href: m.ties.href, label: 'How it connects' },
    ...(m.history.length ? [{ id: 'rc-history', label: 'History', count: m.history.length }] : []),
    { id: 'notes', label: 'Notes' },
  ];
}

/** Where it sits in its list, or in what a search found, and the way back to that. */
function Place({ s }: { readonly s: NonNullable<Rec['steps']> }) {
  return (
    <div className="rd-step">
      <span>{`${s.at} of ${s.total}${s.from?.q ? ` for “${s.from.q}”` : ''}`}</span>
      {s.total > 1 ? (
        <span>
          <kbd>J</kbd> <kbd>K</kbd>
        </span>
      ) : null}
      {s.from ? <a href={s.from.href}>Back to the results</a> : null}
    </div>
  );
}

export function RecordView({ view: m }: { readonly view: Rec }) {
  const steps = m.steps;
  const paper = useRef<HTMLElement>(null);
  const seen = useSince(m.notes.api, m.notes.since);
  const around: SceneAround = { part: (r) => ({ gone: goneHere(r, undefined), show: () => lit.set({ key: r.id, page: m.href }) }) };
  useSayNotes(m.notes.rows, sceneOf(m.notes, around), m.href);
  useRecordSprout(m.notes.rows, m.notes.api);
  useFound(paper, steps?.from?.marks ?? [], m);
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
  const entries = entriesOf(m);
  const flat = !m.decision.some((b) => b.kind === 'point');
  const words = m.said?.words.length ? m.said.words : (m.said?.exact ?? []);
  return (
    <div className="rd">
      <div className="rd-page">
        <Contents of={entries} foot={steps ? <Place s={steps} /> : null} />
        <article className={`rd-paper${flat ? ' flat' : ''}${m.ended ? ' dead' : ''}`} ref={paper} data-comment-body="">
          <div className="rd-top">
            <header className="rd-head">
              <div className="rd-id">
                <span className="rd-key">{m.ref}</span>
                <span className="rd-cat">{m.category}</span>
              </div>
              <PageTitle>{m.title}</PageTitle>
              <div className="rd-facts">
                <Standing status={m.status} label={m.statusLabel} />
                {m.ties.breaks.count ? (
                  <a className="rd-low bad" href={`${m.ties.href}#rt-breaks`}>
                    {m.ties.breaks.count.toLocaleString('en-US')} break{m.ties.breaks.count === 1 ? 's' : ''} it
                  </a>
                ) : null}
                {m.waitsOn?.length ? (
                  <span>
                    Waits on{' '}
                    {m.waitsOn.map((w, i) => (
                      <Fragment key={i}>
                        {i ? ', ' : null}
                        <b>
                          <PersonName who={w} />
                        </b>
                      </Fragment>
                    ))}
                  </span>
                ) : null}
                {m.decided ? (
                  <span>
                    Decided{' '}
                    <b>
                      <Time at={m.decided.at}>{m.decided.day}</Time>
                    </b>
                  </span>
                ) : null}
                {m.changed ? (
                  <span className="rd-wide">
                    Changed{' '}
                    <b>
                      <Time at={m.changed.at}>{m.changed.day}</Time>
                    </b>
                  </span>
                ) : null}
                {m.waits ? <span className="rd-mute rd-wide">{m.waits}</span> : null}
              </div>
            </header>
            <Ties t={m.ties} />
          </div>
          <ContentsMenu of={entries} back={steps?.from ? { href: steps.from.href, label: 'Back to the results' } : undefined} place={[m.category, ...(steps ? [`${steps.at} of ${steps.total}`] : [])].join(' · ')} />
          <Warnings m={m} />
          <Decide m={m} />
          <section className="rd-sec" id="rc-decision">
            <h2>Decision</h2>
            {m.decision.map((b, i) => (
              <Block key={i} b={b} id={`rc-h${i}`} />
            ))}
          </section>
          {m.rule ? (
            <div className="rd-rule" id="rc-rule">
              <small>
                {m.rule.says}
                {m.rule.standard ? (
                  <>
                    {' '}
                    <a href={m.rule.standard}>the standard</a>
                  </>
                ) : null}
              </small>
              <p>{m.rule.text}</p>
              <small>{m.rule.binds}</small>
            </div>
          ) : null}
          {m.work ? <Work l={m.work} id="rc-owes" /> : null}
          {m.moves.map((l) => (
            <Work key={l.title} l={l} />
          ))}
          <Signed m={m} />
          <div className="rd-low">
            <Ties t={m.ties} />
          </div>
          {m.said ? (
            <Part id="rc-said" title="What they said">
              <div className="rd-in rd-prose">
                {words.map((s, i) => (
                  <p key={i}>{s}</p>
                ))}
                {m.said.exact && m.said.words.length ? (
                  <details className="rd-exact">
                    <summary>Exact words. Only the people who decided this see them.</summary>
                    {m.said.exact.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                  </details>
                ) : null}
              </div>
            </Part>
          ) : null}
          {m.rests ? (
            <Part id="rc-rests" title="What it rests on">
              <div className="rd-in">
                <RestsOn claim={m.rests.claim} href={m.rests.href} />
              </div>
            </Part>
          ) : null}
          {m.challenges ? (
            <Part id="rc-challenges" title="Challenges" says={`${m.challenges.length === 1 ? 'A better way an agent found.' : `${m.challenges.length} better ways agents found.`} The record stands until its deciders rule.`}>
              <div className="rd-in">
                {m.challenges.map((c) => (
                  <div key={c.href} className="rd-dare">
                    <h3>
                      <a href={c.href}>{c.name}</a>
                    </h3>
                    <small>It says</small>
                    <p>{c.passage}</p>
                    <small>The better way</small>
                    <p>{c.better}</p>
                    <p>{c.reason}</p>
                    <small>{c.note}</small>
                  </div>
                ))}
              </div>
            </Part>
          ) : null}
          <Part id="rc-context" title="Context">
            <ProseBlock p={m.context} className="rd-in rd-prose" />
          </Part>
          <Part id="rc-consequences" title="Consequences">
            <div className={m.consequences.length > 1 ? 'rd-two' : 'rd-in'}>
              {m.consequences.map((c, i) => (
                <div key={i}>
                  {c.title ? <h3>{c.title}</h3> : null}
                  <ProseBlock p={c.body} className="rd-prose" />
                </div>
              ))}
            </div>
          </Part>
          {m.alternatives.length ? (
            <Part id="rc-alternatives" title="Alternatives" says={`${m.alternatives.length} turned down, and why.`}>
              <div className="rd-alts">
                {m.alternatives.map((a, i) => (
                  <div key={i}>
                    <ProseBlock p={a.option} className="rd-prose" />
                    <ProseBlock p={a.body} className="rd-prose" />
                  </div>
                ))}
              </div>
            </Part>
          ) : null}
          {m.design ? (
            <Part id="rc-design" title="Design" says={`How the writer would build it. Advice, never a rule.${m.design.unproven ? ` ${m.design.unproven}` : ''}`}>
              <ProseBlock p={m.design.body} className="rd-in rd-prose" />
            </Part>
          ) : null}
          {m.history.length ? (
            <Part id="rc-history" title="History">
              <div className="rd-hist" data-sprout-panel="History">
                <Few of={m.history} first={REVISIONS} more={(n) => `Show ${n} more`}>
                  {(h) => <Revision key={h.id} h={h} of={m.ref} />}
                </Few>
              </div>
            </Part>
          ) : null}
          <section className="rd-part" id="notes" data-comment-talk="" data-plain="">
            <h2 id="comments">Notes</h2>
            <div className="rd-in">
              <Notes m={m.notes} since={seen} start scene={around} />
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}
