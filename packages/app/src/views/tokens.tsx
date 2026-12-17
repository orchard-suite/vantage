/**
 * Tokens and connections: what may act as the reader on this hub. Their
 * agents (disconnect one), the acts they take for the reader under a
 * grant (grant or revoke one), the standing delegations they granted or their
 * agents hold (VAN-2010), their tokens (make one and see it once, revoke
 * one), the apps they let in, their machines (name one as a host of their
 * conversations, ORC-0077, with no command to run), how to connect an
 * agent, and their sign-in ID.
 */
import { useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Icon } from '../kit/icon.tsx';
import { AgentFace, PageHeader, PersonLine, SystemFace } from '../kit/marks.tsx';
import { CopyButton, Segmented } from '../kit/controls.tsx';
import { Note, Revoke, Sec } from '../kit/settings.tsx';
import { AgentBox } from '../frame/agent-box.tsx';
import { cols } from '../kit/admin.tsx';
import { useFrame } from '../lib/frame.ts';
import { useWrite } from '../lib/write.ts';
import { toWho } from '../../../hub/src/auth/address.ts';

type Tokens = ViewOf<'tokens'>;

const THREE = cols('minmax(0,1.6fr) minmax(0,1fr) 112px');

const Who = ({ name, line }: { readonly name: string; readonly line: string }) => (
  <span className="st-who">
    <b>{name}</b>
    <small>{line}</small>
  </span>
);

