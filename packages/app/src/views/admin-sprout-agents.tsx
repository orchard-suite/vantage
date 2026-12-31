/**
 * The Agents tab of the Sprout room (ORC-2008): who may use each agent, and
 * each version that waits for an admin's yes beside the one in use.
 */
import type { ReactNode } from 'react';
import type { AgentRow, AgentsPage, WaitingAgent } from '../../../hub/src/web/admin-agents.ts';
import { SPROUT_UNDER } from '../../../hub/src/web/sprout-paths.ts';
import { Alert } from '../kit/alert.tsx';
import { cols } from '../kit/admin.tsx';
import { HeldFold } from '../kit/held-tools.tsx';
import { Icon } from '../kit/icon.tsx';
import { CallButton, CallForm, Note, Sec, useCall } from '../kit/settings.tsx';

const url = (name: string, act: 'access' | 'approve'): string => `/api/v1/templates/${encodeURIComponent(name)}/${act}`;

function Waiting({ w }: { readonly w: WaitingAgent }) {
  return (
    <div className="st-tr">
      <div className="st-td">
        <span className="st-who">
          <b>{w.title}</b>
          <small>{w.line}</small>
          {w.reach.map((r) => (
            <small key={r.label}>
              {r.label}: {r.was === undefined ? r.now : <b>{r.now}</b>}
              {r.was === undefined ? null : <> (now: {r.was})</>}
            </small>
          ))}
          <HeldFold rows={w.holds} />
        </span>
      </div>
      <div className="st-td end">{w.approve ? <CallButton label={w.approve.label} method="POST" url={url(w.name, 'approve')} body={{ version: w.approve.version, mark: w.approve.mark }} confirm={w.approve.confirm} primary /> : null}</div>
    </div>
  );
}

function Holders({ a, gives }: { readonly a: AgentRow; readonly gives: boolean }) {
  const { busy, call } = useCall();
  if (a.everyones) return <span className="pill info">Everyone, as Sprout</span>;
  if (!a.given.length) return <small>Admins only</small>;
  return (
    <span className="spr-given">
      {a.given.map((g) => (
        <span key={g.ref} className="pill">
          {g.name}
          {gives ? (
            <button type="button" disabled={busy} aria-label={`Take ${a.title} from ${g.name}`} title={`Take it from ${g.name}`} onClick={() => void call('PUT', url(a.name, 'access'), { remove: [g.ref] })}>
              <Icon name="close" size={12} />
            </button>
          ) : null}
        </span>
      ))}
    </span>
  );
}

function Give({ a, to }: { readonly a: AgentRow; readonly to: NonNullable<AgentsPage['give']> }) {
  const has = new Set(a.given.map((g) => g.ref));
  if (a.everyones || has.has('everyone')) return null;
  const left = (list: readonly { readonly ref: string; readonly name: string }[]) =>
    list
      .filter((x) => !has.has(x.ref))
      .map((x) => (
        <option key={x.ref} value={x.ref}>
          {x.name}
        </option>
      ));
  return (
    <CallForm className="spr-give" method="PUT" url={url(a.name, 'access')} button="Give" body={(f) => ({ add: [String(f.get('to') ?? '')] })}>
      <select className="field" name="to" aria-label={`Who else may use ${a.title}`} defaultValue="" required>
        <option value="" disabled>
          Give it to…
        </option>
        <option value="everyone">Everyone</option>
        {to.teams.length ? <optgroup label="Teams">{left(to.teams)}</optgroup> : null}
        <optgroup label="People">{left(to.people)}</optgroup>
      </select>
    </CallForm>
  );
}

export const AGENTS_ABOUT = 'The agents people talk to. Each is closed until you give it, and an admin may use every one.';

/** The agents themselves: named only under another section, since the page's title is the same words. */
function Agents({ named, children }: { readonly named: boolean; readonly children: ReactNode }) {
  const title = SPROUT_UNDER['agents/all'];
  return named ? (
    <Sec id="agents" title={title}>
      {children}
    </Sec>
  ) : (
    <section className="st-sec" id="agents" aria-label={title}>
      {children}
    </section>
  );
}

export function AgentsBody({ m }: { readonly m: AgentsPage }) {
  return (
    <>
      {m.note ? <Alert tone="warn">{m.note}</Alert> : null}
      {m.waiting.length ? (
        <Sec id="waiting" title="Waiting for your yes" count={m.waiting.length}>
          <div className="st-tbl" style={cols('minmax(0,1fr) auto')}>
            {m.waiting.map((w) => (
              <Waiting key={w.name} w={w} />
            ))}
          </div>
        </Sec>
      ) : null}
      <Agents named={m.waiting.length > 0}>
        {m.agents.length ? (
          <div className="st-tbl" style={cols('minmax(0,1fr) minmax(0,1fr) 260px')}>
            <div className="st-tr h">
              <span>Agent</span>
              <span>Who may use it</span>
              <span />
            </div>
            {m.agents.map((a) => (
              <div key={a.name} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{a.title}</b>
                    <small>{a.line}</small>
                    <HeldFold rows={a.holds} />
                  </span>
                </div>
                <div className="st-td" data-l="Who may use it">
                  <Holders a={a} gives={m.give !== undefined} />
                </div>
                <div className="st-td end">{m.give ? <Give key={a.given.length} a={a} to={m.give} /> : null}</div>
              </div>
            ))}
          </div>
        ) : (
          <Note>The runtime runs no agent people talk to.</Note>
        )}
      </Agents>
      {m.others.length ? (
        <Sec id="jobs-and-tools" title="Jobs and tools" lead="Turning one on is what gives it to people, so nothing here asks again.">
          <div className="st-tbl" style={cols('minmax(0,1fr) auto')}>
            {m.others.map((o) => (
              <div key={o.name} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{o.title}</b>
                    <small>{o.line}</small>
                    <HeldFold rows={o.holds} />
                  </span>
                </div>
                <div className="st-td end">
                  <a className="link" href={o.href}>
                    {o.where}
                  </a>
                </div>
              </div>
            ))}
          </div>
        </Sec>
      ) : null}
      {m.aside.length ? (
        <Sec id="aside" title="Not running" lead="The runtime has these and could not start them.">
          <div className="st-tbl" style={cols('minmax(0,1fr)')}>
            {m.aside.map((x) => (
              <div key={x.name} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{x.name}</b>
                    <small>{x.why}</small>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </Sec>
      ) : null}
    </>
  );
}
