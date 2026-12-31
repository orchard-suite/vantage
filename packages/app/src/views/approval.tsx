/**
 * One approval that waits on the reader in another system (VAN-5013): who
 * asked, why, its round and approvals, and the acts its system opens to the
 * reader. An act runs the record's own action for them; the Desk opens
 * after. A refusal stays on the form, in the system's own words.
 */
import { PageHeader } from '../kit/marks.tsx';
import { WebLink } from '../kit/web-link.tsx';
import { WriteError } from '../kit/controls.tsx';
import { Fragment, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ApprovalAct } from '../../../hub/src/web/approval-model.ts';
import { CatalogField, catalogInputs } from '../kit/catalog-fields.tsx';
import { Icon } from '../kit/icon.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { Time } from '../kit/time.tsx';
import { WhereChip } from './desk-marks.tsx';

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
    const inputs = catalogInputs(e.currentTarget, a.fields);
    void w.run<{ state?: string; message?: string; link?: string }>('POST', '/api/v1/approvals/act', { key: k, action: a.id, inputs }, (j) => {
      if (j.state === 'failed') w.fail(`${j.message ?? 'That did not go through; try again.'}${j.link ? ` ${j.link}` : ''}`);
      else navigate('/');
    });
  };
  return (
    <form className="ap-act" onSubmit={submit}>
      {a.fields.map((f, j) => (
        <CatalogField key={f.name} f={f} id={`ap-${i}-${j}`} />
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
      <PageHeader
        tile={{ form: 'icon', icon: 'check' }}
        above={
          <>
            {m.where ? <WhereChip where={m.where} /> : null}
            <span className="ref">{m.source}</span>
          </>
        }
        title={m.title}
        {...(m.url
          ? {
              actions: (
                <a className="btn sm" href={m.url} target="_blank" rel="noopener">
                  Open in {m.source}
                  <Icon name="out" size={12} />
                </a>
              ),
            }
          : {})}
      />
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
      {m.reason && m.planned ? <div className="ap-why" dangerouslySetInnerHTML={{ __html: m.reason.html }} /> : null}
      {m.acts.length ? (
        <div className="work-actions ap-acts" aria-label="Decide">
          {m.acts.map((a, i) => (
            <Act key={a.id} k={m.key} a={a} i={i} w={w} source={m.source} />
          ))}
          <WriteError text={w.error} />
          <p className="ap-hint">You act as yourself. {m.source} decides by its own rules.</p>
        </div>
      ) : (
        <p className="none">
          Nothing here is yours to do.
          {m.url ? (
            <>
              {' '}
              Decide it in{' '}
              <WebLink href={m.url}>
                {m.source}
              </WebLink>
              .
            </>
          ) : null}
        </p>
      )}
      {m.reason && !m.planned ? (
        <section className="ap-why" aria-labelledby="ap-why-h">
          <h2 id="ap-why-h">Why it was asked</h2>
          <div className="dec-body" dangerouslySetInnerHTML={{ __html: m.reason.html }} />
        </section>
      ) : null}
    </div>
  );
}
