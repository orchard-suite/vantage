/**
 * Governance and Access in the admin console (VAN-2017). Governance shows
 * findings, who rules each workspace's records, the tree of layers with
 * the policy each sets and its editor, deputies, proposals waiting,
 * recent policy changes, and the standard's settings. Access answers what
 * one person reaches, then people, teams, grants, tokens, delegations, and
 * deputies.
 */
import type { CSSProperties } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { DeputyRow } from '../../../hub/src/governance/access.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { navigate } from '../lib/router.ts';
import { VIEW_AS_PATH } from '../../../hub/src/auth/view-as-paths.ts';
import { PolicyForm } from '../kit/policy.tsx';
import { AdmSec, GovTable, Named, Pill, Pills, ViewAs } from '../kit/admin.tsx';

const SEV_TONE = { high: 'bad', medium: 'warn', low: '' } as const;
const yes = (b: boolean): string => (b ? 'Yes' : 'No');
const Nobody = () => <Pill p={{ text: 'Nobody', tone: 'bad' }} />;

const Deputies = ({ list, none }: { readonly list: readonly DeputyRow[]; readonly none: string }) => (
  <GovTable head={['Rules for', 'Deputy', 'Until']} rows={list.map((d) => [<Named key="r" who={d.ruler} />, <Named key="d" who={d.deputy} />, d.until])} none={none} />
);

