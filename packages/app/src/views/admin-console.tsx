/**
 * The admin console's sections that span the deployment, each a room the
 * Control room opens: Workspaces (or what a search found).
 * The hub's models carry every number; each button calls the admin API.
 */
import { Icon } from '../kit/icon.tsx';
import { usePhone } from '../frame/page-bar.ts';
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { PageHeader, InBar } from '../kit/marks.tsx';
import { navigate } from '../lib/router.ts';
import { useCall } from '../kit/settings.tsx';
import { AreasSection } from './admin-areas.tsx';
import { AdmSec, DiskWhole, Flows, Named, PeopleList, Pill, Treemap, WsList } from '../kit/admin.tsx';

/** The box that finds a workspace, a person, or a diagram; it opens Workspaces with what was asked. On a phone it opens from an icon in the top bar. */
function FindBox({ q }: { readonly q: string }) {
  const phone = usePhone();
  const [open, setOpen] = useState(q !== '');
  if (!phone) return <FindForm q={q} />;
  return (
    <>
      <InBar>
        <button type="button" className="btn tb-find" aria-label="Find a space, person, or diagram" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="search" size={18} />
        </button>
      </InBar>
      {open ? <FindForm q={q} /> : null}
    </>
  );
}

function FindForm({ q }: { readonly q: string }) {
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
        Find a space, person, or diagram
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
        <PageHeader tile={{ form: 'search' }} title={`Found for “${f.query}”`} sub={[<a key="b" className="link" href="/admin/workspaces">Back to every space</a>]} actions={<FindBox q={f.query} />} />
        <AdmSec title="Spaces" count={f.workspaces.length}>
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
        title="Spaces"
        sub={[
          <span key="b">
            <b className="a-num">{m.total}</b> on disk
          </span>,
          `${m.count} workspace${m.count === 1 ? '' : 's'}`,
          `${m.diagrams} diagram${m.diagrams === 1 ? '' : 's'}`,
        ]}
        actions={<FindBox q="" />}
      />
      {m.purging ? (
        <p className="attn">
          <a className="pill bad" href="#s-off">
            {m.purging} space{m.purging === 1 ? ' deleted, purges' : 's deleted, purge'} soon
          </a>
        </p>
      ) : null}
      <section className="adm-sec" aria-label="Map of the deployment">
        {m.map.tiles.length ? (
          <>
            <Treemap tiles={m.map.tiles} label="Spaces sized by what they hold on disk" />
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
      <DiskWhole d={m.disk} />
      <AdmSec id="s-ws" title="In service" count={m.live.length} note="Biggest first. People counts everyone who can open it. Your Spaces panel holds only what you own or were shared; every space in service is here.">
        <WsList rows={m.live} />
      </AdmSec>
      <AreasSection rows={m.areas} />
      {m.off.length ? (
        <AdmSec id="s-off" title="Archived and deleted" count={m.off.length} note="Out of service: nobody sees these anywhere else, and nothing in them runs. Open one to restore it as it was.">
          <WsList rows={m.off} />
        </AdmSec>
      ) : null}
    </div>
  );
}
