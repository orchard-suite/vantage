/**
 * Sprout's tools, the admin's page (ORC-0067): each personal template's
 * switch for the whole organization, at one version, and the workspace
 * templates installed into workspaces.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SwitchRow } from '../../../hub/src/web/tools.ts';
import { PageHeader } from '../kit/marks.tsx';
import { ToolTable } from '../kit/jobs.tsx';
import { AdminAct, cols } from '../kit/admin.tsx';
import { Switch } from '../kit/controls.tsx';
import { CallButton, CallForm, Note, Sec, useCall } from '../kit/settings.tsx';

const url = (template: string): string => `/api/v1/switches/${encodeURIComponent(template)}`;
const asks = (r: SwitchRow): string => `Turn ${r.title} on for everyone, at version ${r.offers}? Sprout then holds its tools for each person, as that person.`;

function SwitchActs({ r }: { readonly r: SwitchRow }) {
  const { busy, call } = useCall();
  const flip = (on: boolean): void => void call('PUT', url(r.template), on ? { on, version: r.offers } : { on }, on ? { confirm: asks(r) } : {});
  return (
    <>
      {r.behind ? <CallButton label={`Turn on version ${r.offers}`} method="PUT" url={url(r.template)} body={{ on: true, version: r.offers }} confirm={asks(r)} primary /> : null}
      <Switch on={r.on} label={`${r.title} for everyone`} disabled={busy || (!r.on && r.offers === null)} onFlip={flip} />
    </>
  );
}

export function AdminToolsView({ view: m }: { readonly view: ViewOf<'admin-tools'> }) {
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'wrench' }} title="Sprout's tools" sub={["The outside tools Sprout holds for a person, served at the runtime's gate. Every call is made as that person, never past what they may do.", m.summary]} />
      {m.notes.map((n, i) => (
        <p key={i} className="st-note st-over">
          {n}
        </p>
      ))}
      <Sec id="personal" title="For everyone" lead="A personal template names tools over one person's own things: their mail, their calendar, their files. One switch turns it on for the whole organization, at the version you read. A newer version serves nobody until you turn it on.">
        {m.personal.length ? (
          <div className="st-tbl" style={cols('minmax(0,1fr) 240px')}>
            {m.personal.map((r) => (
              <div key={r.template} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{r.title}</b>
                    {r.lines.map((l, i) => (
                      <small key={i}>{l}</small>
                    ))}
                  </span>
                </div>
                <div className="st-td end">
                  <SwitchActs r={r} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Note>The catalog offers no personal template.</Note>
        )}
      </Sec>
      <Sec id="workspaces" title="In a workspace" lead="A workspace template names a system a team uses. Installed into a workspace, it gives Sprout its tools for each person who belongs there. It starts off, and the workspace's owner turns it on.">
        {m.installs.length ? (
          <ToolTable rows={m.installs} more={(i) => <AdminAct label="Remove" method="DELETE" url={`/api/v1/installs/${encodeURIComponent(i.id)}`} tone="danger" confirm={`Remove ${i.template} from ${i.workspace}? Sprout holds its tools there no more.`} />} />
        ) : (
          <Note>No workspace template is installed.</Note>
        )}
        {m.offer ? (
          <CallForm className="st-jf" method="POST" url="/api/v1/installs" button="Install, off" body={(f) => ({ template: String(f.get('template') ?? ''), workspace: String(f.get('workspace') ?? '') })}>
            <label>
              <span>Template</span>
              <select className="field" name="template" required>
                {m.offer.templates.map((x) => (
                  <option key={x.name} value={x.name}>
                    {x.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Workspace</span>
              <select className="field" name="workspace" required>
                {m.offer.targets.map((w) => (
                  <option key={w.slug} value={w.slug}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          </CallForm>
        ) : (
          <Note>The catalog offers no workspace template to install.</Note>
        )}
      </Sec>
    </div>
  );
}
