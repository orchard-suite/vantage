/**
 * The admin console's sections that span the deployment: the Overview,
 * Workspaces (or what a search found), People, Connectors and
 * publications, and Hub settings with the organization's pins (VAN-5012).
 * The hub's models carry every number; each button calls the admin API.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { PageHeader } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { navigate } from '../lib/router.ts';
import { useCall } from '../kit/settings.tsx';
import { AdmSec, cols, DiskWhole, Flows, Named, PeopleList, Pill, Treemap, WsList } from '../kit/admin.tsx';

export function AdminOverview({ view: m }: { readonly view: ViewOf<'admin-overview'> }) {
  const a = m.acts;
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'layers' }} title="Overview" sub={['How the hub is used, and what needs an admin first.']} />
      <div className="st-health" role="status">
        <b>{m.health.words}</b>
        {m.health.parts.map((p) => (
          <span key={p.text} className={`st-hp ${p.tone}`}>
            <i aria-hidden="true" />
            {p.text}
          </span>
        ))}
        <small>Response times go to the telemetry collector; this process does not keep them.</small>
      </div>
      <p className="st-stats">
        {m.stats.map((s) => (
          <a key={s.label} href={s.href} className="link">
            <b>{s.n}</b>
            {s.label}
          </a>
        ))}
      </p>
      <div className="st-grid">
        <div className="st-panel">
          <h3>
            Who acts on work<small>Acts on items per day, {a.span}</small>
          </h3>
          <div className="st-big">
            {a.big}
            {a.today ? <small>{a.today}</small> : null}
          </div>
          <div className="st-bars" role="img" aria-label={a.label}>
            {a.bars.map((b, i) => (
              <i key={i} style={{ height: `${b.pct}%` }} title={b.title}>
                <b className="a" style={{ flex: b.agents }} />
                <b className="t" style={{ flex: b.tokens }} />
                <b className="p" style={{ flex: b.people }} />
              </i>
            ))}
          </div>
          <div className="st-axis">
            <span>{a.ends[0]}</span>
            <span>{a.ends[1]}</span>
          </div>
          <div className="st-key">
            <span>In {a.span}:</span>
            <span>
              <i className="st-k-people" />
              People {a.totals.people}
            </span>
            <span>
              <i className="st-k-agents" />
              Agents {a.totals.agents}
            </span>
            <span>
              <i className="st-k-tokens" />
              Tokens {a.totals.tokens}
            </span>
          </div>
          {a.apart ? <p className="st-note">{a.apart}</p> : null}
        </div>
        <div className="st-panel">
          <h3>
            What the disk holds<small>{m.disk.total}</small>
          </h3>
          <DiskWhole d={m.disk} />
          <p className="st-note">Rendered pictures rebuild from their diagrams, so they can be cleared at any time.</p>
        </div>
      </div>
      <div className="st-cols">
        <div className="st-stack">
          <h2 className="st-hsec">
            Needs an admin first {m.needs.count ? <span className="n">{m.needs.count}</span> : null}
            <span className="sp" />
            <a className="btn sm" href="/admin/governance">
              All findings
            </a>
          </h2>
          {m.needs.lines.length ? (
            <div className="st-tbl">
              {m.needs.lines.map((n, i) => (
                <div key={i} className="st-find">
                  <span className={`st-dot ${n.severity}`} aria-label={n.severity} />
                  <div>
                    <b>{n.title}</b>
                    <small>{n.detail}</small>
                  </div>
                  <a className="btn sm" href={n.href}>
                    {n.button}
                  </a>
                </div>
              ))}
            </div>
          ) : (
            <p className="st-note">Nothing needs an admin now.</p>
          )}
        </div>
        <div className="st-stack">
          <h2 className="st-hsec">Recent admin acts</h2>
          {m.recent.length ? (
            <div className="st-tbl" style={cols('minmax(0,1fr) auto')}>
              {m.recent.map((r, i) => (
                <div key={i} className="st-tr">
                  <div className="st-td">
                    <span>
                      <Named who={r.who} /> {r.what}
                      {r.target ? (
                        <>
                          {' '}
                          <b>{r.target}</b>
                        </>
                      ) : null}
                    </span>
                  </div>
                  <div className="st-td end">
                    <Time at={r.at}>{r.when}</Time>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="st-note">No admin acts yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** The box that finds a workspace, a person, or a diagram; it opens Workspaces with what was asked. */
function FindBox({ q }: { readonly q: string }) {
  return (
    <form
      className="adm-find"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const v = String(new FormData(e.currentTarget).get('q') ?? '').trim();
        navigate(v ? `/admin/workspaces?q=${encodeURIComponent(v)}` : '/admin/workspaces');
      }}
    >
      <label className="sr-only" htmlFor="adm-q">
        Find a workspace, person, or diagram
      </label>
      <input className="field" id="adm-q" name="q" type="search" placeholder="Find anything" defaultValue={q} autoComplete="off" />
      <button className="btn sm">Find</button>
    </form>
  );
}

