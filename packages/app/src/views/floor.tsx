/**
 * Agents (VAN-5017, VAN-5044 point 5): one sentence of how many agents work
 * now, how many runs stopped, and how many ran today; each run at work as
 * its Floor card, with Steer and Stop; every run of the day on one
 * timeline; the runs that stopped before they finished, each with its last
 * act, Restart, and its notes; and the reader's delivered jobs. Beside it,
 * every agent as a member, in a list the reader narrows by owner and
 * status.
 */
import { useState, type ReactNode } from 'react';
import type { AgentStatus } from '../../../hub/src/web/agents-page.ts';
import type { StoppedRow, DeliveredRow } from '../../../hub/src/web/floor-page.ts';
import type { DayLine } from '../../../hub/src/web/floor-day.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Segmented } from '../kit/controls.tsx';
import { AgentFace, KeyChip, PageHeader, PersonLine } from '../kit/marks.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { FloorCard } from './floor-card.tsx';

/** A row of filters under its label. */
export const FilterRow = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="fl-fl">
    <span>{label}</span>
    {children}
  </div>
);

const pct = (n: number): string => `${(n * 100).toFixed(2)}%`;

/** The day's runs, one lane each, from its start to the last time it was heard; a stopped run's tail runs to when its claim ended. */
function Day({ d }: { readonly d: DayLine }) {
  const grid = d.ticks.map((t) => <i key={t.at} className="fl-gl" style={{ left: pct(t.at) }} />);
  return (
    <div className="fl-day">
      <div className="fl-axis" aria-hidden="true">
        <span />
        <div className="fl-ticks">
          {d.ticks.map((t) => (
            <span key={t.at} style={{ left: pct(t.at) }}>
              {t.label}
            </span>
          ))}
        </div>
      </div>
      <ol className="fl-lanes">
        {d.rows.map((r) => (
          <li key={r.id} className="fl-lane" title={r.words}>
            <a className="fl-ln" href={r.href}>
              {r.key ? <span className="key">{r.key}</span> : null}
              <span>{r.title}</span>
            </a>
            <div className="fl-tr" role="img" aria-label={r.words}>
              {grid}
              <i className={`fl-bar ${r.state}`} style={{ left: pct(r.from), width: pct(Math.max(0, r.to - r.from)) }} />
              {r.tail !== undefined ? <i className="fl-tail" style={{ left: pct(r.to), width: pct(r.tail - r.to) }} /> : null}
              <i className="fl-now" />
            </div>
          </li>
        ))}
      </ol>
      <p className="fl-keyrow" aria-hidden="true">
        <span>
          <i className="fl-bar working" />
          working
        </span>
        <span>
          <i className="fl-bar finished" />
          finished
        </span>
        <span>
          <i className="fl-bar stopped" />
          stopped
        </span>
        <span>
          <i className="fl-tail" />
          quiet until it let go of the item
        </span>
      </p>
    </div>
  );
}

