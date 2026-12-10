/**
 * The Floor (VAN-5017): every agent at work the reader may see, one Floor
 * card per run, grouped by agent; the runs that stopped before they
 * finished; and today's finished runs, folded. Beside it, every agent as a
 * member, in a list the reader narrows by owner and status.
 */
import type { ReactNode } from 'react';
import type { FloorRun } from '../../../hub/src/floor/read.ts';
import { agentName, money, runHref, shortWhen } from '../../../hub/src/floor/words.ts';
import type { AgentGroup } from '../../../hub/src/web/floor-page.ts';
import type { AgentStatus } from '../../../hub/src/web/agents-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Segmented } from '../kit/controls.tsx';
import { AgentFace, KeyChip, PageHeader, PersonLine } from '../kit/marks.tsx';
import { FloorCard } from './floor-card.tsx';

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** A row of filters under its label. */
export const FilterRow = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="fl-fl">
    <span>{label}</span>
    {children}
  </div>
);

/** One agent's runs under its head: its face, its name, and who it acts for. */
function Group({ g, reader }: { readonly g: AgentGroup; readonly reader: string }) {
  return (
    <section className="fl-agent" aria-label={g.name}>
      <a className="fl-agh" href={`/agents/${encodeURIComponent(g.id)}`}>
        <AgentFace label={g.name} live={g.live} size="lg" />
        <span>
          <b>{g.name}</b>
          <span>{g.line}</span>
        </span>
      </a>
      <div className="fcards">
        {g.runs.map((r) => (
          <FloorCard key={r.id} r={r} reader={reader} />
        ))}
      </div>
    </section>
  );
}

/** One finished run in a row: its agent, its item, its window, its cost, and what it said it did. */
function Finished({ r }: { readonly r: FloorRun }) {
  const name = agentName(r.agent);
  return (
    <li className="fl-frow">
      <span className="fl-fwho">
        <AgentFace label={name} size="sm" />
        <span>{name}</span>
      </span>
      <span className="fl-ft">
        {r.item ? (
          <>
            <KeyChip k={r.item.key} href={`/w/${encodeURIComponent(r.item.workspace)}/work/${encodeURIComponent(r.item.key)}`} /> {r.item.title}
          </>
        ) : (
          r.name
        )}
        {r.summary ? <small>{r.summary.split('\n')[0]!.slice(0, 160)}</small> : null}
      </span>
      <span className="fl-fw">{`${shortWhen(r.started)} to ${shortWhen(r.heard)}`}</span>
      <span className="fl-fc">{r.spend ? money(r.spend.amount, r.spend.currency) : ''}</span>
      <a className="btn sm" href={runHref(r.id)}>
        Open
      </a>
    </li>
  );
}

export function FloorView({ view: m }: { readonly view: ViewOf<'floor'> }) {
  const working = m.working.reduce((n, g) => n + g.runs.length, 0);
  const stopped = m.stopped.reduce((n, g) => n + g.runs.length, 0);
  return (
    <div className="fl-page">
      <PageHeader tile={{ form: 'floor' }} title="Agents" sub={[m.sentence]} />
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
      {m.narrowed ? (
        <p className="fl-note">
          {`Only agents working in ${m.narrowed.name}. `}
          <a href={m.narrowed.every}>Every space</a>
        </p>
      ) : null}
      {working ? (
        <section className="fl-group" aria-labelledby="fl-work">
          <h2 className="fl-h" id="fl-work">
            At work <span>{`${plural(m.workingAgents, 'agent')}, ${plural(working, 'run')}`}</span>
          </h2>
          {m.working.map((g) => (
            <Group key={g.id} g={g} reader={m.reader} />
          ))}
        </section>
      ) : null}
      {stopped ? (
        <section className="fl-group" aria-labelledby="fl-stop">
          <h2 className="fl-h" id="fl-stop">
            Stopped before it finished <span>{stopped}</span>
          </h2>
          {m.stopped.map((g) => (
            <Group key={g.id} g={g} reader={m.reader} />
          ))}
        </section>
      ) : null}
      {!working && !stopped ? (
        <div className="fl-empty">
          <p>
            <b>{`No agent is at work${m.filtered ? ' here' : ''} right now.`}</b> Agents at work show up here.
          </p>
          <a className="btn" href="/agents">
            See every agent
          </a>
        </div>
      ) : null}
      {m.finished.length ? (
        <details className="fl-group fl-done">
          <summary className="fl-h">
            Finished today <span>{`${plural(m.finished.length, 'run')}${m.finishedSpend ? `, ${m.finishedSpend}` : ''}`}</span>
          </summary>
          <ol className="fl-fin">
            {m.finished.map((r) => (
              <Finished key={r.id} r={r} />
            ))}
          </ol>
        </details>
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
