/**
 * One workspace in the admin console. It shows
 * what it holds, its diagrams as a map sized by bytes, who can do what in
 * it, every diagram with its numbers (move or delete each), how its work
 * flows, what comes in and goes out, its settings, and its latest
 * versions.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { CAPS } from '../../../hub/src/web/admin-caps.ts';
import { PageHeader, PersonFace, PersonName } from '../kit/marks.tsx';
import { CallForm } from '../kit/settings.tsx';
import { AreasSection, FoldSection } from './admin-areas.tsx';
import { AdminAct, AdmSec, DiskBar, DiskWhole, Flows, Named, Pill, Treemap } from '../kit/admin.tsx';

type Ws = ViewOf<'admin-workspace'>;

const MARK = { yes: ['can-yes', 'Yes'], no: ['can-no', 'No'], own: ['can-own', 'Their own'] } as const;

function AccessGrid({ m }: { readonly m: Ws }) {
  return (
    <>
      <div className="grid-wrap">
        <table className="access">
          <thead>
            <tr>
              <th scope="col">Who</th>
              {CAPS.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {m.access.rows.map((r, i) => (
              <tr key={i}>
                <th scope="row">
                  <span className="a-who">
                    <PersonFace who={r.who} />
                    <span>
                      {r.href ? (
                        <a className="link" href={r.href}>
                          <Named who={r.name} />
                        </a>
                      ) : (
                        <Named who={r.name} />
                      )}
                      <span className="l-sub">{r.sub}</span>
                    </span>
                  </span>
                </th>
                {r.can.map((c, j) => (
                  <td key={j} data-k={CAPS[j]}>
                    <span className={`can ${MARK[c][0]}`}>{MARK[c][1]}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sec-note">
        {m.access.rule} Platform admins may do everything in every space. Change grants in the space's{' '}
        <a className="link" href={`/settings/spaces/${encodeURIComponent(m.slug)}#sp-members`}>
          members settings
        </a>
        .
      </p>
    </>
  );
}

function Diagrams({ m }: { readonly m: Ws }) {
  if (!m.diagrams.length) return <p className="none-line">No diagrams yet.</p>;
  return (
    <div className="a-table">
      <div className="a-head d-cols" aria-hidden="true">
        {['Diagram', 'Disk', 'Views', 'Score', 'Versions', 'Comments', 'Reaches', 'Changed', ''].map((h, i) => (
          <span key={i}>{h}</span>
        ))}
      </div>
      <ul className="a-rows">
        {m.diagrams.map((d) => (
          <li key={d.id} className="drow d-cols">
            <span className="l-name">
              <b>
                <a className="link" href={d.href}>
                  {d.name}
                </a>
              </b>
              <span className="l-sub">{d.sub}</span>
            </span>
            <span className="l-disk">
              <DiskBar bar={d.disk} />
              <span className="a-num">{d.bytes}</span>
            </span>
            <span className="a-num" data-k="views">
              {d.views}
            </span>
            <span className="a-num" data-k="score">
              {d.score}
            </span>
            <span className="a-num" data-k="versions">
              {d.versions}
            </span>
            <span className="a-num" data-k="comments">
              {d.comments}
            </span>
            <span data-k="reaches">{d.reaches}</span>
            <span className="l-when" data-k="changed">
              {d.changed}
            </span>
            <details className="row-menu">
              <summary className="btn sm">Manage</summary>
              <div className="row-pop">
                <CallForm className="admin-move" method="POST" url={d.move} body={(f) => ({ workspace: f.get('workspace') })} button="Move">
                  <label htmlFor={`mv-${d.id}`}>Move to</label>
                  <select className="field" id={`mv-${d.id}`} name="workspace" required defaultValue="">
                    <option value="">Pick a space</option>
                    {m.targets.map((t) => (
                      <option key={t.slug} value={t.slug}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </CallForm>
                <AdminAct {...d.remove} />
              </div>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdminWorkspace({ view: m }: { readonly view: Ws }) {
  const slug = encodeURIComponent(m.slug);
  return (
    <div className="adm">
      <PageHeader
        tile={{ form: 'space', name: m.name, slug: m.slug }}
        title={m.name}
        long
        sub={[m.owner, ...m.sub, m.purge ? <Pill key="p" p={m.purge} /> : null]}
        actions={
          <>
            {m.live ? (
              <>
                <a className="btn sm" href={`/w/${slug}`}>
                  Open
                </a>
                <a className="btn sm" href={`/settings/spaces/${slug}#sp-members`}>
                  Members
                </a>
              </>
            ) : null}
            {m.calls.map((c) => (
              <AdminAct key={c.label} {...c} />
            ))}
          </>
        }
      />
      <p className="adm-sum">{m.sum}</p>
      <DiskWhole d={m.disk} />
      {m.tiles.length ? (
        <section className="adm-sec" aria-label="Diagrams sized by what they hold">
          <Treemap tiles={m.tiles} label="Diagrams sized by what they hold on disk" h={6} />
        </section>
      ) : null}
      <AdmSec id="s-access" title="Who can do what">
        <AccessGrid m={m} />
      </AdmSec>
      <AreasSection rows={m.areas} of={m.name} />
      <FoldSection offer={m.fold} slug={m.slug} />
      <AdmSec id="s-diagrams" title="Diagrams" count={m.diagrams.length} note="Biggest first. Disk counts every version kept and every picture drawn from them. Reaches is everyone who can open the space, plus live guest links.">
        <Diagrams m={m} />
      </AdmSec>
      <AdmSec id="s-work" title="How work flows" count={m.kinds.lines.length} note={m.kinds.note}>
        {m.kinds.lines.length ? (
          <ul className="flows">
            {m.kinds.lines.map((k) => (
              <li key={k.address} className="flow">
                <div className="flow-what">
                  <b>
                    <a className="link" href={k.href}>
                      {k.address} {k.name}
                    </a>
                  </b>
                  <span>{k.stages}</span>
                  <span className={k.nobody ? 'bad-ink' : undefined}>{k.summary}</span>
                  {k.gates.length ? <span>Approvals: {k.gates.join('; ')}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="none-line">No kinds of work here.</p>
        )}
      </AdmSec>
      <Flows m={m.flows} />
      <AdmSec id="s-set" title="Settings">
        <dl className="rules">
          {m.settings.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </AdmSec>
      <AdmSec id="s-recent" title="Latest versions">
        {m.recent.length ? (
          <ol className="recent">
            {m.recent.map((v, i) => (
              <li key={i}>
                <span className="l-when">{v.when}</span>
                <span>
                  <a className="link" href={v.href}>
                    {v.name}
                  </a>
                  {v.message ? `: ${v.message}` : ''}
                </span>
                <span className="l-sub">
                  <PersonName who={v.by} />
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="none-line">No versions yet.</p>
        )}
      </AdmSec>
    </div>
  );
}
