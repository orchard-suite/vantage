/**
 * The Hub settings room (VAN-5048 point 4), by tab: approvals and limits,
 * which show who a change touches before it saves; the workspaces pinned
 * for everyone (VAN-5012); who the notices reach (VAN-6004); the defaults
 * for everyone's preferences; and how work items are written (VAN-3150).
 * The hub's model carries every value; each form calls the admin API.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { HubSettings } from '../../../hub/src/hub-settings.ts';
import type { Touch } from '../../../hub/src/hub-settings-touches.ts';
import type { DefaultRow } from '../../../hub/src/web/hub-settings-room.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Switch } from '../kit/controls.tsx';
import { HubSettingsHead } from './sprout-tabs.tsx';
import { Row, Sec, useCall } from '../kit/settings.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { WritingForm, writingAbout } from './admin-writing.tsx';
import { OrgVoice } from './team-voice.tsx';
import { EmptyForm, emptyAbout } from './admin-empty.tsx';

type Model = ViewOf<'admin-hub'>;

type Num = { readonly label: string; readonly unit: string; readonly min: number; readonly max: number; readonly step: number };

/** The deployment's value beside a field, or that the field follows it. */
function Was({ now, deployment, unit = '' }: { readonly now: unknown; readonly deployment: number | boolean; readonly unit?: string }) {
  const word = typeof deployment === 'boolean' ? (deployment ? 'on' : 'off') : `${deployment}${unit ? ` ${unit}` : ''}`;
  return <>{now === deployment ? "The deployment's value" : `The deployment says ${word}`}</>;
}

function NumberRow({ f, value, deployment, set }: { readonly f: Num; readonly value: number; readonly deployment: number; readonly set: (n: number) => void }) {
  return (
    <Row label={f.label} small={<Was now={value} deployment={deployment} unit={f.unit} />}>
      <input className="field hs-num" type="number" min={f.min} max={f.max} step={f.step} aria-label={`${f.label}, in ${f.unit}`} value={value} onChange={(e) => set(Number(e.target.value))} />
    </Row>
  );
}

