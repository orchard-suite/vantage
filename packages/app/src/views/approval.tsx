/**
 * One approval that waits on the reader in another system (VAN-5013): who
 * asked, why, its round and approvals, and the acts its system opens to the
 * reader. One that carries a plan leads with it: one line says who asked,
 * one why, and one has Sprout explain it, and what it changes follows. An act runs the record's own action for them; the Desk opens
 * after. A refusal stays on the form, in the system's own words.
 */
import { PageHeader } from '../kit/marks.tsx';
import { WebLink } from '../kit/web-link.tsx';
import { WriteError } from '../kit/controls.tsx';
import { Fragment, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ApprovalAct } from '../../../hub/src/web/approval-model.ts';
import { CatalogField, catalogInputs } from '../kit/catalog-fields.tsx';
import { Icon } from '../kit/icon.tsx';
import { navigate } from '../lib/router.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { Time } from '../kit/time.tsx';
import { WhereChip } from './desk-marks.tsx';
import type { WhyAsked, WorkBehind, WorkLink } from '../../../hub/src/web/approval-work.ts';
import type { ApprovalText, ApprovalWords } from '../../../hub/src/desk/summary-shape.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { dock } from '../frame/dock-store.ts';
import { get, send } from '../lib/api.ts';
import { useFrame } from '../lib/frame.ts';
import { SaidWords, SproutWords } from './sprout-words.tsx';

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

const Named = ({ to }: { readonly to: WorkLink }) => (to.url ? <a href={to.url}>{to.text}</a> : <>{to.text}</>);

/** Where one piece of work stands, what it is part of, and what decided it. */
function Behind({ w, name }: { readonly w: WorkBehind; /** Named when the line above names another. */ readonly name: boolean }) {
  return (
    <>
      {name ? (
        <>
          <dt>Also for</dt>
          <dd>
            <Named to={w} />
          </dd>
        </>
      ) : null}
      {w.state ? (
        <>
          <dt>State</dt>
          <dd>{w.state}</dd>
        </>
      ) : null}
      {w.partOf ? (
        <>
          <dt>Part of</dt>
          <dd>
            <Named to={w.partOf} />
          </dd>
        </>
      ) : null}
      {w.decidedIn?.length ? (
        <>
          <dt>Decided in</dt>
          <dd>
            {w.decidedIn.map((d, i) => (
              <Fragment key={d.text}>
                {i ? ', ' : null}
                <Named to={d} />
              </Fragment>
            ))}
          </dd>
        </>
      ) : null}
    </>
  );
}

/** Why it was asked, in one line: the reason and the work it is for. It opens on where that work stands. */
function WhyLine({ asks }: { readonly asks: WhyAsked }) {
  const [open, setOpen] = useState(false);
  const [first, ...rest] = asks.work;
  const more = rest.length > 0 || first?.state !== undefined;
  return (
    <div className={open ? 'wy open' : 'wy'}>
      <div className="wy-l">
        <Icon name="flag" size={18} className="wy-i" />
        <span className="wy-w">
          <i>Why</i>
          {asks.why ?? 'Nobody wrote down why'}
        </span>
        {first ? first.url ? <a href={first.url}>{first.text}</a> : <small>{first.text}</small> : <span className="wy-none">No work named</span>}
        {rest.length ? <small>and {rest.length} more</small> : null}
        {more ? (
          <button type="button" className="wy-b" aria-expanded={open} aria-controls="why-in" aria-label="Where the work behind it stands" onClick={() => setOpen(!open)}>
            <i className="fo-caret" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {open ? (
        <dl id="why-in">
          {asks.work.map((w, i) => (
            <Behind key={w.text} w={w} name={i > 0} />
          ))}
        </dl>
      ) : null}
    </div>
  );
}

type Found = Extract<ViewOf<'approval'>['approval'], { found: true }>;

/** What the reader's question starts from: this approval, by its name and its page. */
const askAbout = (m: Found): string => `About the approval "${m.title}" in ${m.source}${m.url ? ` (${m.url})` : ''}: `;

/** Explain with Sprout: the story of the change, and what a yes and a no each lead to. */
function Explain({ m }: { readonly m: Found }) {
  const { sprout } = useFrame();
  if (!sprout.writes) return null;
  const at = '/api/v1/approvals/explain';
  return (
    <SproutWords<ApprovalText>
      key={m.key}
      id="explain-in"
      moves={m}
      asks={{ look: () => send<ApprovalWords>('POST', at, { key: m.key, press: false }), press: () => send<ApprovalWords>('POST', at, { key: m.key }), again: (ask) => get<ApprovalWords>(`${at}/${encodeURIComponent(ask)}`) }}
      line={{ shut: 'Explain with Sprout', writing: 'Explaining', said: 'Explained by Sprout', reading: 'Sprout is reading the plan and the work behind it' }}
      moved="The work behind this changed since Sprout wrote it."
      after="The changes below are what runs."
      {...(sprout.configured ? { more: () => dock.ask(undefined, askAbout(m)) } : {})}
    >
      {(said) => (
        <>
          <p className="sz-lead">
            <SaidWords said={said.lead} />
          </p>
          <p className="sz-pick">
            <SaidWords said={said.pick} />
          </p>
        </>
      )}
    </SproutWords>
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
            <span className="ref">
              {m.source}
              {m.asks ? (
                <>
                  {' · asked '}
                  {m.asked ? <Time at={m.asked.at}>{m.asked.text}</Time> : null}
                  {m.asks.asker ? ` by ${m.asks.asker}` : ''}
                </>
              ) : null}
            </span>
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
      {m.asks ? (
        <section className="sz" aria-label="Why it was asked">
          <WhyLine asks={m.asks} />
          <Explain m={m} />
        </section>
      ) : m.facts.length || m.asked ? (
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
