/**
 * One record's page (VAN-5017, VAN-5044): what it decides in a sentence,
 * the rule it adds, and the work it owes with each item's state; beside
 * that, a small picture of how it connects and who rules it. Then the
 * text, with its contents beside it. When it waits on the reader, Accept
 * and Decline with a note sit in a bar at the foot of the page. J opens
 * the next record in its list and K the one before, never while the
 * reader types.
 */
import { Fragment, useEffect } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DiffLine, PropValue, RailList, RailRow } from '../../../hub/src/web/record-view.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader, PersonLine, Ring, Seal } from '../kit/marks.tsx';
import { CopyButton } from '../kit/controls.tsx';
import { Time } from '../kit/time.tsx';
import { Binding, Comments, Ruling } from '../kit/record.tsx';
import { navigate } from '../lib/router.ts';
import { typing } from '../lib/keys.ts';
import { ProseBlock } from './desk-marks.tsx';
import { RecordMap } from './record-map.tsx';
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
        {v.people.map((p) => (
          <PersonLine key={p} who={toWho(p)} />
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

const Diff = ({ lines }: { readonly lines: readonly DiffLine[] }) => (
  <pre className="rec-rev" aria-label="What the revision changes">
    {lines.map((l, i) =>
      'add' in l ? (
        <span key={i} className="add">
          {l.add}
        </span>
      ) : 'del' in l ? (
        <span key={i} className="del">
          {l.del}
        </span>
      ) : (
        `${l.same}\n`
      ),
    )}
  </pre>
);

const CommentLink = () => (
  <a className="btn sm" href="#comments">
    <Icon name="chat" size={14} />
    Comment
  </a>
);

function Banner({ m }: { readonly m: Rec }) {
  const b = m.banner;
  if (!b) return null;
  if ('superseded' in b)
    return (
      <div className="banner warn">
        <Icon name="error" />
        <span>
          Superseded by <KeyChip k={b.superseded.ref} href={b.superseded.href} /> <a href={b.superseded.href}>{b.superseded.title}</a>. This record keeps the reasons it had.
        </span>
      </div>
    );
  return (
    <div className="banner">
      <span>{b.text}</span>
      {b.diff ? <Diff lines={b.diff} /> : null}
    </div>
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
            <Binding word={c.line.binding} />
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

/** The sections of the text, as the contents beside it name them. */
function sectionsOf(m: Rec): { readonly id: string; readonly title: string }[] {
  return [
    { id: 'rc-context', title: 'Context' },
    ...(m.decision || m.said ? [{ id: 'rc-decision', title: 'Decision' }] : []),
    ...(m.challenges ? [{ id: 'rc-challenges', title: 'Challenges' }] : []),
    ...(m.design ? [{ id: 'rc-design', title: 'Design' }] : []),
    { id: 'rc-consequences', title: 'Consequences' },
    ...(m.alternatives.length ? [{ id: 'rc-alternatives', title: 'Alternatives' }] : []),
    { id: 'rc-cited', title: 'Cited by' },
    { id: 'rc-history', title: 'History' },
    { id: 'comments', title: 'Comments' },
  ];
}

export function RecordView({ view: m }: { readonly view: Rec }) {
  const steps = m.steps;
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
  const r = m.ruling;
  const cited = m.rails.find((l) => l.id === 'rl-by');
  return (
    <>
      {steps ? (
        <p className="rc-steps">
          {steps.at} of {steps.total} in this list
          <span className="rc-keys">
            <kbd>J</kbd> <kbd>K</kbd> next and previous
          </span>
        </p>
      ) : null}
      <div className={`case rec-case${r ? ' has-acts' : ''}`}>
        <PageHeader tile={{ form: 'record', seal: m.status }} title={m.title} sub={[<KeyChip key="k" k={m.ref} href={m.href} />, <span key="p" className={`pill${m.pill.tone ? ` ${m.pill.tone}` : ''}`}>{m.pill.text}</span>, m.category, m.day, m.rulers]} />
        <Banner m={m} />
        <div className="rc-sum">
          <Says m={m} />
          <div className="rc-conn">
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
          </div>
        </div>
        <div className="rc-body">
          <nav className="rc-toc" aria-label="Contents">
            {sectionsOf(m).map((x) => (
              <a key={x.id} href={`#${x.id}`}>
                {x.title}
              </a>
            ))}
          </nav>
          <article className="dec-body rec-body rc-text">
            <section id="rc-context">
              <h2>Context</h2>
              <ProseBlock p={m.context} className="cs-prose" />
            </section>
            {m.decision || m.said ? (
              <section id="rc-decision">
                <h2>
                  Decision <span>what its person decided; it alone binds</span>
                </h2>
                {m.decision ? <ProseBlock p={m.decision} className="cs-prose" /> : null}
                {m.said ? (
                  <div className="dec-alt">
                    <span className="caps">What its person said</span>
                    {m.said.map((s, i) => (
                      <p key={i}>{s}</p>
                    ))}
                  </div>
                ) : null}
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
                        <Time at={h.at}>{h.when}</Time> {h.who}: {h.what} <span className="caps">{h.surface}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p className="none">No revisions kept.</p>
              )}
            </section>
            <section className="rec-around">
              <Comments m={m.comments} />
            </section>
          </article>
        </div>
        {r ? (
          <div className="work-actions dec-rule cs-acts" aria-label={`Rule on ${m.ref}`}>
            <p>
              {r.bold ? <b>{r.bold}</b> : null}
              {r.bold && r.what ? ' ' : ''}
              {r.what}
            </p>
            {r.diff ? <Diff lines={r.diff} /> : null}
            <div className="cs-btns">
              <Ruling refKey={m.ref} forOwner={r.forOwner} suggested={r.suggested} />
              <CommentLink />
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