/** Starts a stopped run's work again, then the page reads again. */
function RestartButton({ r }: { readonly r: NonNullable<StoppedRow['restart']> }) {
  const { refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const go = (): void => {
    setBusy(true);
    send(r.method, r.url, r.body, { 'idempotency-key': crypto.randomUUID() })
      .then(() => refresh())
      .catch((e: unknown) => setSaid(e instanceof Error ? e.message : 'It did not restart.'))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button type="button" className="btn sm" disabled={busy} title={r.title} onClick={go}>
        Restart where it stopped
      </button>
      {said ? (
        <span className="fl-say" role="status">
          {said}
        </span>
      ) : null}
    </>
  );
}

function Stopped({ r }: { readonly r: StoppedRow }) {
  return (
    <li className="fl-st">
      <AgentFace label={r.agent} size="sm" />
      <span className="fl-st-t">
        {r.key ? <KeyChip k={r.key} {...(r.itemHref ? { href: r.itemHref } : {})} /> : null} {r.title}
      </span>
      <span className="fl-when">heard {r.heard}</span>
      {r.last ? <span className="fl-st-l">Last: {r.last}</span> : null}
      <span className="fl-st-a">
        {r.restart ? <RestartButton r={r.restart} /> : null}
        <a className="btn ghost sm" href={r.notes}>
          Read its notes
        </a>
      </span>
    </li>
  );
}

function Delivered({ r }: { readonly r: DeliveredRow }) {
  return (
    <li className="fl-dl">
      <a href={r.href}>
        <b>{r.who}</b> {r.state === 'failed' ? <span className="bad">{r.text}</span> : r.text}
      </a>
      <span className="fl-when">{r.when}</span>
    </li>
  );
}

export function FloorView({ view: m }: { readonly view: ViewOf<'floor'> }) {
  return (
    <div className="fl-page">
      <header className="fl-head">
        <h1 className="fl-line">{m.head.map((p, i) => (p.href ? <a key={i} href={p.href}>{p.text}</a> : <span key={i}>{p.text}</span>))}</h1>
        <div className="fl-filters">
          <FilterRow label="Owner">
            <Segmented label="Whose agents" options={m.owners} />
          </FilterRow>
          {m.programs.length ? (
            <FilterRow label="Program">
              <Segmented label="Program" options={m.programs} />
            </FilterRow>
          ) : null}
        </div>
      </header>
      {m.narrowed ? (
        <p className="fl-note">
          {`Only agents working in ${m.narrowed.name}. `}
          <a href={m.narrowed.every}>Every space</a>
        </p>
      ) : null}
      {m.working.length ? (
        <section className="fl-sec" aria-label="At work now">
          <div className="fcards">
            {m.working.map((r) => (
              <FloorCard key={r.id} r={r} reader={m.reader} />
            ))}
          </div>
        </section>
      ) : (
        <div className="fl-empty">
          <p>
            <b>{`No agent is at work${m.filtered ? ' here' : ''} right now.`}</b> Agents at work show up here, with Steer and Stop.
          </p>
          <a className="btn" href="/agents">
            See every agent
          </a>
        </div>
      )}
      {m.day ? (
        <section className="fl-sec" id="day" aria-labelledby="fl-day">
          <h2 className="fl-sh" id="fl-day">
            Today <span>each piece of agent work, from when it started to when it was last heard</span>
          </h2>
          <Day d={m.day} />
        </section>
      ) : null}
      {m.stopped.length || m.delivered.length ? (
        <div className="fl-cols">
          {m.stopped.length ? (
            <section className="fl-sec" id="stopped" aria-labelledby="fl-stop">
              <h2 className="fl-sh" id="fl-stop">
                Stopped <span>before it finished</span>
              </h2>
              <ol className="fl-rows">
                {m.stopped.map((r) => (
                  <Stopped key={r.id} r={r} />
                ))}
              </ol>
              {m.stoppedMore ? <p className="fl-note">{`${m.stoppedMore} more stopped in the last few days.`}</p> : null}
            </section>
          ) : null}
          {m.delivered.length ? (
            <section className="fl-sec" aria-labelledby="fl-del">
              <h2 className="fl-sh" id="fl-del">
                Delivered <span>your jobs, newest first</span>
              </h2>
              <ol className="fl-rows">
                {m.delivered.map((r) => (
                  <Delivered key={r.id} r={r} />
                ))}
              </ol>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** How an agent stands, as a dot. */
export const StatusDot = ({ s }: { readonly s: AgentStatus }) => <span className={`ag-dot ${s}`} aria-hidden="true" />;

export function AgentsView({ view: m }: { readonly view: ViewOf<'agents'> }) {
  return (
    <div className="fl-page">
      <PageHeader tile={{ form: 'floor' }} title="Agents" sub={[m.sentence]} />
      <div className="fl-filters">
        <FilterRow label="Owner">
          <Segmented label="Whose agents" options={m.owners} />
        </FilterRow>
        <FilterRow label="Status">
          <Segmented label="Status" options={m.statuses} />
        </FilterRow>
      </div>
      {m.empty ? (
        <p className="fl-empty">{m.empty}</p>
      ) : (
        <div className="ag-tablebox">
          <table className="ag-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>Acts for</th>
                <th>Runs on</th>
                <th>Status</th>
                <th>Holds</th>
                <th>This month</th>
              </tr>
            </thead>
            <tbody>
              {m.rows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <a className="ag-who" href={`/agents/${encodeURIComponent(a.id)}`}>
                      <AgentFace label={a.name} live={a.status === 'working'} size="lg" />
                      <span>
                        <b>{a.name}</b>
                        <small>{a.client}</small>
                      </span>
                    </a>
                  </td>
                  <td data-label="Acts for">
                    <PersonLine who={a.person} />
                  </td>
                  <td data-label="Runs on">{a.host}</td>
                  <td data-label="Status">
                    <span className="ag-st">
                      <StatusDot s={a.status} />
                      {a.statusText}
                    </span>
                  </td>
                  <td data-label="Holds">
                    {a.holds.length ? (
                      a.holds.map((k, i) => (
                        <span key={k}>
                          {i ? ' ' : null}
                          <KeyChip k={k} />
                        </span>
                      ))
                    ) : (
                      <span className="nobody">Nothing</span>
                    )}
                  </td>
                  <td data-label="This month" className="ag-num">
                    {a.month ?? <span className="nobody">Nothing</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fl-note">Agents work like teammates. They ask before doing anything you have not allowed.</p>
    </div>
  );
}
