/**
 * The People and agents room (VAN-5048 point 4): who is in and who is only
 * named so far, with roles, addresses, deputies, and the runtime's grant;
 * every agent with its person, tokens, delegations, routines, and when it
 * was last seen, renamed and revoked in place; and the teams, kept here.
 */
import { Alert } from '../kit/alert.tsx';
import { useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { AgentLine, PeopleModel, PersonLine, TeamLine } from '../../../hub/src/web/people-room.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { ADMIN_BADGES } from '../../../hub/src/web/people-paths.ts';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { AdmSec, AdminAct, Pill } from '../kit/admin.tsx';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';

const when = (at: string): string => new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function PersonRowView({ p }: { readonly p: PersonLine }) {
  return (
    <li className="pa-person">
      <span className="pa-who">
        <a className="link" href={p.href}>
          <b>{p.name}</b>
        </a>
        <small>{p.label}</small>
        {p.addresses.length ? <small>Also {p.addresses.join(', ')}</small> : null}
      </span>
      <span className="pa-pills">
        <Pill p={p.status} />
        {p.roles.map((r) => (
          <Pill key={r} p={{ text: r, tone: 'info' }} />
        ))}
      </span>
      <span className="pa-facts">
        {p.teams ? <small>Teams: {p.teams}</small> : null}
        {p.deputy ? <small>{p.deputy}</small> : null}
        <small className={p.runtime.tone}>{p.runtime.text}</small>
      </span>
      <small className="pa-since">{p.since ? <Time at={p.since}>Named {new Date(p.since).toLocaleDateString(undefined, { dateStyle: 'medium' })}</Time> : null}</small>
    </li>
  );
}

function People({ m }: { readonly m: NonNullable<PeopleModel['people']> }) {
  return (
    <AdmSec title="People" count={m.rows.length} note="Named, not yet in: the hub knows their address from a grant or a record, and they have never signed in.">
      <nav className="pa-filters" aria-label="Show">
        {m.filters.map((f) => (
          <a key={f.id} className="chip" href={f.href} {...(f.on ? { 'aria-current': 'page' as const } : {})}>
            {f.label} <span className="tally">{f.n}</span>
          </a>
        ))}
      </nav>
      {m.rows.length ? (
        <ul className="pa-list">
          {m.rows.map((p) => (
            <PersonRowView key={p.id} p={p} />
          ))}
        </ul>
      ) : (
        <p className="none-line">Nobody here.</p>
      )}
    </AdmSec>
  );
}

function Rename({ a }: { readonly a: AgentLine }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" className="btn sm" onClick={() => setOpen(true)}>
        Rename
      </button>
    );
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name)
      void w.run('PATCH', `/api/v1/agents/${encodeURIComponent(a.id)}`, { name }, async () => {
        setOpen(false);
        await refresh();
      });
  };
  return (
    <form className="pa-rename" onSubmit={submit}>
      <label className="sr-only" htmlFor={`rn-${a.id}`}>
        A name for {a.name}
      </label>
      <input className="field" id={`rn-${a.id}`} name="name" defaultValue={a.unnamed ? '' : a.name} placeholder="Release helper" maxLength={120} required />
      <button className="btn sm primary" disabled={w.busy}>
        Save
      </button>
      {w.error ? <small className="bad">{w.error}</small> : null}
    </form>
  );
}

