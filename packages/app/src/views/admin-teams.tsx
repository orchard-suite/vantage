/** The Organization page's Teams tab (VAN-5048): a team made here, who is in it, and the ones the sign-in groups keep. */
import type { FormEvent } from 'react';
import type { OrgTeams, TeamLine } from '../../../hub/src/web/org-teams.ts';
import { AdmSec, AdminAct } from '../kit/admin.tsx';
import { useWrite } from '../lib/write.ts';

function Team({ t, people }: { readonly t: TeamLine; readonly people: OrgTeams['people'] }) {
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

export function TeamsPart({ m }: { readonly m: OrgTeams }) {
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
