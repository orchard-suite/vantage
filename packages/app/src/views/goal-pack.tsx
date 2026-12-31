/**
 * A person's pack for one round of a checkpoint (VAN-3161): each goal
 * with its fields, then their own, every one with a button that
 * copies it for the estate's review system. The person changes a drafted
 * field in place and marks the round sent; their manager reads the same
 * page and changes nothing. A weekly check-in lists only the goals that
 * need their owner, each with the one click that says how sure they are.
 */
import { PageHeader } from '../kit/marks.tsx';
import { Alert } from '../kit/alert.tsx';
import { useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { PackFieldModel, PackGoalModel } from '../../../hub/src/web/goal-pack-view.ts';
import { CopyButton, WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useWrite, type Write } from '../lib/write.ts';
import { usePhone } from '../frame/page-bar.ts';
import { ConfidenceForm } from './item-goal-confidence.tsx';

type Pack = ViewOf<'goal-pack'>;

const itemApi = (key: string): string => `/api/v1/items/${encodeURIComponent(key)}`;

/** How a field came to say what it says, in a few words. */
const howText = (f: PackFieldModel, readOnly: boolean): string => (f.how === 'computed' ? 'From the record' : f.how === 'drafted' ? (f.behind ? 'A draft, older than the record' : 'A draft from the record') : f.how === 'written' ? (readOnly ? 'Their words' : 'Your words') : 'Not written yet');

/** One field: its name, how it came to be, its words, a button that copies them, and for its person a way to change them in place. */
function Field({ f, m }: { readonly f: PackFieldModel; readonly m: Pack }) {
  const w = useWrite();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const over = f.max !== undefined && text.trim().length > f.max;
  const save = (e: FormEvent): void => {
    e.preventDefault();
    if (!f.keptOn || over) return;
    void w.run('POST', `${itemApi(f.keptOn)}/checkpoint`, { id: m.checkpoint, round: m.round, fields: { [f.id]: text } }).then((ok) => {
      if (ok) setEditing(false);
    });
  };
  return (
    <div className={`gp-field ${f.how}`}>
      <div className="gp-field-head">
        <span className="gp-name">{f.name}</span>
        <span className="gp-how">{howText(f, m.readOnly)}</span>
        {f.sentAs !== undefined ? <span className="gp-how">Sent as {f.sentAs}</span> : null}
        <span className="gp-acts">
          {f.keptOn && !editing ? (
            <button
              type="button"
              className="btn sm ghost"
              onClick={() => {
                setText(f.text ?? '');
                setEditing(true);
              }}
            >
              {f.text ? 'Change' : 'Write it'}
            </button>
          ) : null}
          {f.text && !editing ? (
            <CopyButton text={f.text} label={`Copy ${f.name}`} className="btn sm ghost">
              <Icon name="copy" size={14} /> Copy
            </CopyButton>
          ) : null}
        </span>
      </div>
      {editing ? (
        <form className="gp-edit" onSubmit={save}>
          <label className="sr-only" htmlFor={`gp-${f.keptOn}-${f.id}`}>
            {f.name}
          </label>
          <textarea className="field gp-text" id={`gp-${f.keptOn}-${f.id}`} value={text} rows={5} autoFocus onChange={(e) => setText(e.target.value)} placeholder={f.ask} />
          <div className="gp-edit-row">
            <span className={over ? 'gp-count over' : 'gp-count'} role="status">
              {f.max !== undefined ? `${text.trim().length} of ${f.max} characters` : `${text.trim().length} characters`}
            </span>
            <button type="button" className="btn sm ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="btn sm" disabled={w.busy || over}>
              Keep
            </button>
          </div>
          <WriteError text={w.error} />
        </form>
      ) : f.text ? (
        <p className="gp-words">{f.text}</p>
      ) : (
        <p className="gl-none">{f.how === 'computed' ? 'Nothing to read yet.' : (f.ask ?? 'Nothing here yet.')}</p>
      )}
    </div>
  );
}

function Goal({ g, m }: { readonly g: PackGoalModel; readonly m: Pack }) {
  return (
    <section className="gp-goal" aria-labelledby={`gp-h-${g.key}`}>
      <header className="gp-goal-head">
        <a className="k" href={g.url}>
          {g.key}
        </a>
        <h2 id={`gp-h-${g.key}`}>{g.title}</h2>
        <span className="pill" title="The space that keeps it">
          {g.where}
        </span>
        {g.weight !== undefined ? (
          <span className="m" title="Its review weight">
            {g.weight}%
          </span>
        ) : null}
        {g.sent ? (
          <span className={g.sent.changed ? 'gp-sent changed' : 'gp-sent'}>
            <Icon name="check" size={14} /> Sent {g.sent.day}
            {g.sent.changed ? ', changed since' : ''}
          </span>
        ) : null}
      </header>
      {g.stale ? (
        <Alert tone="warn" act={<a href={g.url}>Measure it</a>}>{`Look first: ${g.stale}.`}</Alert>
      ) : null}
      {g.unsure ? m.readOnly ? <p className="gl-none">They have not said how sure they are of it this week.</p> : <ConfidenceForm api={itemApi(g.key)} id={`-${g.key}`} /> : null}
      {g.silent ? <p className="gl-none">No draft yet: nothing was noted or measured on it since the last checkpoint.</p> : null}
      {g.fields.map((f) => (
        <Field key={f.id} f={f} m={m} />
      ))}
    </section>
  );
}

/** The one button that sends the round on, for its person. */
function Send({ m, w }: { readonly m: Pack; readonly w: Write }) {
  const ask = m.ask;
  if (!ask?.to) return null;
  return (
    <button type="button" className="btn" disabled={w.busy} onClick={() => void w.run('POST', `${itemApi(ask.key)}/move`, { to: ask.to })}>
      {m.weekly ? 'Mark it done' : 'Mark it sent'}
    </button>
  );
}

/** Where the round stands: when it is due, or that it is done, and what to do in it. */
function RoundWords({ m }: { readonly m: Pack }) {
  const where = m.system ?? 'your review system';
  const ask = m.ask;
  const lead = m.readOnly ? 'You read this as their manager; only they change it.' : m.weekly ? 'Say how sure you are of each goal, and measure a number that is out of date.' : `Copy each field into ${where}, then mark it sent.`;
  return (
    <>
      <b>{ask?.done ? (m.weekly ? 'Done for this week.' : `Sent. ${m.sent} of ${m.goals.length} goals are kept as sent.`) : `Due ${m.due}.`}</b> <span>{ask?.done ? 'The pack keeps every field as it stood.' : lead}</span>
      {ask ? (
        <span className="gp-ask">
          Asked by{' '}
          <a className="link" href={ask.url}>
            {ask.key}
          </a>
          .
        </span>
      ) : null}
    </>
  );
}

export function GoalPackView({ view: m }: { readonly view: Pack }) {
  const w = useWrite();
  const phone = usePhone();
  return (
    <div className="dec-page gp">
      <PageHeader
        {...(phone ? { sub: [<RoundWords key="r" m={m} />] } : { tile: { form: 'icon', icon: 'target' } as const })}
        above={
          <>
            <span className="ref">{m.name} · goals</span>
            <a className="link" href={m.goalsHref}>
              All goals
            </a>
          </>
        }
        title={m.title}
        bar={m.title}
        actions={
          <>
            {m.rounds.map((r) => (
              <a key={r.href} className={r.current ? 'btn sm' : 'btn ghost sm'} href={r.href} aria-current={r.current ? 'page' : undefined}>
                {r.name}
              </a>
            ))}
            {phone ? <Send m={m} w={w} /> : null}
          </>
        }
      />
      {phone ? (
        <WriteError text={w.error} />
      ) : (
        <div className={m.ask?.done ? 'gp-round done' : 'gp-round'}>
          <div className="gp-round-text">
            <RoundWords m={m} />
            <WriteError text={w.error} />
          </div>
          <Send m={m} w={w} />
        </div>
      )}
      {m.goals.map((g) => (
        <Goal key={g.key} g={g} m={m} />
      ))}
      {m.own.length ? (
        <section className="gp-goal" aria-labelledby="gp-own">
          <header className="gp-goal-head">
            <h2 id="gp-own">For the whole review</h2>
          </header>
          {m.own.map((f) => (
            <Field key={f.id} f={f} m={m} />
          ))}
        </section>
      ) : null}
      {!m.goals.length && !m.quiet && !m.closed ? <p className="gl-none">No goals for this round yet.</p> : null}
      {m.quiet ? (
        <p className="gl-none">
          {m.goals.length ? `${m.quiet} more ${m.quiet === 1 ? 'goal needs' : 'goals need'} nothing this week.` : `Nothing needs ${m.readOnly ? 'them' : 'you'} this week: ${m.quiet === 1 ? 'the one goal is' : `all ${m.quiet} goals are`} up to date.`}
        </p>
      ) : null}
      {m.closed ? <p className="gl-none">{m.closed} more you may not open.</p> : null}
    </div>
  );
}
