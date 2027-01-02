/**
 * The sections of a space's settings that list what it holds: its members
 * and invites, its kinds of work, its connectors, its publications, and
 * who rules its records. Each control calls the same API as any client,
 * and the page reads again after it lands.
 */
import { Alert } from '../kit/alert.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MemberLine } from '../../../hub/src/web/space-settings-parts.ts';
import { DELETE_RULE_TEXT, ROLE_TEXT, spaceApi, type MemberRole } from '../../../hub/src/web/space-words.ts';
import type { DeleteRule } from '../../../hub/src/authz.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PersonFace, PersonLine, PersonName, SystemFace } from '../kit/marks.tsx';
import { MenuButton, Switch } from '../kit/controls.tsx';
import { CallButton, CallForm, Note, Row, Sec, useCall } from '../kit/settings.tsx';
import { PolicyForm, PolicyLines } from '../kit/policy.tsx';
import { cols } from '../kit/admin.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

type Space = ViewOf<'space-settings'>;
type Members = NonNullable<Space['members']>;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function RolePick({ slug, line }: { readonly slug: string; readonly line: MemberLine }) {
  const { call } = useCall();
  const pick = line.pick;
  if (!pick) return <span className="pill info">{ROLE_TEXT[line.role]}</span>;
  const api = spaceApi(slug);
  const choose = (v: string): void => {
    const role = v as MemberRole;
    void ('who' in pick ? call('PUT', `${api}/members`, { members: [{ who: pick.who, role }] }) : call('POST', `${api}/grants`, { role, subjectKind: 'org', subjectId: pick.org }));
  };
  return <MenuButton label={ROLE_TEXT[line.role]} ariaLabel={`Role for ${line.name}`} items={pick.roles.map((r) => ({ label: ROLE_TEXT[r], value: r, checked: r === line.role }))} onPick={choose} />;
}

function How({ line, author }: { readonly line: MemberLine; readonly author: boolean }) {
  const h = line.how;
  if ('owner' in h) return <span className="pill info">Owner</span>;
  if ('tree' in h)
    return (
      <>
        From the org chart: {h.tree}
        {author ? <small>A role set here is kept; the org chart stops changing it.</small> : null}
      </>
    );
  return <>{h.text}</>;
}

/** Whether a member may start builders here: a switch for whoever gives the right, and words for everyone else. */
function Starts({ line }: { readonly line: MemberLine }) {
  const { busy, call } = useCall();
  const s = line.starts;
  if ('always' in s) return <>Always</>;
  if (!s.flip) return <>{s.on ? 'Yes' : 'No'}</>;
  const { url, who } = s.flip;
  return <Switch on={s.on} disabled={busy} label={`${line.name} can start builders`} onFlip={(on) => void call('PUT', url, on ? { add: [who] } : { remove: [who] })} />;
}

function Invite({ slug, roles }: { readonly slug: string; readonly roles: readonly MemberRole[] }) {
  return (
    <CallForm className="st-make" method="POST" url={`${spaceApi(slug)}/invites`} button="Invite" body={(f) => ({ email: f.get('email'), role: f.get('role') })}>
      <label className="sr-only" htmlFor="inv-email">
        Email
      </label>
      <input className="field" id="inv-email" name="email" type="email" placeholder="Invite by email address" autoComplete="off" required />
      <label className="sr-only" htmlFor="inv-role">
        Role for the invite
      </label>
      <select className="field" id="inv-role" name="role" defaultValue="author">
        {roles.map((r) => (
          <option key={r} value={r}>
            {ROLE_TEXT[r]}
          </option>
        ))}
      </select>
      <p className="st-note">Someone who signed in here before gets access at once. Anyone else gets it the first time they sign in with that address.</p>
    </CallForm>
  );
}

function Deletes({ slug, d }: { readonly slug: string; readonly d: NonNullable<Members['deletes']> }) {
  const { call } = useCall();
  const rules = Object.keys(DELETE_RULE_TEXT) as DeleteRule[];
  return (
    <Row label="Who may delete diagrams" small={`The owner and Platform admins always can. A delete cannot be undone.${d.edit ? '' : ' Only the owner and Platform admins change this.'}`}>
      {d.edit ? (
        <MenuButton label={DELETE_RULE_TEXT[d.rule]} ariaLabel="Who may delete diagrams" items={rules.map((r) => ({ label: DELETE_RULE_TEXT[r], value: r, checked: r === d.rule }))} onPick={(v) => void call('PATCH', spaceApi(slug), { settings: { deleteDiagrams: v } }, { then: { say: 'Saved.' } })} />
      ) : (
        <span className="pill">{DELETE_RULE_TEXT[d.rule]}</span>
      )}
    </Row>
  );
}

