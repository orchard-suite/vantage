/**
 * A person's friction score (VAN-3196), as friction-page.ts lays it out:
 * six numbers at the top and nothing else (VAN-5067), then each measure by
 * day, with the release it turned the wrong way after, and the tables by
 * kind below.
 */
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { FrictionChart, FrictionModel } from '../../../hub/src/web/friction-page.ts';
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
      {rest.map((c) => (
        <Box key={c.title} c={c} />
      ))}
      <div className="an-grid">
        <Rows title="Each kind of card" head={['Kind', 'Asks', 'Waiting', 'Ended', 'You or your agents ended', 'Middle wait']} rows={f.kinds.map((k) => [k.what, k.need, k.open, k.ended, k.acted, k.wait])} none="No cards counted yet." />
        <Rows title="Steps by kind" head={['Kind', 'Steps']} rows={f.steps.map((s) => [s.kind, s.n])} none="No steps asked of you." />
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
        <h2>Releases</h2>
        <p className="runs-note">{f.releases.length ? f.releases.map((r) => `${r.version} on ${r.day}`).join(', ') : 'None kept in these days: the hub keeps its releases from the one this page shipped in.'}</p>
        <p className="runs-note">
          The last {f.days} days, in {f.zone}. A number turns the wrong way when the days after a release are worse than the three before it by more than a fifth.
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
