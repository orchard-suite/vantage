/**
 * One agent as a member (VAN-5017): what it holds, its runs newest first,
 * each folded to one line, its spend this week, and the standing
 * delegations people gave it. Stop all stops every run it works.
 */
import { usePhone } from '../frame/page-bar.ts';
import { useState } from 'react';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import { money, runHref, runStatus, shortWhen } from '../../../hub/src/floor/words.ts';
import { tookText } from '../../../hub/src/tracking/took.ts';
import type { DelegationCard } from '../../../hub/src/web/agents-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader, PersonLine } from '../kit/marks.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { FloorCard } from './floor-card.tsx';
import { useEnd } from './agents.tsx';
import { StatusDot } from './floor.tsx';

const STATUS_WORDS = { working: 'working now', stopped: 'stopped before it finished', idle: 'idle' } as const;

/** A run folded to one line: how it stands, its item, when, how long, and its cost. */
function RunLine({ r, reader }: { readonly r: FloorRun; readonly reader: string }) {
  const st = runStatus(r, reader);
  const took = tookText(Math.max(0, (r.state === 'working' ? Date.now() : Date.parse(r.heard)) - Date.parse(r.started)));
  return (
    <li className="ag-run">
      <span className={`ag-run-st ${st.tone}`}>{st.text}</span>
      <span className="ag-run-on">
        {r.item ? (
          <>
            <KeyChip k={r.item.key} href={`/w/${encodeURIComponent(r.item.workspace)}/work/${encodeURIComponent(r.item.key)}`} />
            <span>{r.item.title}</span>
          </>
        ) : (
          <span>{r.name}</span>
        )}
        {r.items > 1 ? <small>{`and ${r.items - 1} more`}</small> : null}
      </span>
      <span className="ag-run-w">{shortWhen(r.started)}</span>
      <span className="ag-run-w">{took}</span>
      <span className="ag-num">{r.spend ? money(r.spend.amount, r.spend.currency) : ''}</span>
      <a className="btn sm" href={runHref(r.id)} aria-label="See its work">
        <Icon name="open" size={14} />
      </a>
    </li>
  );
}

const Acts = ({ title, acts, tone }: { readonly title: string; readonly acts: readonly string[]; readonly tone: string }) =>
  acts.length ? (
    <>
      <h4>{title}</h4>
      <div className="ag-acts">
        {acts.map((a) => (
          <span key={a} className={`ag-act ${tone}`}>
            {a}
          </span>
        ))}
      </div>
    </>
  ) : null;

/** One standing delegation: what it covers, from whom, until when, and how each act stands. */
export function Delegation({ d }: { readonly d: DelegationCard }) {
  return (
    <article className={`ag-dg${d.state === 'in force' ? '' : ' ended'}`}>
      <p>
        {d.over.kind === 'scope' ? (
          <b>{d.over.name}</b>
        ) : (
          <>
            the kind <KeyChip k={d.over.address} /> {d.over.name}
          </>
        )}
        {`, from ${d.grantedBy} on ${d.grantedOn}, until ${d.ends} `}
        {d.state === 'in force' ? null : <span className="pill warn">{d.state === 'revoked' ? 'Revoked' : 'Ended'}</span>}
      </p>
      <Acts title="Without asking" acts={d.alone} tone="alone" />
      <Acts title="Asks first" acts={d.ask} tone="ask" />
      <Acts title="Never" acts={d.never} tone="never" />
      {d.edit ? (
        <a className="btn sm" href={d.edit}>
          <Icon name="sliders" size={14} />
          Edit
        </a>
      ) : null}
    </article>
  );
}

/** The end of an agent, on its own page: what it stops, then the press that does it. */
function End({ id, text }: { readonly id: string; readonly text: string }) {
  const end = useEnd(id, () => window.location.assign('/settings/agents'));
  return (
    <div className="ag-end">
      {end.button}
      {end.sure ? <p className="fl-note">{end.error ?? text}</p> : null}
    </div>
  );
}