export function MembersSec({ slug, m }: { readonly slug: string; readonly m: Members }) {
  return (
    <Sec id="sp-members" title="Members" count={plural(m.count, 'member')}>
      {m.team ? <Invite slug={slug} roles={m.roles} /> : <Note>This is a personal space. Make a team space to work with other people.</Note>}
      {m.door ? <Note>Members file requests here. So does anyone who can file requests, and that role opens nothing else in this space. A stakeholder also reads the open requests and the roadmap, and the owner's managers are stakeholders.{m.door.orgFiles ? ' Everyone in the organization can file now: remove that row to close the door to them.' : ''}</Note> : null}
      <div className="st-tbl" style={MEMBER_COLS}>
        <div className="st-tr h">
          <span>Member</span>
          <span>How they are in</span>
          <span>Role</span>
          <span>Can start builders</span>
          <span />
        </div>
        {m.rows.map((x) => (
          <div key={x.key} className="st-tr">
            <div className="st-td">
              {x.face === 'user' ? (
                <PersonFace who={toWho(x.who ?? x.name)} size="lg" />
              ) : (
                <span className="st-ic" aria-hidden="true">
                  <Icon name={x.face === 'team' ? 'users' : 'org'} size={14} />
                </span>
              )}
              <span className="st-who">
                <b>{x.face === 'user' ? <PersonName who={x.who ?? x.name}>{x.name}</PersonName> : x.name}</b>
                <small>{x.detail}</small>
              </span>
            </div>
            <div className="st-td" data-l="In by">
              <How line={x} author={m.author} />
            </div>
            <div className="st-td" data-l="Role">
              <RolePick slug={slug} line={x} />
            </div>
            <div className="st-td" data-l="Can start builders">
              <Starts line={x} />
            </div>
            <div className="st-td end">{x.remove ? <CallButton label={x.remove.label} method="DELETE" url={x.remove.url} {...(x.remove.confirm ? { confirm: x.remove.confirm } : {})} /> : null}</div>
          </div>
        ))}
      </div>
      <Note>Someone who can start builders can have agents build this space's work. Anyone else who can edit asks first, and someone who can start says yes. {m.gives ? 'Only someone who can edit may be given this.' : 'The owner and Platform admins say who can.'}</Note>
      {m.deletes ? <Deletes slug={slug} d={m.deletes} /> : null}
    </Sec>
  );
}

export function KindsSec({ slug, k }: { readonly slug: string; readonly k: NonNullable<Space['kinds']> }) {
  const add = k.add ? (
    <a className="btn sm" href={`/w/${encodeURIComponent(slug)}/flow/new`}>
      <Icon name="plus" size={14} />
      Add a work type
    </a>
  ) : undefined;
  return (
    <Sec id="sp-kinds" title="Work types" lead="Each work type has its own steps." {...(add ? { act: add } : {})}>
      {k.list.length ? (
        <div className="st-cards">
          {k.list.map((x) => (
            <div key={x.address} className="st-card">
              <div className="hd">
                <span className="ring" aria-hidden="true" />
                <div>
                  <b>
                    <KeyChip k={x.address} href={`/w/${encodeURIComponent(slug)}?tab=work&kind=${encodeURIComponent(x.address.slice(x.address.indexOf('/') + 1))}`} /> {x.name}
                  </b>
                  <small>{plural(x.items, 'item')}</small>
                </div>
              </div>
              <div className="ft">
                <span className="sp" />
                {x.document ? (
                  <a className="btn sm" href={x.document}>
                    Its definition
                  </a>
                ) : null}
                <a className="btn sm" href={x.flow}>
                  Open the flow editor
                </a>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No work types yet. Each work type has its own steps.</Note>
      )}
    </Sec>
  );
}

const Stat = ({ n, label }: { readonly n: number; readonly label: string }) => (
  <span>
    <b className="st-num">{n}</b> {label}
  </span>
);

export function ConnectorsSec({ c }: { readonly c: NonNullable<Space['connectors']> }) {
  return (
    <Sec id="sp-connectors" title="Connectors" count={c.cards.length ? String(c.cards.length) : ''} lead={`Outside data that keeps this space's diagrams true.${c.approval ? ' An admin approves each new one.' : ''}`}>
      {c.cards.length ? (
        <div className="st-cards">
          {c.cards.map((s) => (
            <div key={s.id} className="st-card">
              <div className="hd">
                <SystemFace name={s.connector} size="lg" />
                <div>
                  <b>{s.name}</b>
                  <small>
                    {s.line}. Signs in as the app <span className="st-mono">{s.clientId}</span>.
                  </small>
                </div>
              </div>
              <div className="ft">
                <Stat n={s.counts.entities} label="boxes" />
                <Stat n={s.counts.relations} label="arrows" />
                <Stat n={s.counts.bound} label={s.counts.bound === 1 ? 'diagram' : 'diagrams'} />
              </div>
              {s.deployments ? (
                <div className="ft">
                  <span>{s.deployments}</span>
                </div>
              ) : null}
              {s.error ? (
                <Alert tone="bad" closable={false}>
                  {s.error}
                </Alert>
              ) : null}
              <div className="ft">
                <span className={`pill${s.pill.tone ? ` ${s.pill.tone}` : ''}`}>{s.pill.text}</span>
                <span>{s.last}</span>
                <span>{s.runs}</span>
                <span className="sp" />
                {s.run ? <CallButton label="Run now" method="POST" url={s.run} then={{ say: 'Started. Reload to see the result.' }} /> : null}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Note>No connectors yet. Ask your agent to add one.</Note>
      )}
    </Sec>
  );
}

export function PublicationsSec({ p }: { readonly p: NonNullable<Space['publications']> }) {
  return (
    <Sec id="sp-pubs" title="Publications" count={p.lines.length ? String(p.lines.length) : ''} lead={`Where this space's work is shared outside Vantage.${p.approval ? ' An admin approves each new one.' : ''}`}>
      {p.lines.length ? (
        <div className="st-tbl">
          <div className="st-tr h">
            <span>What</span>
            <span>Where</span>
            <span>Last</span>
            <span />
          </div>
          {p.lines.map((x) => (
            <div key={x.id} className="st-tr">
              <div className="st-td">
                <SystemFace name={x.target} />
                <span className="st-who">
                  <b>{x.name}</b>
                  <small>{x.what}</small>
                </span>
              </div>
              <div className="st-td" data-l="To">
                {x.to}
              </div>
              <div className="st-td" data-l="Last">
                <span className={`pill${x.pill.tone ? ` ${x.pill.tone}` : ''}`} {...(x.pill.title ? { title: x.pill.title } : {})}>
                  {x.pill.text}
                </span>
              </div>
              <div className="st-td end">{x.run ? <CallButton label={x.run.label} method="POST" url={x.run.url} then={{ say: 'Started. Reload to see the result.' }} /> : null}</div>
            </div>
          ))}
        </div>
      ) : (
        <Note>Nothing is published from here yet. Ask your agent to set one up.</Note>
      )}
    </Sec>
  );
}

const AUDIENCE_ROLE = { owner: 'Owner', author: 'Author', viewer: 'Viewer', stakeholder: 'Stakeholder', 'desk agent': 'Works the desk', 'desk manager': 'Runs the desk', 'desk reader': "Reads the desk's numbers" } as const;

export function AuthoritySec({ a }: { readonly a: NonNullable<Space['authority']> }) {
  return (
    <Sec id="sp-authority" title="Authority" className="pol" lead="Who rules this space's decision records: who accepts, declines, supersedes, and retires them. A person who does not rule writes proposals, and the hub refuses anything more.">
      <div className="st-pad st-wrapped">
        <p className="pol-now">
          <span className="caps">Rules its records now</span>{' '}
          {a.rulers.length ? (
            a.rulers.join(', ')
          ) : (
            <>
              <b>Nobody</b>: its policy names no one who can rule, so proposals wait forever
            </>
          )}
        </p>
        {a.lineRulers ? <p className="sec-note">A record that sets a line in a standard is ruled by {a.lineRulers.length ? a.lineRulers.join(', ') : 'nobody'}.</p> : null}
        <PolicyLines fields={a.fields} />
        {a.locked ? (
          <p className="none-line">{a.locked}</p>
        ) : a.canEdit ? (
          <>
            <h3 className="pol-h">This space's own policy</h3>
            <p className="sec-note">Set only what differs from the layers above; an empty field takes theirs. Preview names who gains and who loses the right to rule.</p>
            <PolicyForm layer={a.layer} own={a.own} />
          </>
        ) : (
          <p className="sec-note">Its owner or an admin changes this space's policy.</p>
        )}
        <h3 className="pol-h">Who reads and writes it</h3>
        {a.audience.length ? (
          <ul className="pol-aud">
            {a.audience.map((x) => (
              <li key={`${x.role}:${x.who}`}>
                <span className={`pill${x.role === 'owner' ? ' info' : ''}`}>{AUDIENCE_ROLE[x.role]}</span> <PersonLine who={toWho(x.who)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">Only its owner.</p>
        )}
      </div>
    </Sec>
  );
}

const MEMBER_COLS = cols('minmax(0,2fr) minmax(0,1.4fr) 152px minmax(0,.8fr) 84px');