function Agent({ a }: { readonly a: AgentLine }) {
  return (
    <li className={`pa-agent${a.unnamed ? ' warn' : ''}`}>
      <div className="pa-agent-head">
        <span className="pa-who">
          <b>{a.name}</b>
          <small>
            {a.host ? `on ${a.host} · ` : ''}
            {a.client}
          </small>
        </span>
        <span className="pa-facts">
          <small>
            For{' '}
            {a.personHref ? (
              <a className="link" href={a.personHref}>
                {a.person}
              </a>
            ) : (
              a.person
            )}
          </small>
          <small>{a.seen ? <Time at={a.seen}>Last seen {when(a.seen)}</Time> : 'Never called the hub'}</small>
        </span>
        <Rename a={a} />
      </div>
      {a.unnamed ? <Alert tone="warn" closable={false}>It goes by its app's id. Give it a name people can read.</Alert> : null}
      <div className="pa-agent-body">
        <div>
          <h4>Tokens</h4>
          {a.tokens.length ? (
            <ul>
              {a.tokens.map((t) => (
                <li key={t.id}>
                  <span>
                    {t.name}
                    <small>
                      {t.seen ? <Time at={t.seen}>used {when(t.seen)}</Time> : 'never used'}
                      {t.expires ? <Time at={t.expires}>, ends {new Date(t.expires).toLocaleDateString(undefined, { dateStyle: 'medium' })}</Time> : ', never ends'}
                    </small>
                  </span>
                  <AdminAct label="Revoke" method="DELETE" url={`/api/v1/tokens/${encodeURIComponent(t.id)}`} tone="danger" confirm={`Revoke ${t.name}? The agent can no longer call the hub with it.`} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="none-line">No token of its own; it signed in through an app.</p>
          )}
        </div>
        <div>
          <h4>May act alone</h4>
          {a.delegations.length ? (
            <ul>
              {a.delegations.map((d) => (
                <li key={d.number}>
                  <span>
                    Over {d.over}
                    <small>
                      Ends {d.ends}
                      {d.routines.length ? `. Starts on its own: ${d.routines.join(', ')}` : '. Starts only when asked.'}
                    </small>
                  </span>
                  <AdminAct label="Revoke" method="DELETE" url={`/api/v1/delegations/${d.number}`} tone="danger" confirm={`Take back what it may do alone over ${d.over}? It stops acting there on its own.`} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="none-line">It works only when its person asks.</p>
          )}
        </div>
      </div>
    </li>
  );
}

function Agents({ m }: { readonly m: NonNullable<PeopleModel['agents']> }) {
  return (
    <AdmSec title="Agents" count={m.rows.length} note={m.unnamed || 'Each agent acts for one person. Revoking a token or what it may do alone ends it now.'}>
      {m.rows.length ? (
        <ul className="pa-agents">
          {m.rows.map((a) => (
            <Agent key={a.id} a={a} />
          ))}
        </ul>
      ) : (
        <p className="none-line">No agent has connected yet.</p>
      )}
    </AdmSec>
  );
}

function Team({ t, people }: { readonly t: TeamLine; readonly people: NonNullable<PeopleModel['teams']>['people'] }) {
  const w = useWrite();
  const out = people.filter((p) => !t.members.some((m) => m.id === p.id));
  const add = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const user = String(new FormData(e.currentTarget).get('user') ?? '');
    if (user) void w.run('PUT', `/api/v1/admin/teams/${encodeURIComponent(t.id)}/members/${encodeURIComponent(user)}`, {});
  };
  return (
    <li className="pa-team">
      <div className="pa-agent-head">
        <span className="pa-who">
          <b>{t.name}</b>
          <small>
            team:{t.slug} · {t.workspaces}
          </small>
        </span>
        <small>{t.group ? `Kept by the sign-in group ${t.group}` : 'Kept here'}</small>
      </div>
      <ul className="pa-members">
        {t.members.map((m) => (
          <li key={m.id}>
            {m.label}
            {t.group ? null : <AdminAct label="Remove" method="DELETE" url={`/api/v1/admin/teams/${encodeURIComponent(t.id)}/members/${encodeURIComponent(m.id)}`} />}
          </li>
        ))}
        {t.members.length ? null : <li className="none-line">No member yet.</li>}
      </ul>
      {t.group || !out.length ? null : (
        <form className="pa-rename" onSubmit={add}>
          <label className="sr-only" htmlFor={`add-${t.id}`}>
            Add to {t.name}
          </label>
          <select className="field" id={`add-${t.id}`} name="user" defaultValue="">
            <option value="" disabled>
              Add a person
            </option>
            {out.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <button className="btn sm" disabled={w.busy}>
            Add
          </button>
          {w.error ? <small className="bad">{w.error}</small> : null}
        </form>
      )}
    </li>
  );
}

function Teams({ m }: { readonly m: NonNullable<PeopleModel['teams']> }) {
  const w = useWrite();
  const make = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    if (name) void w.run('POST', '/api/v1/admin/teams', { name });
  };
  return (
    <AdmSec title="Teams" count={m.rows.length} note="A team can be granted a space or named as approvers. A team from the sign-in groups keeps its members there.">
      <form className="pa-rename" onSubmit={make}>
        <label className="sr-only" htmlFor="pa-team-name">
          A new team's name
        </label>
        <input className="field" id="pa-team-name" name="name" placeholder="Release crew" maxLength={80} required />
        <button className="btn sm primary" disabled={w.busy}>
          Make a team
        </button>
        {w.error ? <small className="bad">{w.error}</small> : null}
      </form>
      {m.rows.length ? (
        <ul className="pa-agents">
          {m.rows.map((t) => (
            <Team key={t.id} t={t} people={m.people} />
          ))}
        </ul>
      ) : (
        <p className="none-line">No team yet.</p>
      )}
    </AdmSec>
  );
}

export function AdminPeople({ view: m }: { readonly view: ViewOf<'admin-people'> }) {
  return (
    <div className="adm pa">
      <PageHeader tile={{ form: 'icon', icon: 'users' }} title="People and agents" sub={[m.sum]} />
      <ViewTabs label="People and agents" tabs={[...m.tabs, { label: 'Badges', href: ADMIN_BADGES }]} />
      {m.people ? <People m={m.people} /> : null}
      {m.agents ? <Agents m={m.agents} /> : null}
      {m.teams ? <Teams m={m.teams} /> : null}
    </div>
  );
}
