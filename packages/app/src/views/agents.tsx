/**
 * The Agents page (VAN-5059 point 7): what can act as the reader, sorted
 * by what each one is, and the one place they disconnect one. A first
 * press on Disconnect says what it ends; the second ends it. Agents that
 * look unused wait in one line at the top, which opens to a ticked list
 * with why, and goes once each is removed or kept.
 */
import { Icon } from '../kit/icon.tsx';
import { useState, type FormEvent, type ReactNode } from 'react';
import type { AgentsView as Model, AppGroup, AppRow, WorkLine } from '../../../hub/src/web/agents-list.ts';
import type { AgentStatus } from '../../../hub/src/web/agents-page.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Segmented, WriteError, AboutPop } from '../kit/controls.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { SignInFace, KeyChip, PageHeader, PersonName, InBar } from '../kit/marks.tsx';
import { Picker } from '../kit/picker.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { StatusDot } from './floor.tsx';

const agentUrl = (id: string): string => `/api/v1/agents/${encodeURIComponent(id)}`;
/** The face of an app nobody named. */
const UNNAMED = '?';
const pageOf = (id: string): string => `/agents/${encodeURIComponent(id)}`;

/** The two-press Disconnect of one row, and what it ends, under the row once pressed. */
export function useEnd(id: string, after?: () => void) {
  const [sure, setSure] = useState(false);
  const w = useWrite();
  const { say } = useActs();
  const press = (): void => {
    if (!sure) return setSure(true);
    void w.run('DELETE', agentUrl(id), undefined, after).then((ok) => ok && say('Disconnected.'));
  };
  return {
    sure,
    error: w.error,
    button: (
      <button type="button" className={`btn sm al-end${sure ? ' danger' : ''}`} disabled={w.busy} onClick={press} onKeyDown={(e) => e.key === 'Escape' && setSure(false)}>
        {sure ? 'Disconnect it' : 'Disconnect'}
      </button>
    ),
  };
}

const Ask = ({ on, text, error }: { readonly on: boolean; readonly text: string; readonly error: string | null }) =>
  on ? (
    <span className="al-ask" role="status">
      {error ?? text}
    </span>
  ) : null;

const Work = ({ w, status }: { readonly w: WorkLine; readonly status: AgentStatus }) => (
  <>
    <span className="ag-st">
      <StatusDot s={status} />
      {w.text}
    </span>
    {w.holds.length ? (
      <span className="al-keys">
        {w.holds.map((k) => (
          <KeyChip key={k} k={k} />
        ))}
      </span>
    ) : null}
  </>
);

function Computer({ r }: { readonly r: Model['computers'][number] }) {
  const end = useEnd(r.id);
  return (
    <li className="al-row al-computer">
      <a className="al-name" href={pageOf(r.id)}>
        <SignInFace label={r.title} live={r.status === 'working'} size="lg" />
        <span>
          <b>{r.title}</b>
          <small>{r.line}</small>
        </span>
      </a>
      <span className="al-facts">
        <Work w={r.work} status={r.status} />
      </span>
      <span className="al-month">
        {r.month ? (
          <>
            <b>{r.month}</b>
            <small>this month</small>
          </>
        ) : null}
      </span>
      <span className="al-when">{r.when}</span>
      {end.button}
      <Ask on={end.sure} text={r.end} error={end.error} />
    </li>
  );
}