export function AdminGovernance({ view: g }: { readonly view: ViewOf<'admin-governance'> }) {
  return (
    <div className="adm">
      <PageHeader
        tile={{ form: 'icon', icon: 'org' }}
        title="Governance"
        sub={[
          'Problems, who approves decisions in each space, and what is waiting.',
          <span key="g">
            Which area sets which rules is on{' '}
            <a className="link" href="/governance">
              Governance
            </a>
            .
          </span>,
        ]}
      />
      <p className="adm-sum">{g.sum}</p>
      <AdmSec id="s-find" title="Findings" count={g.findings.length}>
        {g.findings.length ? (
          <ul className="gov-find">
            {g.findings.map((f, i) => (
              <li key={i}>
                <span>
                  <span className={`pill gov-sev ${SEV_TONE[f.severity]}`}>{f.severity}</span>
                </span>
                <span>
                  <a className="link" href={f.href}>
                    <b>{f.title}</b>
                  </a>
                </span>
                <span>{f.detail}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">All good. Every space with decisions has someone to approve them.</p>
        )}
      </AdmSec>
      <AdmSec id="s-ws" title="Who approves each space's decisions" count={g.workspaces.length} note="Who can approve a new decision in each space.">
        <GovTable
          head={['Workspace', 'Rules its records now', 'Needs', 'Writer kept out', 'Agents rule', 'A record that sets a line']}
          rows={g.workspaces.map((w) => [
            <>
              <a className="link" href={`/settings/spaces/${encodeURIComponent(w.slug)}#sp-authority`}>
                <b>{w.name}</b>
              </a>
              <br />
              <span className="pol-from">{w.registries}</span>
            </>,
            w.rulers.length ? w.rulers.join(', ') : <Nobody />,
            w.needs,
            yes(w.separate),
            yes(w.agents),
            w.lines,
          ])}
          none="No space has decisions yet."
        />
      </AdmSec>
      <AdmSec id="s-tree" title="Approval rules by level" note="The closest level with a rule wins. A locked level applies to everything below it.">
        <ul className="gov-tree">
          {g.layers.map((l) => (
            <li key={l.id} id={l.id} style={{ '--d': l.depth } as CSSProperties}>
              <details>
                <summary>
                  <b>{l.name}</b>
                  <span className="pill">{l.kind}</span>
                  {l.lock ? <Pill p={l.lock} /> : null}
                  <span className="gov-sets">{l.sets}</span>
                </summary>
                {l.by ? <span className="pol-from">{l.by}</span> : null}
                {l.held ? <p className="sec-note">{l.held}</p> : null}
                <PolicyForm layer={l.api} own={l.policy} lockable />
              </details>
            </li>
          ))}
        </ul>
      </AdmSec>
      <AdmSec id="deputies" title="Deputies" count={g.deputies.length}>
        <Deputies list={g.deputies} none="No deputies yet. People pick theirs in Preferences." />
      </AdmSec>
      <AdmSec id="waiting" title="Proposals waiting" count={g.waiting.length} note="Oldest first.">
        <GovTable
          head={['Record', 'Days', 'Waits on', 'Approvals']}
          rows={g.waiting.map((w) => [
            <>
              <a className="link" href={w.url}>
                <b>{w.ref}</b>
              </a>{' '}
              {w.title}
            </>,
            w.days,
            <>
              {w.rulers.length ? w.rulers.join(', ') : <Nobody />}
              {w.escalated ? (
                <>
                  {' '}
                  <Pill p={{ text: 'escalated', tone: 'warn' }} />
                </>
              ) : null}
            </>,
            w.approvals,
          ])}
          none="Nothing is waiting."
        />
      </AdmSec>
      <AdmSec id="s-changes" title="Approval rule changes">
        <GovTable
          head={['When', 'Who', 'What changed', 'Who gained or lost the right to rule']}
          rows={g.changes.map((c) => [<Time key="t" at={c.at}>{c.at.slice(0, 16).replace('T', ' ')} UTC</Time>, <Named key="w" who={c.who} />, c.what, c.shift])}
          none="No approval rule has changed yet."
        />
      </AdmSec>
      <AdmSec id="s-std" title="The standard's settings">
        <dl className="rules">
          {g.standard.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="sec-note">An admin can change these settings.</p>
      </AdmSec>
    </div>
  );
}

type Access = ViewOf<'admin-access'>;

/** Picks a person and reads what they reach, or starts looking through their eyes. */
function Lookup({ m }: { readonly m: Access }) {
  const picked = m.lookup.picked ?? m.lookup.people[0]?.id ?? '';
  return (
    <form
      className="adm-find"
      onSubmit={(e) => {
        // View as posts to the hub, which draws the page again as that person.
        if ((e.nativeEvent as SubmitEvent).submitter?.hasAttribute('formaction')) return;
        e.preventDefault();
        navigate(`/admin/access?person=${encodeURIComponent(String(new FormData(e.currentTarget).get('person') ?? ''))}`);
      }}
    >
      <label className="sr-only" htmlFor="acc-person">
        A person
      </label>
      <select className="field" id="acc-person" name="person" defaultValue={picked}>
        {m.lookup.people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button className="btn sm">What they reach</button>
      <button className="btn sm" formMethod="post" formAction={VIEW_AS_PATH} title="See the whole hub as this person sees it, read-only">
        View as
      </button>
    </form>
  );
}

function Reach({ r }: { readonly r: NonNullable<Access['reach']> }) {
  return (
    <section className="adm-sec" aria-labelledby="s-reach">
      <h2 className="sec" id="s-reach">
        What {r.name} reaches
      </h2>
      <p className="sec-note">
        {r.note}{' '}
        <a className="link" href={`/admin/people/${encodeURIComponent(r.id)}`}>
          Their page
        </a>
      </p>
      {r.viewAs ? (
        <div className="adm-tools">
          <ViewAs id={r.id} name={r.name} />
        </div>
      ) : null}
      <h3 className="pol-h">
        Opens <span className="tally">{r.workspaces.length}</span>
      </h3>
      <GovTable
        head={['Workspace', 'Role', 'Through']}
        rows={r.workspaces.map((w) => [
          <a key="w" className="link" href={`/w/${encodeURIComponent(w.slug)}`}>
            {w.name}
          </a>,
          w.role,
          w.via,
        ])}
        none="No workspace."
      />
      <h3 className="pol-h">
        Rules records in <span className="tally">{r.rules.length}</span>
      </h3>
      <GovTable
        head={['Workspace', 'Rules']}
        rows={r.rules.map((x) => [
          <a key="w" className="link" href={`/settings/spaces/${encodeURIComponent(x.slug)}#sp-authority`}>
            {x.name}
          </a>,
          x.what,
        ])}
        none="They rule no workspace’s records."
      />
      <h3 className="pol-h">Holds</h3>
      {r.held.length ? (
        <ul className="pol-aud">
          {r.held.map((h, i) => (
            <li key={i}>{h}</li>
          ))}
        </ul>
      ) : (
        <p className="none-line">No delegation, token, or deputy.</p>
      )}
    </section>
  );
}

export function AdminAccess({ view: m }: { readonly view: Access }) {
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'shield' }} title="Access" actions={<Lookup m={m} />} />
      <p className="adm-sum">{m.sum}</p>
      {m.reach ? <Reach r={m.reach} /> : null}
      <AdmSec id="s-people" title="People" count={m.people.length}>
        <GovTable
          head={['Person', 'Rights', 'Teams', <span key="v" className="sr-only">Look through their eyes</span>]}
          rows={m.people.map((p) => [
            <>
              <a className="link" href={`/admin/people/${encodeURIComponent(p.id)}`}>
                <b>{p.name}</b>
              </a>
              <br />
              <span className="pol-from">{p.label}</span>
            </>,
            <Pills key="p" list={p.pills} />,
            p.teams,
            p.viewAs ? <ViewAs key="v" id={p.id} name={p.name} /> : null,
          ])}
          none="Nobody has signed in."
        />
      </AdmSec>
      <AdmSec id="s-teams" title="Teams" count={m.teams.length} note="A team can be named as approvers. Each member then approves as themselves.">
        <GovTable
          head={['Team', 'From', 'Members', 'Workspaces']}
          rows={m.teams.map((t) => [
            <>
              <b>{t.name}</b>
              <br />
              <span className="pol-from">team:{t.slug}</span>
            </>,
            t.from,
            t.members,
            t.workspaces,
          ])}
          none="No team. Teams come from the identity provider’s groups, or are kept here."
        />
      </AdmSec>
      <AdmSec id="s-grants" title="Grants" count={m.grants.length} note="Who can see or edit each team space. Change it on the space's Members tab.">
        <GovTable
          head={['Workspace', 'Role', 'To']}
          rows={m.grants.map((g) => [
            <a key="w" className="link" href={`/settings/spaces/${encodeURIComponent(g.slug)}#sp-members`}>
              {g.name}
            </a>,
            <Pill key="r" p={g.role === 'author' ? { text: 'Author', tone: 'info' } : { text: 'Viewer' }} />,
            <Named key="t" who={g.who} />,
          ])}
          none="No grant: every workspace is open to its owner alone."
        />
      </AdmSec>
      <AdmSec id="s-tokens" title="Tokens" count={m.tokens.length}>
        <GovTable
          head={['Token', 'Made by', 'Reaches', 'Last used', 'Expires']}
          rows={m.tokens.map((t) => [
            <>
              <b>{t.name}</b>
              <br />
              <span className="pol-from">{t.kind}</span>
            </>,
            <Named key="m" who={t.maker} />,
            t.reach,
            t.lastUsed,
            t.expires,
          ])}
          none="No live token."
        />
      </AdmSec>
      <AdmSec id="s-del" title="Standing delegations" count={m.delegations.length} note="What an agent may do on its own.">
        <GovTable
          head={['Delegation', 'Agent', 'For', 'Granted by', 'Over', 'May do alone', 'Ends']}
          rows={m.delegations.map((d) => [`delegations/${d.number}`, d.agent, <Named key="f" who={d.forPerson} />, <Named key="g" who={d.grantedBy} />, d.over, d.acts.join('; '), d.ends])}
          none="No standing delegation in force."
        />
      </AdmSec>
      <AdmSec id="s-dep" title="Deputies" count={m.deputies.length}>
        <Deputies list={m.deputies} none="No deputy in force." />
      </AdmSec>
    </div>
  );
}
