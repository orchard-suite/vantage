/**
 * A goal's line of sight on its page (VAN-2035; goal-line-model.ts lays it
 * out): each line from a goal at the top down to this one, a row for each
 * goal with its owner and its progress, and the goals beside each row,
 * folded. A goal the reader may not open is a row with no link; one in a
 * protected area is counted and never named.
 */
import type { LineGoal, LineModel, LineRow } from '../../../hub/src/web/goal-line-model.ts';
import { ProgressBar } from './item-goal.tsx';
import { nameOf } from '../lib/people.ts';
import { PersonName } from '../kit/marks.tsx';

function Goal({ g }: { readonly g: LineGoal }) {
  return (
    <>
      {g.key ? (
        g.url ? (
          <a className="k link" href={g.url}>
            {g.key}
          </a>
        ) : (
          <span className="k" title="Its title, owner, and progress show here; you may not open it">
            {g.key}
          </span>
        )
      ) : null}
      <span className={g.key ? 't' : 't gl-none'}>{g.title}</span>
      {g.of ? <span className="m">{g.of}</span> : null}
      {g.owner ? (
        <span className="m">
          <PersonName who={g.owner}>{nameOf(g.owner).split(/\s+/)[0]}</PersonName>
        </span>
      ) : null}
      {g.parts ? <ProgressBar p={g.parts} label={g.key ?? g.title} pace={g.pace} /> : null}
    </>
  );
}

function Row({ r }: { readonly r: LineRow }) {
  return (
    <li className={r.self ? 'gl-step self' : 'gl-step'} style={{ '--depth': r.depth } as React.CSSProperties}>
      <div className="gl-step-row" aria-current={r.self ? 'true' : undefined}>
        <Goal g={r} />
      </div>
      {r.beside ? (
        <details className="gl-beside">
          <summary>{`${r.beside.n} beside it`}</summary>
          <ul>
            {r.beside.rows.map((b, i) => (
              <li key={b.key ?? `hidden-${i}`} className="gl-step-row">
                <Goal g={b} />
              </li>
            ))}
            {r.beside.n > r.beside.rows.length ? <li className="gl-none">{`${r.beside.n - r.beside.rows.length} more not listed`}</li> : null}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

export function LineOfSight({ line }: { readonly line: LineModel }) {
  return (
    <div className="gl-line" id="goal-line">
      <h3>Line of sight</h3>
      <p className="gl-basis">{`This goal carries ${line.carries}.`}</p>
      {line.lines.map((rows, i) => (
        <ol key={i} className="gl-steps" aria-label={`Line ${i + 1}, from the top down to this goal`}>
          {rows.map((r, j) => (
            <Row key={`${r.key ?? 'hidden'}-${j}`} r={r} />
          ))}
        </ol>
      ))}
      {line.more ? <p className="gl-none">{`${line.more} more ${line.more === 1 ? 'line reaches' : 'lines reach'} the top, not drawn.`}</p> : null}
    </div>
  );
}
