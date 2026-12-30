/**
 * A closed sprint's face: its review (VAN-3211; plan-review.ts reads it).
 * Its five numbers sit in the header; here, its burndown and velocity
 * (sprint-charts.tsx), where its time went (built,
 * waiting on an answer, waiting on other work) and its work by how each
 * piece ended: what moved to the next sprint and what was taken out first,
 * then what was added, then the rest of what shipped, folded. A sprint
 * that never ran promised nothing: its work shows as still in progress or
 * shipped outside it, never as its own, with no time to split.
 */
import { useState } from 'react';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { Charts } from './sprint-charts.tsx';

const SHOWN = 4;

const OUTCOME = {
  moved: { word: 'Moved', c: 'waiting' },
  removed: { word: 'Removed', c: '' },
  dropped: { word: 'Dropped', c: '' },
  open: { word: 'Open', c: 'ready' },
  shipped: { word: 'Shipped', c: 'shipped' },
} as const;

export function SprintReview({ m }: { readonly m: PlanPageModel }) {
  const [all, setAll] = useState(false);
  const r = m.sprint.review;
  if (!r) return <div className="sz-blk"><span className="wkg-none">It closed without ever running, so it has nothing to review.</span></div>;
  if (r.never) return <NeverRan r={r} />;
  const parts = r.time ? ([['building', 'Built', r.time.built], ['you', 'Waiting on you', r.time.answer], ['waiting', 'Waiting on other work', r.time.other]] as const) : [];
  const shown = all ? r.work : r.work.slice(0, SHOWN);
  const rest = r.work.length - shown.length;
  return (
    <>
      {m.charts ? <div className="sz-blk"><Charts c={m.charts} /></div> : null}
      <div className="sz-blk">
        <h4>Where the time went</h4>
        {r.time ? (
          <>
            <div className="sz-time" aria-hidden="true">
              {parts.map(([g, , n]) => (n ? <span key={g} style={{ flex: n, background: `var(--group-${g})` }} /> : null))}
            </div>
            <div className="sz-lg">
              {parts.map(([g, word, n]) => (
                <span key={g}>
                  <span className="wkg-dot" style={{ ['--c' as string]: `var(--group-${g})` }} />
                  {word} · {n}%
                </span>
              ))}
            </div>
          </>
        ) : (
          <span className="wkg-none">No builder reported its time, and nothing waited, so there is no split to show.</span>
        )}
      </div>
      <section className="wkg-grp" style={{ ['--c' as string]: 'var(--group-shipped)' }} aria-label="The work">
        <h3>
          <span className="wkg-dot" />
          The work <span className="kc">{r.work.length}</span>
        </h3>
        {shown.map((x) => {
          const o = OUTCOME[x.outcome];
          const word = x.added ? 'Added' : o.word;
          const c = x.added ? 'building' : o.c;
          const line = x.outcome === 'moved' ? `to ${r.next ?? 'the next sprint'}${x.carried ? `, ${x.carried}` : ''}` : x.outcome === 'removed' ? 'taken out while it ran' : x.outcome === 'dropped' ? 'dropped, not built' : x.outcome === 'shipped' ? (x.added ? 'added while it ran, and shipped' : undefined) : 'still open';
          return (
            <div key={x.key} className="wkg-il no-act">
              <span>
                <span className="sz-oc" style={{ color: c ? `var(--group-${c})` : 'var(--faint)' }}>{word}</span>
                <a className="nm" href={x.url}>{x.title}</a>
              </span>
              <span />
              {line ? <span className="m">{line}</span> : null}
            </div>
          );
        })}
        {rest > 0 ? (
          <button type="button" className="wkg-more" onClick={() => setAll(true)}>
            {rest} more
          </button>
        ) : null}
      </section>
    </>
  );
}

/** A sprint closed without running: what was still in progress, then what shipped outside it while it was a draft. */
function NeverRan({ r }: { readonly r: NonNullable<PlanPageModel['sprint']['review']> }) {
  const [all, setAll] = useState(false);
  const open = r.work.filter((x) => x.outcome !== 'shipped');
  const shipped = r.work.filter((x) => x.outcome === 'shipped');
  const shown = all ? shipped : shipped.slice(0, SHOWN - 1);
  const group = (c: string, name: string, n: number, right: string, rows: typeof r.work, word: string, line: string) => (
    <section className="wkg-grp" style={{ ['--c' as string]: `var(--group-${c})` }} aria-label={name}>
      <h3>
        <span className="wkg-dot" />
        {name} <span className="kc">{n}</span>
        <span className="sp" />
        <span className="sz-right">{right}</span>
      </h3>
      {rows.map((x) => (
        <div key={x.key} className="wkg-il no-act">
          <span>
            <span className="sz-oc" style={{ color: `var(--group-${c === 'waiting' ? 'building' : c})` }}>{word}</span>
            <a className="nm" href={x.url}>{x.title}</a>
          </span>
          <span />
          <span className="m">{`${x.key} · ${x.shipped ? `shipped ${x.shipped}, ${line}` : line}`}</span>
        </div>
      ))}
    </section>
  );
  return (
    <>
      {open.length ? group('waiting', 'Still in progress', open.length, 'outside any sprint now', open, 'Moved on', 'started by hand') : null}
      {shipped.length ? group('shipped', 'Shipped outside it', shipped.length, 'while this sprint was a draft, never its own', shown, 'Shipped', 'started by hand') : null}
      {shipped.length > shown.length ? (
        <button type="button" className="wkg-more" onClick={() => setAll(true)}>
          {shipped.length - shown.length} more
        </button>
      ) : null}
    </>
  );
}
