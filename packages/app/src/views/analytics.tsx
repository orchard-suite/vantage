/**
 * Analytics (VAN-3081), as analytics-page.ts lays it out: the zoom and
 * whose facts, the week, the tiles, what AI cost, items shipped a day by workspace,
 * claim to shipped by size, the breakdowns, the load, the hours when a
 * time system is connected, and where Orrery keeps the same numbers. A
 * space's Analytics tab wears the work head; /analytics/<zoom> its own.
 */
import { usePhone } from '../frame/page-bar.ts';
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Fragment, useState, type ReactNode } from 'react';
import type { AnalyticsModel, AnTable, AnTile, HoursRow, SearchedTable, SegLink } from '../../../hub/src/web/analytics-page.ts';
import { tileRef } from '../../../hub/src/widgets/tiles.ts';
import { Icon } from '../kit/icon.tsx';
import { PinDialog } from '../widgets/pin.tsx';
import { CostBox } from './analytics-cost.tsx';
import { SpaceAbove } from './space-head.tsx';
import { WorkHeader, WorkLooks } from './work-head.tsx';

function Seg({ label, links }: { readonly label: string; readonly links: readonly SegLink[] }) {
  return (
    <span className="seg" role="group" aria-label={label}>
      {links.map((l) => (
        <a key={l.text} href={l.href} {...(l.on ? { 'aria-current': 'page' as const } : {})}>
          {l.text}
        </a>
      ))}
    </span>
  );
}

const None = ({ children }: { readonly children: string }) => <p className="runs-empty">{children}</p>;

const More = ({ all, href }: { readonly all: number; readonly href?: string }) =>
  href ? (
    <p className="runs-note">
      <a href={href}>All {all}</a>
    </p>
  ) : null;

/** One of the week's numbers, which a person may pin to a dashboard as it is counted here. */
function Tile({ t, pin }: { readonly t: AnTile; readonly pin: AnalyticsModel['pin'] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="an-tile">
      <b>{t.n}</b>
      <span>{t.what}</span>
      {t.change ? <em className={t.change.up ? 'up' : 'down'}>{t.change.text}</em> : null}
      <button type="button" className="btn sm ghost an-pin" aria-label={`Pin ${t.what} to a dashboard`} title="Pin to dashboard" onClick={() => setOpen(true)}>
        <Icon name="pin" size={14} />
      </button>
      {open ? <PinDialog what={{ kind: 'analytics', ref: tileRef(t.id, pin.zoom, pin.mine) }} close={() => setOpen(false)} /> : null}
    </div>
  );
}

function Shipped({ s }: { readonly s: AnalyticsModel['shipped'] }) {
  return (
    <section className="runs-box">
      <h2>Items shipped a day, by space</h2>
      <div className="an-cols" role="img" aria-label="Items shipped each day of the week">
        {s.days.map((d) => (
          <div key={d.label} title={d.title}>
            {d.parts.map((x) => (
              <i key={x.series} className={`c${x.series}`} style={{ height: `${x.pct}%` }} title={x.title} />
            ))}
          </div>
        ))}
      </div>
      <div className="an-days">
        {s.days.map((d) => (
          <span key={d.label}>{d.label}</span>
        ))}
      </div>
      {s.names.length ? (
        <p className="an-legend">
          {s.names.map((w, i) => (
            <Fragment key={w}>
              <i className={`c${i + 1}`} />
              {w}
            </Fragment>
          ))}
        </p>
      ) : (
        <None>Nothing shipped this week.</None>
      )}
    </section>
  );
}

function Sizes({ kinds }: { readonly kinds: AnalyticsModel['sizes'] }) {
  return (
    <section className="runs-box">
      <h2>Typical time from start to ship, by size</h2>
      {kinds.length ? (
        kinds.map((k) => (
          <div key={k.kind}>
            <h3 className="run-sec">{k.kind}</h3>
            {k.sizes.map((s) => (
              <div key={s.size} className="an-hb" title={s.title}>
                <span>{s.size}</span>
                <div className="t">
                  <i style={{ width: `${s.pct}%` }} />
                </div>
                <span>{s.took}</span>
              </div>
            ))}
          </div>
        ))
      ) : (
        <None>Nothing shipped this week.</None>
      )}
    </section>
  );
}