export function AgentView({ view: m }: { readonly view: ViewOf<'agent'> }) {
  const { refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One stop per run; the page reads again once every stop has answered.
  const stopAll = (): void => {
    setBusy(true);
    void Promise.allSettled(m.stopAll.map((id) => send('POST', `/api/v1/runs/${encodeURIComponent(id)}/stop`))).then(async (all) => {
      const failed = all.find((x): x is PromiseRejectedResult => x.status === 'rejected');
      setError(failed ? String((failed.reason as Error).message) : null);
      await refresh();
      setBusy(false);
    });
  };
  const holds = m.working.length + m.handed.length;
  const actions = (
    <>
      <span className="ag-st">
        <StatusDot s={m.status} />
        {STATUS_WORDS[m.status]}
      </span>
      {m.stopAll.length ? (
        <button className="btn" type="button" disabled={busy} onClick={stopAll}>
          <Icon name="stop" size={14} />
          Stop all runs
        </button>
      ) : null}
    </>
  );
  const phone = usePhone();
  return (
    <div className="fl-page ag-page ag-one">
      <PageHeader title={m.name} bar {...(phone ? { sub: m.sub, actions } : {})} />
      <WriteError text={error} />
      <div className="ag-cols">
        <div className="ag-main">
          <section aria-labelledby="ag-holds">
            <h2 className="fl-h" id="ag-holds">
              Holds now <span>{`${holds} item${holds === 1 ? '' : 's'}`}</span>
              {phone ? null : (
                <span className="ag-top">
                  <span className="ag-sub">{m.sub.map((s, i) => <span key={i}>{s}</span>)}</span>
                  {actions}
                </span>
              )}
            </h2>
            {holds ? (
              <>
                {m.working.length ? (
                  <div className="fcards">
                    {m.working.map((r) => (
                      <FloorCard key={r.id} r={r} reader={m.reader} bare />
                    ))}
                  </div>
                ) : null}
                {m.handed.length ? (
                  <ul className="ag-handed">
                    {m.handed.map((h) => (
                      <li key={h.key}>
                        <KeyChip k={h.key} />
                        <span>{h.title}</span>
                        <small>handed to it, starts next time it works</small>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <p className="fl-note">It holds nothing now.</p>
            )}
          </section>
          <section aria-labelledby="ag-runs">
            <h2 className="fl-h" id="ag-runs">
              Work <span>{`${m.runs.length}, the last 30 days`}</span>
            </h2>
            {m.runs.length ? (
              <ol className="ag-runs">
                {m.runs.map((r) => (
                  <RunLine key={r.id} r={r} reader={m.reader} />
                ))}
              </ol>
            ) : (
              <p className="fl-note">Nothing it did in the last 30 days touched anything you can see.</p>
            )}
          </section>
        </div>
        <aside className="ag-side">
          <section aria-labelledby="ag-spend">
            <h2 className="fl-h" id="ag-spend">
              Spend this week
            </h2>
            {m.week ? (
              <>
                <div className="ag-bars" role="img" aria-label={m.week.label}>
                  {m.week.bars.map((b, i) => (
                    <div key={i} className={`ag-bar${i === m.week!.bars.length - 1 ? ' today' : ''}`}>
                      <small>{b.amount}</small>
                      <i style={{ height: b.height }} />
                      <span>{b.day}</span>
                    </div>
                  ))}
                </div>
                <p className="fl-note">{m.week.note}</p>
              </>
            ) : (
              <p className="fl-note">No work this week named a cost.</p>
            )}
          </section>
          <section aria-labelledby="ag-dg">
            <h2 className="fl-h" id="ag-dg">
              What it may do without asking <span>{`${m.active} active`}</span>
            </h2>
            {m.delegations.length ? m.delegations.map((d) => <Delegation key={d.number} d={d} />) : <p className="fl-note">It asks before every action.</p>}
            {m.give ? (
              <a className="btn sm" href={m.give}>
                <Icon name="plus" size={14} />
                Let it work alone
              </a>
            ) : null}
          </section>
          <section aria-labelledby="ag-idh">
            <h2 className="fl-h" id="ag-idh">
              Identity
            </h2>
            <dl className="ag-id">
              <dt>Kind</dt>
              <dd>{m.identity.client}</dd>
              <dt>Acts for</dt>
              <dd>
                <PersonLine who={m.identity.person} />
              </dd>
              <dt>Runs on</dt>
              <dd>{m.identity.host}</dd>
              <dt>Member since</dt>
              <dd>{m.identity.since}</dd>
              <dt>Last called</dt>
              <dd>{m.identity.lastCalled}</dd>
            </dl>
            {m.end ? <End id={m.id} text={m.end} /> : null}
          </section>
        </aside>
      </div>
    </div>
  );
}
