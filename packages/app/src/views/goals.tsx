/**
 * A workspace's goals for one year (VAN-3085), nested under their parents;
 * on a personal workspace, its owner's goals in every workspace, Department
 * and Personal, with their review weights (VAN-3108). Each bar is measured
 * progress plus what the owner adds (VAN-3105).
 */
import { PageHeader } from '../kit/marks.tsx';
import { Alert } from '../kit/alert.tsx';
import type { CSSProperties } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { GoalLine, GoalsBody } from '../../../hub/src/web/goal-view.ts';
import { ProgressBar } from './item-goal.tsx';
import { ConfidenceMark } from './item-goal-confidence.tsx';
import { GuideMark } from '../frame/guide-dock.tsx';

function Line({ g }: { readonly g: GoalLine }) {
  return (
    <li className={`gl-row ${g.cls}`} style={{ '--depth': g.depth } as CSSProperties}>
      <a className="k" href={g.url}>
        {g.key}
      </a>
      <span className="t">{g.title}</span>
      {g.under ? (
        <span className="pill" title="The goals it is part of, each with its share">
          under {g.under}
        </span>
      ) : null}
      {g.where ? (
        <span className="pill" title="The space that keeps it">
          {g.where}
        </span>
      ) : null}
      <span className="m">{g.state}</span>
      <span className="m" title="Its owner's review weight">
        {g.weight !== undefined ? `${g.weight}%` : 'No weight'}
      </span>
      {g.confidence ? <ConfidenceMark level={g.confidence.level} day={g.confidence.day} short /> : null}
      <ProgressBar p={g.parts} label={g.key} pace={g.pace} />
      {g.warn ? <span className="gl-flag">{g.warn}</span> : null}
    </li>
  );
}

const Lines = ({ rows }: { readonly rows: readonly GoalLine[] }) => (
  <ul className="gl-list">
    {rows.map((g) => (
      <Line key={g.key} g={g} />
    ))}
  </ul>
);

function Group({ id, label, rows, none }: { readonly id: string; readonly label: string; readonly rows: readonly GoalLine[]; readonly none: string }) {
  return (
    <section aria-labelledby={`gl-${id}`}>
      <h2 id={`gl-${id}`}>
        {label}
        <span className="ct">{rows.length}</span> <GuideMark at="goals#how-work-counts-toward-a-goal" />
      </h2>
      {rows.length ? <Lines rows={rows} /> : <p className="gl-none">{none}</p>}
    </section>
  );
}

function Body({ b, year }: { readonly b: GoalsBody; readonly year: number }) {
  if (b.kind === 'none') return <p className="gl-none">No goals here yet.</p>;
  if (b.kind === 'space') return b.rows.length ? <Lines rows={b.rows} /> : <p className="gl-none">No goals for {year} yet.</p>;
  return (
    <>
      <p className="gl-total">
        Review weights: <b>{b.weight}</b> of 100. {b.reviews}
        {b.readOnly ? ' You read these as their manager; only they change them.' : ''}
      </p>
      {b.warn ? (
        <Alert tone="warn">{`Weights: ${b.warn}.`}</Alert>
      ) : null}
      {b.packs.length ? (
        <p className="gl-boards" aria-label="Each checkpoint's pack, ready to copy">
          {b.packs.map((k) => (
            <a key={k.href} className="link" href={k.href}>
              {k.name} pack
            </a>
          ))}
        </p>
      ) : null}
      <Group id="dept" label="Department" rows={b.department} none="No department goals for this year." />
      <Group id="own" label="Personal" rows={b.personal} none="No personal goals for this year." />
      {b.dropped ? (
        'rows' in b.dropped ? (
          <details className="gl-dropped" open>
            <summary>{b.dropped.rows.length} dropped</summary>
            <Lines rows={b.dropped.rows} />
          </details>
        ) : (
          <p className="gl-none">
            <a className="link" href={b.dropped.href}>
              Show {b.dropped.count} dropped
            </a>
          </p>
        )
      ) : null}
      {b.closed ? <p className="gl-none">{b.closed} more you may not open.</p> : null}
      {b.reports.length ? (
        <section aria-labelledby="gl-reports">
          <h2 id="gl-reports">Your reports</h2>
          <ul className="gl-reports">
            {b.reports.map((r) => (
              <li key={r.href}>
                <a className="link" href={r.href}>
                  {r.name}
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function GoalsView({ view: m }: { readonly view: ViewOf<'goals'> }) {
  return (
    <div className="dec-page">
      <PageHeader
        tile={{ form: 'icon', icon: 'target' }}
        above={<span className="ref">{m.name} · goals</span>}
        title={m.title}
        actions={m.years.map((y) => (
          <a key={y.year} className="btn ghost sm" href={y.href}>
            {y.year}
          </a>
        ))}
      />
      {m.boards.length ? (
        <p className="gl-boards">
          {m.boards.map((b) => (
            <a key={b.href} className="link" href={b.href}>
              {b.text}
            </a>
          ))}
        </p>
      ) : null}
      <Body b={m.body} year={m.year} />
    </div>
  );
}
