/**
 * One exception to a standard (VAN-3020): the line it departs from, why,
 * its safeguard, and when it ends; beside it its term, its facts, and what
 * happened to it. Its steward renews it to a later last day or ends it now,
 * each a write of the exception's text, as an agent's would be.
 */
import { useState, type FormEvent } from 'react';
import type { ExceptionProp } from '../../../hub/src/web/exception-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, Nobody, PageHeader, PersonLine } from '../kit/marks.tsx';
import { LineRow } from '../kit/standard.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { ProseBlock } from './desk-marks.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

type Exception = ViewOf<'exception'>;
type Acts = NonNullable<Exception['acts']>;

/** The exception's text with a new last day: its `ends:` line changed, or one added at the top of its front matter. */
export function renewed(text: string, day: string): string {
  return /^ends:/m.test(text) ? text.replace(/^ends:.*$/m, `ends: ${day}`) : text.replace(/^---\n/, `---\nends: ${day}\n`);
}

/** The exception's text revoked. */
export const revoked = (text: string): string => text.replace(/^state:.*$/m, 'state: revoked');

interface WriteAnswer {
  readonly results?: readonly { readonly status: string; readonly message?: string }[];
}

function ExceptionActs({ a }: { readonly a: Acts }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [day, setDay] = useState('');
  const send = (text: string): void => {
    void w.run<WriteAnswer>('POST', '/api/v1/text/write', { writes: [{ address: `exceptions/${a.number}`, text, base: a.version }] }, async (j) => {
      const r = j.results?.[0];
      if (r && r.status !== 'saved' && r.status !== 'unchanged') throw new Error(r.message ?? 'That did not land; try again.');
      await refresh();
    });
  };
  const renew = (e: FormEvent): void => {
    e.preventDefault();
    send(renewed(a.text, day));
  };
  const end = (e: FormEvent): void => {
    e.preventDefault();
    send(revoked(a.text));
  };
  return (
    <div className="ex-acts">
      <details className="ex-renew">
        <summary className="btn primary sm">
          <Icon name="clock" size={14} />
          Renew
        </summary>
        <form onSubmit={renew}>
          <label htmlFor="ex-until">New last day</label>
          <input className="field" id="ex-until" name="ends" type="date" min={a.min} required value={day} onChange={(e) => setDay(e.target.value)} />
          <button className="btn sm primary" disabled={w.busy}>
            Renew it
          </button>
        </form>
      </details>
      {a.inForce ? (
        <details className="ex-end">
          <summary className="btn sm">
            <Icon name="close" size={14} />
            End now
          </summary>
          <form onSubmit={end}>
            <p>The rule applies again right away. This cannot be undone. You would need to ask for a new exception.</p>
            <button className="btn sm" disabled={w.busy}>
              End it now
            </button>
          </form>
        </details>
      ) : null}
      <WriteError text={w.error} />
    </div>
  );
}

function Prop({ p }: { readonly p: ExceptionProp }) {
  let value;
  if ('person' in p) value = p.person ? <PersonLine who={toWho(p.person)} /> : <Nobody />;
  else if ('key' in p)
    value = (
      <>
        <KeyChip k={p.key.ref} {...(p.key.href ? { href: p.key.href } : {})} />
        {p.note ? <span>{p.note}</span> : null}
      </>
    );
  else if ('keys' in p)
    value = p.keys.map((k, i) => (
      <span key={k}>
        {i ? ' ' : null}
        <KeyChip k={k} />
      </span>
    ));
  else if ('codes' in p)
    value = p.codes.map((c, i) => (
      <span key={c.code}>
        {i ? ' ' : null}
        <code>{c.code}</code>
        {c.stale ? (
          <>
            {' '}
            <span className="pill bad">No longer checks the line</span>
          </>
        ) : null}
      </span>
    ));
  else value = p.text;
  return (
    <>
      <dt>{p.label}</dt>
      <dd>{value}</dd>
    </>
  );
}

function Term({ t }: { readonly t: Exception['term'] }) {
  if ('none' in t) return <p className="ex-none">{t.none}</p>;
  return (
    <div className="ex-term">
      <div className="ex-track" role="img" aria-label={t.label}>
        <i style={{ width: `${t.pct}%` }} />
      </div>
      <div className="ex-ends">
        <span>{t.from}</span>
        <span>{t.to}</span>
      </div>
      <p>{t.note}</p>
    </div>
  );
}

export function ExceptionView({ view: m }: { readonly view: Exception }) {
  const sub = [<span className={`pill${m.state.tone ? ` ${m.state.tone}` : ''}`}>{m.state.text}</span>, ...m.sub];
  return (
    <div className="exception">
      <PageHeader tile={{ form: 'exception' }} title={m.title} sub={sub} />
      <div className="ex-body">
        <div className="ex-main">
          <section aria-labelledby="ex-l">
            <h2 id="ex-l">Exception to</h2>
            {m.line ? (
              <LineRow l={m.line} tag="div" className="ex-line" />
            ) : (
              <p>
                <KeyChip k={m.key.ref} {...(m.key.href ? { href: m.key.href } : {})} />
              </p>
            )}
          </section>
          <section aria-labelledby="ex-w">
            <h2 id="ex-w">Why</h2>
            {m.why ? <ProseBlock p={m.why} className="ex-why" /> : <p>{m.withheld}</p>}
          </section>
          {m.safeguard !== undefined ? (
            <section aria-labelledby="ex-g">
              <h2 id="ex-g">Safeguard</h2>
              <p>{m.safeguard}</p>
            </section>
          ) : null}
          {m.ends ? (
            <section aria-labelledby="ex-e">
              <h2 id="ex-e">When it ends</h2>
              <p>
                On <b>{m.ends.day}</b> it ends{m.ends.rest}. The area lead can renew it before then.
              </p>
            </section>
          ) : null}
          {m.acts ? <ExceptionActs a={m.acts} /> : null}
        </div>
        <aside className="ex-side" aria-label="About this exception">
          <section>
            <h2>Term</h2>
            <Term t={m.term} />
          </section>
          <dl className="ex-props">
            {m.props.map((p) => (
              <Prop key={p.label} p={p} />
            ))}
          </dl>
          <section>
            <h2>Activity</h2>
            <ol className="ex-feed">
              {m.activity.map((a, i) => (
                <li key={i}>
                  {a.who === undefined ? null : a.who ? <PersonLine who={toWho(a.who)} /> : <Nobody />}
                  <span>{a.text}</span>
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
