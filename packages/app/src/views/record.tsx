/**
 * One record's page as a case file (VAN-5017): the decision sentence large,
 * then why and what follows, with a side column for what it changes in
 * the standard, its relations as key chips, and who rules it. When it
 * waits on the reader, Accept and Decline with a note sit in a bar at the
 * foot of the page. J opens the next record in its list and K the one
 * before, never while the reader types.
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

function Rail({ l }: { readonly l: RailList }) {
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
          <PersonLine key={p} who={p} />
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

function Changes({ c }: { readonly c: NonNullable<Rec['changes']> }) {
  return (
    <section className="cs-card" aria-labelledby="rl-ch">
      <h2 id="rl-ch">{c.title}</h2>
      {c.said ? (
        <p>
          {c.standard ? (
            <>
              {c.said} <a href={c.standard}>the standard</a>.
            </>
          ) : (
            c.said
          )}
        </p>
      ) : null}
      {c.line ? (
        <>
          <div className={`cs-line${c.line.add ? ' add' : ''}`}>
            <Binding word={c.line.binding} />
            <span>{c.line.text}</span>
          </div>
          <p className="cs-binds">{c.line.binds}</p>
          {c.line.reach ? <p className="cs-binds">{c.line.reach}</p> : null}
        </>
      ) : null}
      {c.work.length ? (
        <>
          <h3>Work it led to</h3>
          {c.work.map((r) => (
            <Rel key={r.href} r={r} />
          ))}
        </>
      ) : null}
    </section>
  );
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
        <div className="cs-body">
          <div className="cs-main">
            <article className="dec-body rec-body cs-paper">
              {m.lead ? <ProseBlock p={m.lead} className="rec-lead cs-lead" /> : null}
              <h2>Context</h2>
              <ProseBlock p={m.context} className="cs-prose" />
              {m.decision ? (
                <>
                  <h2>Decision</h2>
                  <ProseBlock p={m.decision} className="cs-prose" />
                </>
              ) : null}
              <h2>Consequences</h2>
              <ProseBlock p={m.consequences} className="cs-prose" />
              {m.alternatives.length ? (
                <details className="cs-alts">
                  <summary>
                    <Icon name="chevron" size={12} />
                    <b>Alternatives considered</b>
                    <span>{m.alternatives.length} rejected</span>
                  </summary>
                  {m.alternatives.map((a, i) => (
                    <div key={i} className="dec-alt">
                      <h3>{a.option}</h3>
                      <ProseBlock p={a.body} className="cs-prose" />
                    </div>
                  ))}
                </details>
              ) : null}
            </article>
            <section className="rec-around">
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
              <Comments m={m.comments} />
            </section>
          </div>
          <aside className="cs-side" aria-label="About this record">
            {m.changes ? <Changes c={m.changes} /> : null}
            {m.rails.map((l) => (
              <Rail key={l.id} l={l} />
            ))}
            <section className="cs-card" aria-label="Who approves">
              <h2>Who approves</h2>
              <dl className="rec-props">
                {m.props.map(([label, v]) => (
                  <Fragment key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <Prop v={v} />
                    </dd>
                  </Fragment>
                ))}
              </dl>
            </section>
          </aside>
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
              <Ruling refKey={m.ref} forOwner={r.forOwner} />
              <CommentLink />
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