/** The hub's approvals, keeping, and Sprout caps. Save first asks what the change touches and shows it; only then does it save. */
function PolicyForm({ m }: { readonly m: Model }) {
  const d = m.policy.deployment;
  const [s, setS] = useState<HubSettings>(m.policy.settings);
  const [touches, setTouches] = useState<readonly Touch[] | null>(null);
  const [asking, setAsking] = useState(false);
  const { say } = useActs();
  const { busy, call } = useCall();
  const edit = (change: (x: HubSettings) => HubSettings): void => {
    setS(change);
    setTouches(null);
  };
  const look = async (): Promise<void> => {
    setAsking(true);
    try {
      const r = await send<{ touches: Touch[]; changed: string[] }>('PUT', m.policy.url, { settings: s, dry: true });
      if (!r.changed.length) say('Nothing changed.');
      else setTouches(r.touches);
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
    } finally {
      setAsking(false);
    }
  };
  return (
    <>
      <Sec id="approvals" title="Approvals" about={<>While one is on, a new or changed connector or publication sends nothing until an admin approves it in <a href="/admin/connectors">Connectors</a>. One that carries a key, or that Vantage runs itself, always waits.</>}>
        <Row label="Connectors wait for an admin" small={<Was now={s.approvals.connectors} deployment={d.approvals.connectors} />}>
          <Switch on={s.approvals.connectors} label="Connectors wait for an admin" onFlip={(on) => edit((x) => ({ ...x, approvals: { ...x.approvals, connectors: on } }))} />
        </Row>
        <Row label="Publications wait for an admin" small={<Was now={s.approvals.publications} deployment={d.approvals.publications} />}>
          <Switch on={s.approvals.publications} label="Publications wait for an admin" onFlip={(on) => edit((x) => ({ ...x, approvals: { ...x.approvals, publications: on } }))} />
        </Row>
      </Sec>
      <Sec id="keeping" title="Keeping" lead="What the nightly cleanup and purge keep. What is kept, in the menu, shows what they let go of.">
        <NumberRow f={{ label: 'Versions each document keeps', unit: 'versions', min: 1, max: 1000, step: 1 }} value={s.keeping.versions} deployment={d.keeping.versions} set={(n) => edit((x) => ({ ...x, keeping: { ...x.keeping, versions: n } }))} />
        <NumberRow f={{ label: 'Days a deleted space waits for its purge', unit: 'days', min: 0, max: 365, step: 1 }} value={s.keeping.purge_grace_days} deployment={d.keeping.purge_grace_days} set={(n) => edit((x) => ({ ...x, keeping: { ...x.keeping, purge_grace_days: n } }))} />
      </Sec>
      <Sec id="listeners" title="Listeners" lead="The Vantage plugin sets up a listener on each person's machine. When an answer on the hub ends a session's wait, the listener goes on with that session. Only an admin turns it off: here for everyone, or for one person in People.">
        <Row label="Listeners go on with sessions" small={<Was now={s.listeners.on} deployment={d.listeners.on} />}>
          <Switch on={s.listeners.on} label="Listeners go on with sessions" onFlip={(on) => edit((x) => ({ ...x, listeners: { on } }))} />
        </Row>
      </Sec>
      {touches ? (
        <section className="hs-touch" aria-labelledby="hs-touch-h">
          <h3 id="hs-touch-h">Before it saves, this change touches</h3>
          <ul>
            {touches.map((t, i) => (
              <li key={i}>
                <b>{t.what}</b> {t.line}
              </li>
            ))}
          </ul>
          <div className="hs-acts">
            <button type="button" className="btn primary sm" disabled={busy} onClick={() => void call('PUT', m.policy.url, { settings: s }).then((ok) => ok && setTouches(null))}>
              Save
            </button>
            <button type="button" className="btn ghost sm" onClick={() => setTouches(null)}>
              Not yet
            </button>
          </div>
        </section>
      ) : (
        <div className="hs-acts">
          <button type="button" className="btn primary" disabled={asking} onClick={() => void look()}>
            Review and save
          </button>
        </div>
      )}
      <Sec id="deployment" title="Set by the deployment" lead="The deployment sets these in its settings, not here.">
        <dl className="rules">
          {m.rules.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </Sec>
    </>
  );
}

type Pin = { readonly key: number; readonly workspace: string; readonly at: number };

/** The organization's pins: each workspace at its position among a person's own favorites, and whether a person may hide one. */
function FavoritesForm({ m }: { readonly m: Model }) {
  const first = m.targets[0]?.slug ?? '';
  const [pins, setPins] = useState<Pin[]>(() => m.favorites.pinned.map((p, i) => ({ key: i, workspace: p.workspace, at: p.at })));
  const [hideable, setHideable] = useState(m.favorites.hideable);
  const [next, setNext] = useState(m.favorites.pinned.length);
  const { busy, call } = useCall();
  const set = (key: number, change: Partial<Pin>): void => setPins((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));
  return (
    <Sec id="pins" title="Pinned for everyone" lead="A pinned space sits in the Favorites of everyone who may open it, at the position you set: 0 is first, before a person's own favorites. People cannot remove a pin unless you let them hide one. It stays in their Spaces list too.">
      <form
        className="fav-form"
        onSubmit={(e) => {
          e.preventDefault();
          void call('PUT', '/api/v1/favorites', { pinned: pins.map((p) => ({ workspace: p.workspace, at: p.at })), hideable });
        }}
      >
        <ol className="fav-pins">
          {pins.map((p) => (
            <li key={p.key} className="fav-pin">
              <select className="field" aria-label="Pinned space" value={p.workspace} onChange={(e) => set(p.key, { workspace: e.target.value })}>
                {m.targets.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.name} ({t.slug})
                  </option>
                ))}
              </select>
              <label className="fav-at">
                Position <input className="field" type="number" min={0} max={1000} step={1} value={p.at} onChange={(e) => set(p.key, { at: Number(e.target.value) || 0 })} />
              </label>
              <button type="button" className="btn ghost sm" onClick={() => setPins((list) => list.filter((x) => x.key !== p.key))}>
                Remove
              </button>
            </li>
          ))}
        </ol>
        {pins.length ? null : <p className="none-line">Nothing pinned.</p>}
        <div className="fav-foot">
          <button
            type="button"
            className="btn sm"
            onClick={() => {
              setPins((list) => [...list, { key: next, workspace: first, at: 0 }]);
              setNext(next + 1);
            }}
          >
            Pin a space
          </button>
          <label className="fav-hide">
            <input type="checkbox" checked={hideable} onChange={(e) => setHideable(e.target.checked)} /> People may hide a pinned space
          </label>
          <button className="btn primary sm" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Sec>
  );
}