function Breakdown({ t }: { readonly t: AnTable }) {
  return (
    <section className="runs-box">
      <h2>By {t.title.toLowerCase()}</h2>
      {t.note ? <p className="runs-note">{t.note}</p> : null}
      {t.rows.length ? (
        <table className="run-items an-table">
          <thead>
            <tr>
              <th>{t.title}</th>
              {t.machine ? <th className="hide-s">Machine</th> : null}
              <th className="n">Agent work</th>
              <th className="n">Shipped</th>
              <th className="n hide-s">Median</th>
              <th className="n">Came back</th>
              <th className="n hide-s">Waited</th>
              {t.machine ? null : <th className="n hide-s">Commits</th>}
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r, i) => (
              <tr key={i}>
                <td>{r.name}</td>
                {t.machine ? <td className="hide-s">{r.machine ?? ''}</td> : null}
                <td className="n">{r.runs}</td>
                <td className="n">{r.shipped}</td>
                <td className="n hide-s">{r.median}</td>
                <td className="n">{r.cameBack}</td>
                <td className="n hide-s">{r.waited}</td>
                {t.machine ? null : <td className="n hide-s">{r.commits}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <None>None this week.</None>
      )}
      <More all={t.all} {...(t.all > t.rows.length && t.more ? { href: t.more } : {})} />
    </section>
  );
}

function Load({ l }: { readonly l: AnalyticsModel['load'] }) {
  return (
    <section className="runs-box">
      <h2>Load</h2>
      <p className="runs-note">Open work items each person owns here now, mirrored ones too, against the pace they finished items at. Marked: more than eight open and more than eight weeks of work.</p>
      {l.note ? <p className="runs-note">{l.note}</p> : null}
      {l.rows.length ? (
        <table className="run-items an-table">
          <thead>
            <tr>
              <th>Person</th>
              <th className="n">Open</th>
              <th className="n hide-s">Mirrored</th>
              <th className="n">A week</th>
              <th className="n">Weeks of work</th>
            </tr>
          </thead>
          <tbody>
            {l.rows.map((r, i) => (
              <tr key={i} {...(r.over ? { className: 'an-over' } : {})}>
                <td>{r.name}</td>
                <td className="n">{r.open}</td>
                <td className="n hide-s">{r.mirrored}</td>
                <td className="n">{r.perWeek}</td>
                <td className="n">{r.weeks}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <None>Nobody owns open work here.</None>
      )}
      <More all={l.all} {...(l.all > l.rows.length && l.more ? { href: l.more } : {})} />
    </section>
  );
}

/** What was searched for, or what found nothing (VAN-3127): the words, how many times, on how many days, and the last. */
function Searched({ title, about, none, t }: { readonly title: string; readonly about: string; readonly none: string; readonly t: SearchedTable }) {
  return (
    <section className="runs-box">
      <h2>{title}</h2>
      <p className="runs-note">{about}</p>
      {t.rows.length ? (
        <table className="run-items an-table an-words">
          <thead>
            <tr>
              <th>Words</th>
              <th className="n">Times</th>
              <th className="n">Days</th>
              <th className="n">Last</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              <tr key={`${r.pattern ? 'p' : 'w'}:${r.words}`}>
                <td>{r.pattern ? <code>{r.words}</code> : r.words}</td>
                <td className="n">{r.times}</td>
                <td className="n">{r.days}</td>
                <td className="n">{r.last}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <None>{t.note ?? none}</None>
      )}
      <More all={t.all} {...(t.all > t.rows.length && t.more ? { href: t.more } : {})} />
    </section>
  );
}

function Hours({ title, rows, note }: { readonly title: string; readonly rows: readonly HoursRow[]; readonly note?: string }) {
  return (
    <section className="runs-box">
      <h2>{title}</h2>
      {note ? <p className="runs-note">{note}</p> : null}
      {rows.length ? (
        <table className="run-items an-table">
          <thead>
            <tr>
              <th>{title.slice(3)}</th>
              <th className="n">Hours</th>
              <th className="n hide-s">Capacity</th>
              <th className="n">Used</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x, i) => (
              <tr key={i}>
                <td>{x.name}</td>
                <td className="n">{x.hours}</td>
                <td className="n hide-s">{x.capacity}</td>
                <td className="n">{x.used}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <None>No hours this week.</None>
      )}
    </section>
  );
}

function Time({ t }: { readonly t: NonNullable<AnalyticsModel['time']> }) {
  return (
    <>
      <section className="runs-box">
        <h2>Utilization</h2>
        <p className="runs-note">
          Hours charged in the time system this week: {t.use}, beside {t.shipped} item{t.shipped === 1 ? '' : 's'} shipped.
        </p>
      </section>
      <div className="an-grid">
        <Hours title="By program" rows={t.programs} />
        <Hours title="By person" rows={t.people} {...(t.note ? { note: t.note } : {})} />
      </div>
    </>
  );
}

/** The week's numbers at one zoom. */
export function AnalyticsBody({ a, looks }: { readonly a: AnalyticsModel; readonly looks?: ReactNode }) {
  const [agents, people, areas, spaces] = a.tables;
  return (
    <>
      <div className="pline runs-bar">
        <Seg label="Zoom" links={a.zooms} />
        <Seg label="Whose" links={a.whose} />
        <a className="btn" href={a.earlier}>
          ‹ Earlier
        </a>
        <span className="when">Week of {a.week}</span>
        <a className="btn" href={a.later}>
          Later ›
        </a>
        {looks}
      </div>
      <section className="runs-box">
        <h2>{a.scope}</h2>
        <div className="an-tiles">
          {a.tiles.map((t) => (
            <Tile key={t.id} t={t} pin={a.pin} />
          ))}
        </div>
      </section>
      {a.cost ? <CostBox c={a.cost} /> : null}
      <div className="an-grid">
        <Shipped s={a.shipped} />
        <Sizes kinds={a.sizes} />
      </div>
      <div className="an-grid">
        {agents ? <Breakdown t={agents} /> : null}
        {people ? <Breakdown t={people} /> : null}
      </div>
      <div className="an-grid">
        {areas ? <Breakdown t={areas} /> : null}
        {spaces ? <Breakdown t={spaces} /> : null}
      </div>
      <Load l={a.load} />
      <div className="an-grid an-searches">
        <Searched title="Searches" about="What people and agents searched for here. Who asked is never kept." none="Nothing was searched for this week." t={a.searches} />
        <Searched title="Misses" about="Searches that found nothing: what is missing here, or goes by another name." none="Every search found something this week." t={a.misses} />
      </div>
      {a.time ? <Time t={a.time} /> : null}
      <section className="runs-box">
        <h2>More reports</h2>
        <p className="runs-note">
          Orrery has these numbers as tables:{' '}
          {a.orrery.map((id, i) => (
            <span key={id}>
              {i ? ', ' : ''}
              <code>{id}</code>
            </span>
          ))}
          . Save, schedule, and send reports there.
        </p>
      </section>
    </>
  );
}

export function AnalyticsView({ view: v }: { readonly view: ViewOf<'analytics'> }) {
  const phone = usePhone();
  return (
    <>
      {v.head ? <SpaceAbove h={v.head} /> : null}
      {v.work ? (
        <WorkHeader h={v.work} />
      ) : (
        <PageHeader tile={{ form: 'icon', icon: 'chart' }} title={v.title ?? 'Analytics'} />
      )}
      {v.analytics ? <AnalyticsBody a={v.analytics} looks={phone && v.work ? <WorkLooks label={v.work.label} tabs={v.work.tabs} /> : null} /> : null}
    </>
  );
}
