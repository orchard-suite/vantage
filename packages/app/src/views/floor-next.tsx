/**
 * Up next on the day of runs: under the builders at work, a line for each
 * piece of started work that waits for other work or a free builder. Its
 * dashed bar stands where it is likely to start, as long as work of its
 * size takes; one nobody can time fades out from now. Start now begins it
 * at once, past what it waits on. Under them, a plan nobody started says
 * how much more it holds.
 */
import { useState, type CSSProperties } from 'react';
import type { DayNext, NextRow } from '../../../hub/src/web/floor-next.ts';
import { Icon } from '../kit/icon.tsx';
import { PersonFace } from '../kit/marks.tsx';
import { useStarted } from '../lib/started.ts';
import { useWrite } from '../lib/write.ts';
import { useStart } from './start-ask.tsx';

const pct = (n: number): string => `${(n * 100).toFixed(3)}%`;
/** Past this share of the day, what follows a bar sits before it. */
export const LATE = 0.82;

/** One piece of work that comes next. */
function NextLane({ r, on }: { readonly r: NextRow; readonly on: boolean }) {
  const w = useWrite();
  const started = useStarted();
  // Work that waits only for a builder asks as every start does; work that waits on other work goes past it at once.
  const line = useStart(r.key, undefined, true);
  const past = r.start === 'past';
  const press = (): void => void (past ? w.run('PUT', '/api/v1/items', { item: r.key, start: 'now' }, () => started(r.key)) : line.press());
  const error = w.error ?? line.error;
  const end = r.bar?.to ?? 1;
  const late = end > LATE;
  const at: CSSProperties = late ? { right: `calc(${pct(r.bar ? 1 - r.bar.from : 0)} + 8px)` } : { left: `calc(${pct(end)} + 8px)` };
  return (
    <>
      <div className={`dy-row next${on ? ' on' : ''}`} data-next={r.key} data-items={r.key} title={r.tip}>
        <a className="dy-name" href={r.href}>
          <span className="dy-dot next" aria-hidden="true" />
          <PersonFace who={r.person} size="sm" />
          <span className="key">{r.key}</span>
          <span className="dy-t" title={`${r.title}\n${r.tip}`}>
            {r.title}
          </span>
          <span className="dy-st">{r.tag}</span>
        </a>
        <div className="dy-tr">
          {r.bar ? <i className={`dy-bar next${r.when ? '' : ' open'}`} data-bar={r.key} data-late={late ? '' : undefined} style={{ left: pct(r.bar.from), width: pct(r.bar.to - r.bar.from) }} /> : null}
          <span className="dy-acts" style={at} data-bar={r.bar ? undefined : r.key}>
            <span className="dy-when">
              {r.when ? (
                <>
                  <span className="dy-ab">about </span>
                  {r.when}
                </>
              ) : (
                'No time yet'
              )}
            </span>
            {r.start ? (
              <button type="button" className="btn sm" disabled={w.busy || line.busy} {...(past ? {} : { 'aria-expanded': line.open })} aria-label={`Start ${r.key} now`} title={past ? `Start ${r.key} now, without waiting` : `Start ${r.key} now`} onClick={press}>
                <Icon name="play" size={12} />
                <span className="dy-al">Start now</span>
              </button>
            ) : null}
            <a className="btn sm ghost" href={r.href} aria-label={`Open ${r.key}`} title="Open the work">
              <Icon name="open" size={12} />
              <span className="dy-al">Open</span>
            </a>
            {error ? (
              <span className="dy-said bad" role="status">
                {error}
              </span>
            ) : null}
          </span>
        </div>
      </div>
      {line.ask ? <div className="dy-ask">{line.ask}</div> : null}
    </>
  );
}

/** What comes next, under one heading that folds. */
export function UpNext({ n, lit }: { readonly n: DayNext; readonly lit: ReadonlySet<string> | undefined }) {
  const [open, setOpen] = useState(true);
  return (
    <section className="dy-grp" aria-label="Up next">
      <h2>
        <button type="button" className="dy-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="chevron" size={12} />
          <span>Up next</span>
          {n.rows.length ? <span className="dy-gn">{n.rows.length}</span> : null}
        </button>
      </h2>
      {open ? (
        <>
          {n.rows.map((r) => (
            <NextLane key={r.key} r={r} on={!!lit?.has(r.key)} />
          ))}
          {n.plans.map((x) => (
            <div key={x.href} className="dy-more">
              <span>
                <b>{x.title}</b> {x.says}
              </span>
              <a className="btn sm ghost" href={x.href}>
                Open plan
              </a>
            </div>
          ))}
        </>
      ) : null}
    </section>
  );
}