/** Who the organization's notices reach: everyone, or only the people named while the hub rolls out. */
function NoticesForm({ m }: { readonly m: Model }) {
  const [only, setOnly] = useState(m.notices.only !== null);
  const [list, setList] = useState((m.notices.only ?? []).join('\n'));
  const { busy, call } = useCall();
  const named = list.split(/[\s,]+/).map((a) => a.trim()).filter(Boolean);
  return (
    <Sec id="notices" title="Who the notices reach" lead="While you roll the hub out, its notices may reach only the people you name. Anyone else is neither told in their inbox nor sent anything, and nothing held back is sent later.">
      <div className="hs-reach" role="radiogroup" aria-label="Who the notices reach">
        <label>
          <input type="radio" name="reach" checked={!only} onChange={() => setOnly(false)} /> Everyone
        </label>
        <label>
          <input type="radio" name="reach" checked={only} onChange={() => setOnly(true)} /> Only the people named here
        </label>
      </div>
      {only ? (
        <div className="st-pad">
          <textarea className="field hs-list" aria-label="Addresses, one a line" rows={Math.max(4, named.length + 1)} placeholder="ada@example.com" value={list} onChange={(e) => setList(e.target.value)} />
          <small className="hs-count">{named.length === 1 ? '1 person' : `${named.length} people`}</small>
        </div>
      ) : null}
      <div className="hs-acts">
        <button type="button" className="btn primary sm" disabled={busy || (only && !named.length)} onClick={() => void call('PUT', '/api/v1/admin/notices', { only: only ? named : null }, { then: { say: 'Saved.' } })}>
          Save
        </button>
      </div>
    </Sec>
  );
}

/** The space that takes what people report with Tell an admin; people see the button only while one does. */
function ReportsForm({ m }: { readonly m: Model }) {
  const { busy, call } = useCall();
  const { to, places } = m.reports;
  return (
    <Sec id="reports" title="Where problems go" lead="When a tool gives a person trouble, they press Tell an admin, and it becomes their request in this space.">
      <Row label="Space that takes reports" small={places.length ? 'A shared space with a request list that everyone may ask in' : 'No space here has a request list that everyone may ask in, so people see no button'}>
        {places.length ? (
          <select className="field" aria-label="Space that takes reports" disabled={busy} value={to ?? ''} onChange={(e) => void call('PUT', '/api/v1/admin/reports', { space: e.target.value })}>
            {to ? null : <option value="">Pick one</option>}
            {places.map((w) => (
              <option key={w.slug} value={w.slug}>
                {w.name}
              </option>
            ))}
          </select>
        ) : null}
      </Row>
    </Sec>
  );
}

/** A preference's default for everyone who never set their own; the first choice follows the hub's own. */
function DefaultField({ row }: { readonly row: DefaultRow }) {
  const { busy, call } = useCall();
  const at = row.set === null ? '' : String(row.choices.findIndex((c) => c.value === row.set));
  return (
    <Row label={row.label} small={row.set === null ? 'Follows the hub' : 'Set for everyone'}>
      <select
        className="field"
        aria-label={row.label}
        disabled={busy}
        value={at}
        onChange={(e) => {
          const i = e.target.value;
          const choice = row.choices[Number(i)];
          void (i === '' || !choice ? call('DELETE', `/api/v1/admin/prefs/${encodeURIComponent(row.name)}`) : call('PUT', '/api/v1/admin/prefs', { [row.name]: choice.value }));
        }}
      >
        <option value="">The hub's default: {row.fallback}</option>
        {row.choices.map((c, i) => (
          <option key={String(c.value)} value={String(i)}>
            {c.label}
          </option>
        ))}
      </select>
    </Row>
  );
}

function DefaultsForm({ m }: { readonly m: Model }) {
  const set = m.defaults.filter((d) => d.set !== null).length;
  return (
    <Sec id="defaults" title="Defaults for everyone" {...(set ? { count: set } : {})} lead={<>What each person sees until they pick their own in <a href="/settings/preferences">Preferences</a>. A person's own pick wins.</>}>
      {m.defaults.map((row) => (
        <DefaultField key={row.name} row={row} />
      ))}
    </Sec>
  );
}

export function AdminHub({ view: m }: { readonly view: Model }) {
  return (
    <div className="adm hs">
      <HubSettingsHead tabs={m.tabs} about={m.tab === 'writing' ? writingAbout(m.custom) : m.tab === 'empty' ? emptyAbout(m.empty) : undefined} />
      {m.tab === 'policy' ? <PolicyForm m={m} /> : null}
      {m.tab === 'pins' ? <FavoritesForm m={m} /> : null}
      {m.tab === 'notices' ? <NoticesForm m={m} /> : null}
      {m.tab === 'notices' ? <ReportsForm m={m} /> : null}
      {m.tab === 'defaults' ? <DefaultsForm m={m} /> : null}
      {m.tab === 'writing' ? <WritingForm writing={m.writing} custom={m.custom} /> : null}
      {m.tab === 'writing' && m.voice ? <OrgVoice m={m.voice} /> : null}
      {m.tab === 'empty' ? <EmptyForm changes={m.empty} /> : null}
    </div>
  );
}