function App({ r, sub = false }: { readonly r: AppRow; readonly sub?: boolean }) {
  const end = useEnd(r.id);
  const [name, setName] = useState<string | null>(null);
  const w = useWrite();
  const save = (e: FormEvent): void => {
    e.preventDefault();
    if (name?.trim()) void w.run('PATCH', agentUrl(r.id), { name: name.trim() }).then((ok) => ok && setName(null));
  };
  const form = `name-${r.id}`;
  return (
    <li className={`al-row${sub ? ' al-sub' : ''}`}>
      {name === null ? (
        <a className="al-name" href={pageOf(r.id)}>
          {sub ? null : <SignInFace label={r.appId ? UNNAMED : r.title} live={r.status === 'working'} size="lg" />}
          <span>
            {sub ? r.title : <b>{r.title}</b>}
            {r.appId ? <small className="mono">{r.appId}</small> : r.about ? <small>{r.about}</small> : null}
          </span>
        </a>
      ) : (
        <form className="al-name" id={form} onSubmit={save}>
          <SignInFace label={name || UNNAMED} size="lg" />
          <input className="field" aria-label="Name" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setName(null)} />
        </form>
      )}
      <span className="al-facts">
        {name === null ? (
          <span className="al-reach">
            {r.reach}
            {r.appId ? (
              <button type="button" className="btn ghost sm" onClick={() => setName('')}>
                Name it
              </button>
            ) : null}
          </span>
        ) : (
          <span className="al-reach">
            <button type="submit" form={form} className="btn sm primary" disabled={w.busy || !name.trim()}>
              Save
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setName(null)}>
              Cancel
            </button>
            <WriteError text={w.error} />
          </span>
        )}
        {r.work ? <Work w={r.work} status={r.status} /> : null}
      </span>
      <span className="al-when">{r.when}</span>
      {end.button}
      <Ask on={end.sure} text={r.end} error={end.error} />
    </li>
  );
}

const Apps = ({ g }: { readonly g: AppGroup }) =>
  g.rows.length === 1 ? (
    <App r={g.rows[0]!} />
  ) : (
    <>
      <li className="al-row al-parent">
        <span className="al-name">
          <SignInFace label={g.title} size="lg" />
          <span>
            <b>{g.title}</b>
          </span>
        </span>
        <span className="al-facts al-count">{`${g.rows.length} keys`}</span>
      </li>
      {g.rows.map((r) => (
        <App key={r.id} r={r} sub />
      ))}
    </>
  );

/** The one line that says some agents look unused, and the ticked list it opens. */
function Unused({ rows }: { readonly rows: Model['unused'] }) {
  const { say, refresh } = useActs();
  const [open, setOpen] = useState(false);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ticked = rows.filter((r) => !off.has(r.id));
  const n = rows.length;
  const agents = (k: number): string => `${k} agent${k === 1 ? '' : 's'}`;

  /** Sends one call for each agent, then reads the page again. */
  const each = async (ids: readonly string[], call: (id: string) => Promise<unknown>, done: string): Promise<void> => {
    setBusy(true);
    const all = await Promise.allSettled(ids.map(call));
    const failed = all.filter((x): x is PromiseRejectedResult => x.status === 'rejected');
    setError(failed.length ? `${agents(failed.length)} did not change: ${(failed[0]!.reason as Error).message}` : null);
    if (!failed.length) say(done);
    await refresh();
    setBusy(false);
  };
  const tick = (id: string): void => setOff((s) => new Set(s.has(id) ? [...s].filter((x) => x !== id) : [...s, id]));

  return (
    <section className="al-unused" aria-label="Agents that look unused">
      <div className="al-line">
        <i aria-hidden="true" />
        <b>{`${agents(n)} look${n === 1 ? 's' : ''} unused.`}</b>
        <span>{n === 1 ? 'Remove it, or keep it if you know it.' : 'Remove them, or keep the ones you know.'}</span>
        <button type="button" className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Close' : 'Review'}
        </button>
      </div>
      {open ? (
        <>
          <ul>
            {rows.map((r) => (
              <li key={r.id}>
                <label>
                  <input type="checkbox" checked={!off.has(r.id)} onChange={() => tick(r.id)} />
                  <span>
                    <b>{r.title}</b>
                    <small>{r.why}</small>
                  </span>
                </label>
                <button type="button" className="btn ghost sm" disabled={busy} aria-label={`Keep ${r.title}`} onClick={() => void each([r.id], (id) => send('PATCH', agentUrl(id), { keep: true }), 'Kept.')}>
                  Keep
                </button>
              </li>
            ))}
          </ul>
          <div className="al-foot">
            <button type="button" className="btn primary" disabled={busy || !ticked.length} onClick={() => void each(ticked.map((r) => r.id), (id) => send('DELETE', agentUrl(id)), `Removed ${agents(ticked.length)}.`)}>
              {`Remove ${agents(ticked.length)}`}
            </button>
            <span>Each one stops at once. Its history stays.</span>
          </div>
          <WriteError text={error} />
        </>
      ) : null}
    </section>
  );
}

