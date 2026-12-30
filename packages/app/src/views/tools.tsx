/**
 * Sprout's tools, a tab of the Sprout room (ORC-0067, VAN-5048): each personal template's
 * switch for the whole organization, at one version, and the workspace
 * templates installed into workspaces, each with the tools it holds, then
 * every tool on the runtime's shelf (ORC-1023).
 */
import { Alert } from '../kit/alert.tsx';
import { useState } from 'react';
import type { ToolCheck } from '../../../hub/src/live/check.ts';
import type { SwitchRow, ToolsPage } from '../../../hub/src/web/tools.ts';
import { send } from '../lib/api.ts';
import { HeldTools } from '../kit/held-tools.tsx';
import { ToolTable } from '../kit/jobs.tsx';
import { AdminAct, cols } from '../kit/admin.tsx';
import { Switch } from '../kit/controls.tsx';
import { CallButton, CallForm, Note, Sec, useCall } from '../kit/settings.tsx';

const url = (template: string): string => `/api/v1/switches/${encodeURIComponent(template)}`;
const asks = (r: SwitchRow): string => `Turn ${r.title} on for everyone, at version ${r.offers}? Sprout then holds its tools for each person, as that person.`;

/** What Check as me says: the tools held and the sign-in, or why not. */
function checked(c: ToolCheck): string {
  if (!c.ok) return `Not held: ${c.why}`;
  return `Held: ${c.tools.join(', ')}. ${c.signedIn ? 'You are signed in for it.' : 'You have not signed in for it yet; your first call says how.'}`;
}

/** Check as me: opens your own session, as a conversation would, and says what the runtime holds for you. */
function CheckAsMe({ template }: { readonly template: string }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ readonly ok: boolean; readonly text: string } | undefined>(undefined);
  const check = async (): Promise<void> => {
    setBusy(true);
    try {
      const c = await send<ToolCheck>('POST', `${url(template)}/check`);
      setSaid({ ok: c.ok, text: checked(c) });
    } catch (e) {
      setSaid({ ok: false, text: e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="st-check">
      <button className="btn sm" type="button" disabled={busy} onClick={() => void check()}>
        Check as me
      </button>
      {said ? (
        <small className={said.ok ? 'ok' : 'bad'} role="status">
          {said.text}
        </small>
      ) : null}
    </span>
  );
}

function SwitchActs({ r }: { readonly r: SwitchRow }) {
  const { busy, call } = useCall();
  const flip = (on: boolean): void => void call('PUT', url(r.template), on ? { on, version: r.offers } : { on }, on ? { confirm: asks(r) } : {});
  return (
    <>
      {r.behind ? <CallButton label={`Turn on version ${r.offers}`} method="PUT" url={url(r.template)} body={{ on: true, version: r.offers }} confirm={asks(r)} primary /> : null}
      <Switch on={r.on} label={`${r.title} for everyone`} disabled={busy || (!r.on && r.offers === null)} onFlip={flip} />
      {r.on ? <CheckAsMe template={r.template} /> : null}
    </>
  );
}

/** Sprout's tools, the tools tab of the Sprout room: what is on, then each personal template's switch and the workspace templates. */
export function ToolsBody({ m }: { readonly m: ToolsPage }) {
  return (
    <>
      <p className="sec-note">The outside tools Sprout has for a person. Every call is made as that person, never past what they may do. {m.summary}</p>
      {m.notes.map((n, i) => (
        <Alert key={i} tone="warn">
          {n}
        </Alert>
      ))}
      <Sec id="personal" title="For everyone" lead="A personal template names tools over one person's own things: their mail, their calendar, their files. One switch turns it on for the whole organization, at the version you read. A newer version waits for your yes, and the one you turned on serves until then.">
        {m.personal.length ? (
          <div className="st-tbl" style={cols('minmax(0,1fr) 300px')}>
            {m.personal.map((r) => (
              <div key={r.template} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{r.title}</b>
                    {r.lines.map((l, i) => (
                      <small key={i}>{l}</small>
                    ))}
                    <HeldTools rows={r.holds} />
                  </span>
                </div>
                <div className="st-td end">
                  <SwitchActs r={r} />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Note>The runtime runs no personal template.</Note>
        )}
      </Sec>
      <Sec id="workspaces" title="In a space" lead="A space template names a system a team uses. Installed into a space, it gives Sprout its tools for each person who belongs there. It starts off, and the space's owner turns it on.">
        {m.installs.length ? (
          <ToolTable rows={m.installs} more={(i) => <AdminAct label="Remove" method="DELETE" url={`/api/v1/installs/${encodeURIComponent(i.id)}`} tone="danger" confirm={`Remove ${i.template} from ${i.workspace}? Sprout holds its tools there no more.`} />} />
        ) : (
          <Note>No space template is installed.</Note>
        )}
        {m.spaces.length ? (
          <div className="st-tbl" style={cols('minmax(0,1fr)')}>
            {m.spaces.map((s) => (
              <div key={s.name} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{s.title}</b>
                    <small>An install of it gives a space these tools.</small>
                    <HeldTools rows={s.holds} />
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : null}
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
              <span>Space</span>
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
          <Note>The runtime runs no space template to install.</Note>
        )}
      </Sec>
      <Sec id="shelf" title="Every tool" lead="Each tool any agent here can hold, and its levels. A level holds every level before it. The runtime keeps this list: a tool is added or changed there, never here." {...(m.shelf ? { count: m.shelf.length } : {})}>
        {m.shelf?.length ? (
          <div className="st-tbl" style={cols('minmax(0,1fr) minmax(0,1fr) minmax(0,2fr)')}>
            <div className="st-tr h">
              <span>Tool</span>
              <span>Product</span>
              <span>Levels</span>
            </div>
            {m.shelf.map((t) => (
              <div key={t.tool} className="st-tr">
                <div className="st-td">
                  <span className="st-who">
                    <b>{t.tool}</b>
                    {t.lines.map((l) => (
                      <small key={l}>{l}</small>
                    ))}
                  </span>
                </div>
                <div className="st-td" data-l="Product">
                  {t.product}
                </div>
                <div className="st-td" data-l="Levels">
                  <ul className="st-holds">
                    {t.levels.map((l) => (
                      <li key={l.name}>
                        <span>
                          <b>{l.name}</b>: {l.does}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Note>{m.shelf ? 'The runtime has no tool.' : 'The runtime has not told this hub its tools yet.'}</Note>
        )}
      </Sec>
    </>
  );
}
