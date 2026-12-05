/**
 * One approval that waits on the reader in another system (VAN-5013): who
 * asked, why, its round and approvals, and the acts its system opens to the
 * reader. An act runs the record's own action for them; the Desk opens
 * after. A refusal stays on the form, in the system's own words.
 */
import { Fragment, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ApprovalAct, ApprovalField } from '../../../hub/src/web/approval-model.ts';
import { Icon } from '../kit/icon.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { Time } from '../kit/time.tsx';

type Inputs = Record<string, string | boolean>;

function Field({ f, id }: { readonly f: ApprovalField; readonly id: string }) {
  if (f.type === 'check')
    return (
      <label className="ap-in ap-check" htmlFor={id}>
        <input type="checkbox" id={id} name={f.name} />
        <span>{f.label}</span>
      </label>
    );
  return (
    <label className="ap-in" htmlFor={id}>
      <span>{f.label}</span>
      {f.type === 'line' ? (
        <input className="field" id={id} name={f.name} maxLength={500} required={f.required} />
      ) : f.type === 'text' ? (
        <textarea className="field" id={id} name={f.name} rows={2} maxLength={2000} required={f.required} />
      ) : (
        <select className="field" id={id} name={f.name} required={f.required}>
          {f.required ? null : <option value="" />}
          {(f.values ?? []).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      )}
    </label>
  );
}

/** What a form holds: a switch as true or false, and every other field that is not empty. */
function inputsOf(form: HTMLFormElement, fields: readonly ApprovalField[]): Inputs {
  const out: Inputs = {};
  for (const f of fields) {
    const el = form.elements.namedItem(f.name);
    if (el instanceof HTMLInputElement && f.type === 'check') out[f.name] = el.checked;
    else if (el && 'value' in el && typeof el.value === 'string' && el.value !== '') out[f.name] = el.value;
  }
  return out;
}

function Act({ k, a, i, w, source }: { readonly k: string; readonly a: ApprovalAct; readonly i: number; readonly w: Write; readonly source: string }) {
  if ('out' in a)
    return (
      <a className="btn sm" href={a.out} target="_blank" rel="noopener">
        {a.title} in {source}
        <Icon name="out" size={12} />
      </a>
    );
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const inputs = inputsOf(e.currentTarget, a.fields);
    void w.run<{ state?: string; message?: string; link?: string }>('POST', '/api/v1/approvals/act', { key: k, action: a.id, inputs }, (j) => {
      if (j.state === 'failed') w.fail(`${j.message ?? 'That did not go through; try again.'}${j.link ? ` ${j.link}` : ''}`);
      else navigate('/');
    });
  };
  return (
    <form className="ap-act" onSubmit={submit}>
      {a.fields.map((f, j) => (
        <Field key={f.name} f={f} id={`ap-${i}-${j}`} />
      ))}
      <button className={a.primary ? 'btn sm primary' : 'btn sm'} disabled={w.busy} {...(a.hint ? { title: a.hint } : {})}>
        {a.title}
      </button>
    </form>
  );
}

export function ApprovalView({ view }: { readonly view: ViewOf<'approval'> }) {
  const m = view.approval;
  const w = useWrite();
  if (!m.found)
    return (
      <div className="pane ap-page">
        <p className="none-here">
          <b>This no longer waits on you.</b> Someone decided it, it was withdrawn, or it is not yours to decide.
        </p>
      </div>
    );
  return (
    <div className="pane ap-page">
      <header className="ap-head">
        <span className="ref">{m.source}</span>
        <h1>{m.title}</h1>
        {m.url ? (
          <a className="ap-out" href={m.url} target="_blank" rel="noopener">
            Open in {m.source}
            <Icon name="out" size={12} />
          </a>
        ) : null}
      </header>
      {m.facts.length || m.asked ? (
        <dl className="ap-facts">
          {m.facts.map(([term, value]) => (
            <Fragment key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </Fragment>
          ))}
          {m.asked ? (
            <>
              <dt>Asked</dt>
              <dd>
                <Time at={m.asked.at}>{m.asked.text}</Time>
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
      {m.acts.length ? (
        <div className="work-actions ap-acts" aria-label="Decide">
          {m.acts.map((a, i) => (
            <Act key={a.id} k={m.key} a={a} i={i} w={w} source={m.source} />
          ))}
          {w.error ? (
            <p className="work-error" role="alert">
              {w.error}
            </p>
          ) : null}
          <p className="ap-hint">You act as yourself. {m.source} decides by its own rules.</p>
        </div>
      ) : (
        <p className="none">
          Nothing here is yours to run on it.
          {m.url ? (
            <>
              {' '}
              Decide it in{' '}
              <a href={m.url} target="_blank" rel="noopener">
                {m.source}
              </a>
              .
            </>
          ) : null}
        </p>
      )}
      {m.reason ? (
        <section className="ap-why" aria-labelledby="ap-why-h">
          <h2 id="ap-why-h">Why it was asked</h2>
          <div className="dec-body" dangerouslySetInnerHTML={{ __html: m.reason.html }} />
        </section>
      ) : null}
    </div>
  );
}
