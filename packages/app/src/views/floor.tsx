/**
 * Builders' Today on Orchestrate (VAN-5017, VAN-5059 point 4): one sentence
 * of how many runs work now, wait on a person, and stopped, and how many
 * ran today; the filters (whose agents, which program, one list or by
 * program); and the day, every run of today as a lane with its acts on it.
 * What is not today's waits in a side panel, Earlier runs: the reader's
 * delivered jobs and the runs that stopped on an earlier day. A run's
 * link opens the run beside the day, its log and what it changed, with
 * Stop while it holds an item, its item, and its full page. Every agent
 * as a member is a list in Settings, which the reader narrows by owner and
 * status.
 */
import { EmptyState } from '../kit/empty-state.tsx';
import { useFrame } from '../lib/frame.ts';
import { useRef, useState, type ReactNode } from 'react';
import type { AgentStatus } from '../../../hub/src/web/agents-page.ts';
import type { StoppedRow, DeliveredRow } from '../../../hub/src/web/floor-page.ts';
import type { FloorView } from '../../../hub/src/web/floor-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Segmented, useDismiss } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { Picker } from '../kit/picker.tsx';
import { AgentFace, KeyChip, PersonLine, PageHeader } from '../kit/marks.tsx';
import { Day, RestartButton } from './floor-day.tsx';
import { DeskPeek, usePeek } from './desk-peek.tsx';
import type { DayRow } from '../../../hub/src/web/floor-day.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Pager } from './floor-pager.tsx';

/** A row of filters under its label. */
export const FilterRow = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <div className="fl-fl">
    <span>{label}</span>
    {children}
  </div>
);

function Earlier({ r }: { readonly r: StoppedRow }) {
  return (
    <li className="fl-st">
      <span className="fl-st-t">
        {r.key ? <KeyChip k={r.key} {...(r.itemHref ? { href: r.itemHref } : {})} /> : null} {r.title}
      </span>
      <span className="fl-when">{`${r.agent}, heard ${r.heard}`}</span>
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
      <span className="fl-when">{r.count > 1 ? `${r.count} times, ${r.first ?? ''} to ${r.when}` : r.when}</span>
    </li>
  );
}

/** The side panel: what is not today's. */
function Past({ m, onClose, inside }: { readonly m: FloorView; readonly onClose: () => void; readonly inside: React.RefObject<HTMLElement | null> }) {
  const panel = useRef<HTMLElement>(null);
  useDismiss(true, onClose, panel, inside);
  return (
    <aside className="fl-past" ref={panel} role="dialog" aria-label="Earlier runs: delivered and stopped earlier">
      <div className="fl-past-h">
        <h2>Delivered</h2>
        <button type="button" className="btn ghost sm icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>
      {m.delivered.length ? (
        <ol className="fl-rows">
          {m.delivered.map((r) => (
            <Delivered key={r.id} r={r} />
          ))}
        </ol>
      ) : (
        <p className="fl-note">No job delivered to you yet.</p>
      )}
      {m.earlier.length ? (
        <>
          <h2>Stopped on an earlier day</h2>
          <ol className="fl-rows">
            {m.earlier.map((r) => (
              <Earlier key={r.id} r={r} />
            ))}
          </ol>
          {m.earlierMore ? <p className="fl-note">{`${m.earlierMore} more stopped in the last few days.`}</p> : null}
        </>
      ) : null}
    </aside>
  );
}

/** Builders' Today: the day's runs, each a lane with its acts, over the schedule of what builds next. */
/** The run a plain click on a run's link opens beside the day; a modifier, or a new tab, goes to its page. */
function runLink(e: React.MouseEvent): string | undefined {
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.defaultPrevented) return undefined;
  const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
  if (!a || a.target === '_blank') return undefined;
  const url = new URL(a.href, location.href);
  return url.origin === location.origin && url.pathname.startsWith('/runs/') ? url.pathname : undefined;
}