/** One group of Vantage's helpers, with what each does and when it last ran. */
const Helpers = ({ id, title, rows, children }: { readonly id: string; readonly title: string; readonly rows: Model['helpers']; readonly children: ReactNode }) =>
  rows.length ? (
    <section className="al-group" aria-labelledby={id}>
      <h2 id={id}>
        {title} <em>{rows.length}</em>
      </h2>
      <p>{children}</p>
      <ul className="al-helpers">
        {rows.map((r) => (
          <li key={r.id}>
            <a className="al-helper" href={pageOf(r.id)}>
              <SignInFace label={r.title} live={r.status === 'working'} size="lg" />
              <span>
                <b>{r.title}</b>
                <small>{r.does}</small>
              </span>
              <span className="al-when">{r.when}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  ) : null;

const CONNECT = '/settings/tokens#connect';

export function AgentsView({ view: m }: { readonly view: ViewOf<'agents'> }) {
  if (m.none)
    return (
      <div className="fl-page">
        <PageHeader tile={{ form: 'floor' }} title="Agents" sub={[m.sentence]} />
        <div className="al-none">
          <EmptyState spot="agents-page" size="l" primary />
        </div>
      </div>
    );
  return (
    <div className="fl-page al">
      <PageHeader
        tile={{ form: 'floor' }}
        title="Agents"
        actions={
          <InBar>
            <a className="btn" href={CONNECT} aria-label="Connect an agent">
              <Icon name="plus" size={14} />
              Connect an agent
            </a>
          </InBar>
        }
      />
      {m.unused.length ? <Unused rows={m.unused} /> : null}
      <div className="al-top">
        <p>{m.sentence}</p>
        <div className="pline">
          <Picker label="Owner" options={m.owners} />
          <Segmented label="Status" options={m.statuses} />
        </div>
      </div>
      {m.empty ? <p className="fl-empty">{m.empty}</p> : null}
      {m.computers.length ? (
        <section className="al-group" aria-labelledby="al-computers">
          <h2 id="al-computers">
            Your computers <em>{m.computers.length}</em>
            <AboutPop label="About your computers">Every session on a computer shares one line.</AboutPop>
          </h2>
          <ul>
            {m.computers.map((r) => (
              <Computer key={r.id} r={r} />
            ))}
          </ul>
        </section>
      ) : null}
      {m.apps.length ? (
        <section className="al-group" aria-labelledby="al-apps">
          <h2 id="al-apps">
            Your apps <em>{m.appCount}</em>
          </h2>
          <p>{m.appLead}</p>
          <ul>
            {m.apps.map((g) => (
              <Apps key={g.rows[0]!.id} g={g} />
            ))}
          </ul>
        </section>
      ) : null}
      <Helpers id="al-helpers" title="Your helpers" rows={m.helpers}>
        Sprout, the builder, and the jobs you have on. Turn a job on or off in <a href="/settings/jobs">Your jobs</a>.
      </Helpers>
      <Helpers id="al-space-helpers" title="Space helpers" rows={m.spaceHelpers}>
        These work for a space, not for you. They run on keys you made as an admin, so only you see them here.
      </Helpers>
      {m.others.length ? (
        <section className="al-group" aria-labelledby="al-others">
          <h2 id="al-others">
            Other people's agents <em>{m.others.length}</em>
          </h2>
          <p>{m.otherLead}</p>
          <ul>
            {m.others.map((r) => (
              <li key={r.id} className="al-row">
                <a className="al-name" href={pageOf(r.id)}>
                  <SignInFace label={r.title} live={r.status === 'working'} size="lg" />
                  <span>
                    <b>{r.title}</b>
                    <small>{r.line}</small>
                  </span>
                </a>
                <span className="al-facts">
                  Acts for <PersonName who={r.person} />
                </span>
                <span className="al-when">{r.when}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
