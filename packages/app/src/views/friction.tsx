/**
 * A person's friction score (VAN-3196), as friction-page.ts lays it out:
 * six numbers at the top and nothing else (VAN-5067), then each measure by
 * day, with the release it turned the wrong way after, and the tables by
 * kind below.
 */
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FrictionChart, FrictionModel } from '../../../hub/src/web/friction-page.ts';
import type { PointRow } from '../../../hub/src/friction/points.ts';
import { Chart } from '../widgets/chart.tsx';
import { CHART_HEIGHT } from '../widgets/panel.tsx';

function Box({ c }: { readonly c: FrictionChart }) {
  return (
    <section className="runs-box">
      <h2>{c.title}</h2>
      <Chart kind={c.kind} data={c.data} height={CHART_HEIGHT} label={c.title} />
      {c.turned.map((t) => (
        <p key={t} className="runs-note fr-turned">
          {t}
        </p>
      ))}
      {c.note ? <p className="runs-note">{c.note}</p> : null}
    </section>
  );
}

function Rows({ title, head, rows, none }: { readonly title: string; readonly head: readonly string[]; readonly rows: readonly (readonly (string | number)[])[]; readonly none: string }) {
  return (
    <section className="runs-box">
      <h2>{title}</h2>
      {rows.length ? (
        <table className="run-items an-table">
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r[0])}>
                {r.map((x, i) => (
                  <td key={i}>{x}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="runs-empty">{none}</p>
      )}
    </section>
  );
}

const TREND: Readonly<Record<PointRow['trend'], string>> = { better: 'Better', worse: 'Worse', same: 'No change', missing: 'Not enough days' };

/** Every friction point (VAN-3196): its number today and over the week, how it moved, its target, and its number on the day it was named. */
export function Points({ points, whose }: { readonly points: readonly PointRow[]; readonly whose: string }) {
  return (
    <section className="runs-box">
      <h2>Friction points</h2>
      <div className="fr-scroll">
        <table className="run-items an-table">
          <thead>
            <tr>
              <th>What it costs</th>
              <th>Today</th>
              <th>A day, last 7 days</th>
              <th>Trend</th>
              <th>Target</th>
              <th>When named</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.slug}>
                <td>
                  {p.costs}
                  <span className="fr-dim">
                    {' '}
                    · {p.slug}, named by {p.namedBy}
                    {p.fixedBy ? `, fixed by ${p.fixedBy}` : ''}
                  </span>
                  {p.missing ? <span className="fr-dim"> · {p.missing}</span> : null}
                </td>
                <td>{p.today}</td>
                <td>{p.week}</td>
                <td {...(p.trend === 'worse' || p.worse ? { className: 'fr-bad' } : {})}>{p.worse ? 'Worse than when named' : TREND[p.trend]}</td>
                <td>{p.target}</td>
                <td>
                  {p.start} <span className="fr-dim">on {p.startDay}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="runs-note">
        {whose} {points.some((p) => p.better === 'higher') ? 'Lower is better, except where a point says otherwise.' : 'Lower is better for each.'} A point with no number says why: missing is never zero.
      </p>
    </section>
  );
}

export function FrictionBody({ f }: { readonly f: FrictionModel }) {
  const [cards, questions, ...rest] = f.charts;
  return (
    <>
      <div className="an-tiles fr-tiles">
        {f.tiles.map((t) => (
          <div key={t.what}>
            <b>{t.n}</b>
            <span>{t.what}</span>
            {t.note ? <span>{t.note}</span> : null}
          </div>
        ))}
      </div>
      <div className="an-grid">
        {cards ? <Box c={cards} /> : null}
        {questions ? <Box c={questions} /> : null}
      </div>
      <Points points={f.points} whose="Today and each day are yours; when named is the number the hub or its namer counted that day." />
      {rest.map((c) => (
        <Box key={c.title} c={c} />
      ))}
      <div className="an-grid">
        <Rows title="Each kind of card" head={['Kind', 'Asks', 'Waiting', 'Ended', 'You or your agents ended', 'Middle wait']} rows={f.kinds.map((k) => [k.what, k.need, k.open, k.ended, k.acted, k.wait])} none="No cards counted yet." />
        <Rows title="Steps by what they needed" head={['Needed', 'Steps']} rows={f.steps.map((s) => [s.kind, s.n])} none="No steps asked of you." />
      </div>
      {f.finders ? (
        <Rows title="Upkeep finders" head={['Finder', 'Made', 'Acted', 'Dismissed', 'Ignored', 'Off']} rows={f.finders.map((x) => [x.about, x.made, x.acted, x.dismissed, x.ignored, x.off ?? 'no'])} none="No finder made a finding." />
      ) : (
        <section className="runs-box">
          <h2>Upkeep finders</h2>
          <p className="runs-empty">Not counted: the finders could not be read.</p>
        </section>
      )}
      <section className="runs-box">
        <h2>Releases and rule changes</h2>
        <p className="runs-note">{f.releases.length ? f.releases.map((r) => `${r.version} on ${r.day}`).join(', ') : 'None kept in these days.'}</p>
        <p className="runs-note">
          The last {f.days} days, in {f.zone}. A number turns the wrong way when the days after a release, or after a change to the rules agents load, are worse than the three before it by more than a fifth.
        </p>
      </section>
    </>
  );
}

export function FrictionView({ view: v }: { readonly view: ViewOf<'friction'> }) {
  return (
    <>
      <PageHeader tile={{ form: 'icon', icon: 'wrench' }} title="Friction" />
      <FrictionBody f={v.friction} />
    </>
  );
}