function Agents({ m }: { readonly m: Tokens }) {
  return (
    <section className="st-sec" id="agents" aria-labelledby="h-agents">
      <div className="st-h">
        <h2 id="h-agents">Your agents</h2>
        <span className="n">{m.agents.length}</span>
        <span className="sp" />
        <a className="btn sm" href="/settings/agents">
          Open Agents
          <Icon name="right" size={13} />
        </a>
        <p>Agents act for you. Disconnect one to stop it.</p>
      </div>
      {m.agents.length ? (
        <div className="st-tbl" style={THREE}>
          {m.agents.map((a) => (
            <div key={a.id} className="st-tr">
              <div className="st-td">
                <AgentFace label={a.label} size="lg" />
                <Who name={a.label} line={a.line} />
              </div>
              <div className="st-td" data-l="Last">
                {a.last}
              </div>
              <div className="st-td end">
                <Revoke label="Disconnect" url={`/api/v1/agents/${encodeURIComponent(a.id)}`} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No agent acts for you yet. Connect one below.</Note>
      )}
    </section>
  );
}

/** Grants the reader's agents one act, from a button. */
function Grant({ act }: { readonly act: string }) {
  const w = useWrite();
  return (
    <button type="button" className="btn sm" disabled={w.busy} title={w.error ?? undefined} onClick={() => void w.run('POST', '/api/v1/grants', { act })}>
      Let them
    </button>
  );
}

function Grants({ m }: { readonly m: Tokens }) {
  return (
    <Sec id="grants" title="Acts your agents take for you" lead="Some acts need only your hands, and the hub keeps them for people. Grant one once, and your agents take it from then on. Each time one does, it is written down here. Revoke it to end it.">
      <div className="st-pad">
        <ul className="tk-list">
          {m.grants.acts.map((g) => (
            <li key={g.act}>
              <span className="tk-name">
                <Icon name={g.grant ? 'check' : 'link'} size={15} />
                <b>{g.words[0]!.toUpperCase() + g.words.slice(1)}</b>
              </span>
              <span className="tk-when">{g.grant ? g.grant.line : 'Your agents ask you for this.'}</span>
              <span className="dg-row-acts">{g.grant ? <Revoke label="Revoke" url={`/api/v1/grants/${g.grant.number}`} /> : <Grant act={g.act} />}</span>
            </li>
          ))}
        </ul>
        <p className="f-hint">No grant reaches these. {m.grants.kept.join(' ')}</p>
      </div>
    </Sec>
  );
}

function Delegations({ m }: { readonly m: Tokens }) {
  return (
    <Sec id="delegations" title="Agents working alone" lead="Let one of your agents act without asking, in an area you lead or on a kind of item you own, until a day you pick. Approvals stay with you. Revoke one to end it.">
      <div className="st-pad">
        {m.agents.length ? (
          <div className="dg-give">
            {m.agents.map((a) => (
              <a key={a.id} className="btn sm" href={`/agents/${encodeURIComponent(a.id)}/delegations/new`}>
                <Icon name="plus" size={15} />
                Let {a.label} work alone
              </a>
            ))}
          </div>
        ) : (
          <p className="f-hint">Connect an agent first. Then you can let it act here.</p>
        )}
        <ul className="tk-list">
          {m.delegations.map((d) => (
            <li key={d.number}>
              <span className="tk-name">
                <Icon name="link" size={15} />
                <b>{d.agent}</b>
                {d.live ? null : <span className="pill warn">{d.state}</span>}
              </span>
              <span className="tk-when">
                {d.line} · From {d.from} for <PersonLine who={toWho(d.forPerson)} />
              </span>
              {d.live ? (
                <span className="dg-row-acts">
                  <a className="btn ghost sm" href={`/agents/${encodeURIComponent(d.agentId)}/delegations/${d.number}`}>
                    Edit
                  </a>
                  <Revoke label="Revoke" url={`/api/v1/delegations/${d.number}`} />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
        {m.delegations.length ? null : <p className="f-hint">No agent works alone yet.</p>}
      </div>
    </Sec>
  );
}

const ENDS = [
  { label: 'In 30 days', value: '30' },
  { label: 'In 90 days', value: '90' },
  { label: 'In a year', value: '365' },
  { label: 'Never', value: '0' },
];

/** Makes a token, and shows it this once with a way to copy it. */
function MakeToken() {
  const w = useWrite();
  const [days, setDays] = useState('90');
  const [made, setMade] = useState<{ readonly name: string; readonly token: string } | null>(null);
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const f = e.currentTarget;
    const name = (f.elements.namedItem('name') as HTMLInputElement).value.trim();
    void w.run<{ name: string; token: string }>('POST', '/api/v1/tokens', { name, kind: 'personal', ...(days === '0' ? {} : { expiresInDays: Number(days) }) }, async (j) => {
      setMade({ name: j.name, token: j.token });
      f.reset();
    });
  };
  return (
    <>
      <form className="st-make" onSubmit={submit}>
        <label className="sr-only" htmlFor="tk-name">
          Token name
        </label>
        <input className="field" id="tk-name" name="name" maxLength={100} placeholder="What it is for, like the release pipeline" autoComplete="off" required />
        <Segmented label="Ends" options={ENDS.map((o) => ({ ...o, pressed: o.value === days }))} onPick={setDays} />
        <button className="btn primary" type="submit" disabled={w.busy}>
          <Icon name="plus" size={14} />
          Make the token
        </button>
        {w.error ? (
          <p className="st-note bad" role="alert">
            {w.error}
          </p>
        ) : null}
      </form>
      {made ? (
        <div className="st-once" role="status">
          <span>
            <Icon name="check" size={14} />
            <b>{made.name} is ready.</b> Copy it now: Vantage shows it this once.
          </span>
          <div className="st-code">
            <code>{made.token}</code>
            <CopyButton text={made.token} label="Copy the token" className="btn sm">
              Copy
            </CopyButton>
          </div>
        </div>
      ) : null}
    </>
  );
}

function TokenList({ m }: { readonly m: Tokens }) {
  return (
    <Sec id="tokens" title="Tokens" count={m.tokens.length} lead="A token lets a script or an agent act as you in Vantage. Anyone who holds it can do what it allows, so keep it like a password.">
      <MakeToken />
      {m.tokens.length ? (
        <div className="st-tbl">
          <div className="st-tr h">
            <span>Token</span>
            <span>Reaches</span>
            <span>Ends</span>
            <span />
          </div>
          {m.tokens.map((t) => (
            <div key={t.id} className="st-tr">
              <div className="st-td">
                <Who name={t.name} line={t.made} />
              </div>
              <div className="st-td" data-l="Reaches">
                {t.reach}
              </div>
              <div className="st-td" data-l="Ends">
                {t.ends.day ? (
                  <>
                    {t.ends.ended ? <span className="pill warn">Ended</span> : null} {t.ends.day}
                  </>
                ) : (
                  <span className="pill warn">Never</span>
                )}
              </div>
              <div className="st-td end">
                <Revoke label="Revoke" url={`/api/v1/tokens/${encodeURIComponent(t.id)}`} />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No tokens yet.</Note>
      )}
    </Sec>
  );
}

/** Names a machine as a host: its listener then holds its line to the hub. */
function MakeHost({ machine }: { readonly machine: string }) {
  const w = useWrite();
  return (
    <button type="button" className="btn sm" disabled={w.busy} title={w.error ?? undefined} onClick={() => void w.run('PUT', `/api/v1/hosts/${encodeURIComponent(machine)}`, undefined)}>
      Make it a host
    </button>
  );
}

function Machines({ machines }: { readonly machines: NonNullable<Tokens['machines']> }) {
  return (
    <Sec id="machines" title="Your machines" count={machines.length} lead="Make a machine a host, and a conversation you start on it in Sprout runs there, in the agent app it has, with your own sign-ins. The listener the Vantage plugin set up there holds its line while the machine is awake.">
      {machines.length ? (
        <div className="st-tbl" style={THREE}>
          {machines.map((h) => (
            <div key={h.machine} className="st-tr" data-machine={h.machine}>
              <div className="st-td">
                <Who name={h.machine} line={h.line} />
              </div>
              <div className="st-td" data-l="Host">
                {h.host ? <span className="pill">Host</span> : null}
              </div>
              <div className="st-td end">{h.host ? <Revoke label="Stop hosting" url={`/api/v1/hosts/${encodeURIComponent(h.machine)}`} /> : <MakeHost machine={h.machine} />}</div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No machine of yours has the Vantage plugin yet. Start a session with it on one, and it shows here.</Note>
      )}
    </Sec>
  );
}

export function TokensView({ view: m }: { readonly view: Tokens }) {
  const frame = useFrame();
  return (
    <>
      <PageHeader tile={{ form: 'icon', icon: 'link' }} title="Tokens and connections" sub={['What can act as you in Vantage, and the apps you let in.']} />
      <Agents m={m} />
      <Grants m={m} />
      <Delegations m={m} />
      <TokenList m={m} />
      {m.machines ? <Machines machines={m.machines} /> : null}
      {m.apps.length ? (
        <Sec id="apps" title="Connected apps" count={m.apps.length} lead="Apps you let in by signing in from them. Each acts as you until you disconnect it.">
          <div className="st-tbl" style={THREE}>
            {m.apps.map((g) => (
              <div key={g.id} className="st-tr">
                <div className="st-td">
                  <SystemFace name={g.name} size="lg" />
                  <Who name={g.name} line={g.line} />
                </div>
                <div className="st-td" data-l="Last">
                  {g.last}
                </div>
                <div className="st-td end">
                  <Revoke label="Disconnect" url={`/api/v1/connections/${encodeURIComponent(g.id)}`} />
                </div>
              </div>
            ))}
          </div>
        </Sec>
      ) : null}
      <Sec id="connect" title="Connect an agent" lead="Run this on the agent's machine. It opens your browser once to sign in, then shows up under Your agents.">
        <div className="st-pad">
          <AgentBox a={frame.agents} />
        </div>
      </Sec>
      <Sec id="sub" title="Sign-in ID" lead="The ID your sign-in service gave you. An admin may ask for it to find your account.">
        <div className="st-pad">
          <div className="st-code">
            <code>{m.subject}</code>
            <CopyButton text={m.subject} label="Copy the sign-in ID" className="btn sm">
              Copy
            </CopyButton>
          </div>
        </div>
      </Sec>
    </>
  );
}