export function AdminWorkspaces({ view: m }: { readonly view: ViewOf<'admin-workspaces'> }) {
  if ('find' in m) {
    const f = m.find;
    return (
      <div className="adm">
        <PageHeader tile={{ form: 'search' }} title={`Found for “${f.query}”`} sub={[<a key="b" className="link" href="/admin/workspaces">Back to every workspace</a>]} actions={<FindBox q={f.query} />} />
        <AdmSec title="Workspaces" count={f.workspaces.length}>
          <WsList rows={f.workspaces} />
        </AdmSec>
        <AdmSec title="People" count={f.people.length}>
          <PeopleList rows={f.people} />
        </AdmSec>
        <AdmSec title="Diagrams" count={f.diagrams.length}>
          {f.diagrams.length ? (
            <ul className="found">
              {f.diagrams.map((d) => (
                <li key={d.href}>
                  <a className="link" href={d.href}>
                    <b>{d.name}</b>
                  </a>
                  <span>
                    in{' '}
                    <a className="link" href={d.space.href}>
                      {d.space.name}
                    </a>
                    {d.maker ? (
                      <>
                        , made by <Named who={d.maker} />
                      </>
                    ) : null}
                    , changed {d.changed}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="none-line">No diagram names hold those words.</p>
          )}
        </AdmSec>
      </div>
    );
  }
  return (
    <div className="adm">
      <PageHeader
        tile={{ form: 'icon', icon: 'spaces' }}
        title="Workspaces"
        sub={[
          <span key="b">
            <b className="a-num">{m.total}</b> on disk
          </span>,
          `${m.count} workspace${m.count === 1 ? '' : 's'}`,
          `${m.diagrams} diagram${m.diagrams === 1 ? '' : 's'}`,
        ]}
        actions={<FindBox q="" />}
      />
      <DiskWhole d={m.disk} />
      {m.purging ? (
        <p className="attn">
          <a className="pill bad" href="#s-off">
            {m.purging} workspace{m.purging === 1 ? ' deleted, purges' : 's deleted, purge'} soon
          </a>
        </p>
      ) : null}
      <section className="adm-sec" aria-label="Map of the deployment">
        {m.map.tiles.length ? (
          <>
            <Treemap tiles={m.map.tiles} label="Workspaces sized by what they hold on disk" />
            <p className="map-key">
              <span>
                <i className="tone-team" />
                Team
              </span>
              <span>
                <i className="tone-personal" />
                Personal
              </span>
              <span>
                <i className="tone-off" />
                Archived or deleted
              </span>
              {m.map.rest ? <span>{m.map.rest}</span> : null}
            </p>
          </>
        ) : (
          <p className="none-here">
            <b>Nothing on disk yet.</b> The map fills as people save diagrams.
          </p>
        )}
      </section>
      <AdmSec id="s-ws" title="In service" count={m.live.length} note="Biggest first. People counts everyone who can open it. Your Spaces panel holds only what you own or were shared; every workspace in service is here.">
        <WsList rows={m.live} />
      </AdmSec>
      {m.off.length ? (
        <AdmSec id="s-off" title="Archived and deleted" count={m.off.length} note="Out of service: nobody sees these anywhere else, and nothing in them runs. Open one to restore it as it was.">
          <WsList rows={m.off} />
        </AdmSec>
      ) : null}
    </div>
  );
}

export function AdminPeople({ view: m }: { readonly view: ViewOf<'admin-people'> }) {
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'users' }} title="People" sub={[`${m.active} ${m.active === 1 ? 'person' : 'people'}`, m.granted ? 'Only admins and the people you let make team workspaces' : 'Anyone signed in may make team workspaces']} />
      <AdmSec id="s-people" title="Everyone who signed in" count={m.rows.length} note="Owns counts their workspaces, Diagrams what those hold, Made what they made anywhere. Also opens counts other people's workspaces a grant lets them into.">
        <PeopleList rows={m.rows} />
      </AdmSec>
    </div>
  );
}

export function AdminFlows({ view: m }: { readonly view: ViewOf<'admin-flows'> }) {
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'updown' }} title="Connectors and publications" sub={m.sub} />
      {m.needs.length ? (
        <p className="attn" aria-label="Needs you">
          {m.needs.map((n) => (
            <Pill key={n} p={{ text: n, tone: 'warn' }} />
          ))}
        </p>
      ) : null}
      <Flows m={m.flows} />
    </div>
  );
}

type Pin = { readonly key: number; readonly workspace: string; readonly at: number };

/** The organization's pins: each workspace at its position among a person's own favorites, and whether a person may hide one. */
function FavoritesForm({ m }: { readonly m: ViewOf<'admin-hub'> }) {
  const first = m.targets[0]?.slug ?? '';
  const [pins, setPins] = useState<Pin[]>(() => m.favorites.pinned.map((p, i) => ({ key: i, workspace: p.workspace, at: p.at })));
  const [hideable, setHideable] = useState(m.favorites.hideable);
  const [next, setNext] = useState(m.favorites.pinned.length);
  const { busy, call } = useCall();
  const set = (key: number, change: Partial<Pin>): void => setPins((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));
  return (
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
            <select className="field" aria-label="Pinned workspace" value={p.workspace} onChange={(e) => set(p.key, { workspace: e.target.value })}>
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
          Pin a workspace
        </button>
        <label className="fav-hide">
          <input type="checkbox" checked={hideable} onChange={(e) => setHideable(e.target.checked)} /> People may hide a pinned workspace
        </label>
        <button className="btn primary sm" disabled={busy}>
          Save
        </button>
      </div>
    </form>
  );
}

export function AdminHub({ view: m }: { readonly view: ViewOf<'admin-hub'> }) {
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'sliders' }} title="Hub settings" sub={['What the organization pins for everyone, and how this deployment is set.']} />
      <AdmSec id="s-favorites" title="Favorites for everyone" note="A pinned workspace sits in the Favorites of everyone who may open it, at the position you set: 0 is first, before a person's own favorites. People cannot remove a pin unless you let them hide one. It stays in their Spaces list too.">
        <FavoritesForm m={m} />
      </AdmSec>
      <AdmSec id="s-rules" title="How this hub is set" note="The deployment sets these in its settings, not here.">
        <dl className="rules">
          {m.rules.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </AdmSec>
    </div>
  );
}