/** The acts on the run beside the day: Stop while it holds an item, and its item. */
function RunActs({ r }: { readonly r: DayRow }) {
  const { refresh, say } = useActs();
  const [busy, setBusy] = useState(false);
  const stop = (): void => {
    setBusy(true);
    send('POST', `/api/v1/runs/${encodeURIComponent(r.id)}/stop`)
      .then(() => refresh())
      .catch((e: Error) => say(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <>
      {r.claimed ? (
        <button type="button" className="btn sm" disabled={busy} title={`Stop ${r.key ?? r.title}`} onClick={stop}>
          <Icon name="stop" size={12} />
          Stop
        </button>
      ) : null}
      {r.itemHref ? (
        <a className="btn sm" href={r.itemHref}>
          Open item
        </a>
      ) : null}
    </>
  );
}

export function BuildersToday({ m }: { readonly m: FloorView }) {
  const { shell } = useFrame();
  const [run, setRun] = usePeek(m.pager.day);
  const row = run ? [...m.day.rows, ...m.day.jobs].find((r) => r.href === run) : undefined;
  const [past, setPast] = useState(false);
  const [home, setHome] = useState(0);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <section className="fl-page fl-floor bt-today" aria-label="Today">
      <header className="fl-bar">
        <h2 className="fl-line">
          <span className="bt-h">Today</span>
          {m.head.map((p, i) => (p.tone ? <b key={i} className={`fl-n ${p.tone}`}>{p.text}</b> : <span key={i}>{p.text}</span>))}
        </h2>
        <div className="fl-tools">
          <Pager p={m.pager} onNow={() => setHome(home + 1)} />
          <Picker label="Owner" options={m.owners} />
          {m.programs.length ? <Picker label="Program" options={m.programs} /> : null}
          <Segmented label="Group the lanes" options={m.groups} />
          <button type="button" className="btn sm" ref={toggle} aria-expanded={past} onClick={() => setPast(!past)}>
            Earlier runs
            <span className="fl-cnt">{m.delivered.length}</span>
            {m.earlier.length ? <span className="fl-cnt stopped">{`${m.earlier.length + m.earlierMore} stopped earlier`}</span> : null}
          </button>
        </div>
      </header>
      {m.narrowed ? (
        <p className="fl-note fl-narrow">
          {`Only agents working in ${m.narrowed.name}. `}
          <a href={m.narrowed.every}>Every space</a>
        </p>
      ) : null}
      {m.cut ? <p className="fl-note fl-narrow">{`This day has more runs than one page draws. Its newest ${m.cut} are here; narrow it by owner or program for the rest.`}</p> : null}
      {/* A person no agent has worked for reads what this holds and how it fills, not an empty day (VAN-5066). */}
      {!shell.facts.agents && !m.filtered && !m.day.rows.length && !m.day.jobs.length && !m.delivered.length ? (
        <EmptyState spot="agents-page" size="m" />
      ) : (
        <div
          className="fl-body"
          onClick={(e) => {
            const to = runLink(e);
            if (!to) return;
            e.preventDefault();
            setRun(to);
          }}
        >
          <Day key={m.pager.day} d={m.day} group={m.group} home={home} empty={`No agent worked${m.filtered ? ' here' : ''} ${m.pager.day === m.pager.today ? 'today' : 'this day'}.`} />
          {past ? <Past m={m} onClose={() => setPast(false)} inside={toggle} /> : null}
          {run ? <DeskPeek href={run} onClose={() => setRun(undefined)} label="The agent's work, beside the day" title="The agent's work" open="Full log" acts={row ? <RunActs r={row} /> : null} /> : null}
        </div>
      )}
    </section>
  );
}

/** How an agent stands, as a dot. */
export const StatusDot = ({ s }: { readonly s: AgentStatus }) => <span className={`ag-dot ${s}`} aria-hidden="true" />;

export function AgentsView({ view: m }: { readonly view: ViewOf<'agents'> }) {
  if (m.none)
    return (
      <div className="fl-page">
        <PageHeader tile={{ form: 'floor' }} title="Agents" />
        <EmptyState spot="agents-page" size="l" />
      </div>
    );
  return (
    <div className="fl-page">
      <PageHeader tile={{ form: 'floor' }} title="Agents" sub={[m.sentence]} />
      <div className="fl-filters">
        <Picker label="Owner" options={m.owners} />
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
