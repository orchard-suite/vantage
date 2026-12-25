/**
 * A closed sprint's face: its review (VAN-3211; plan-review.ts reads it).
 * Its five numbers sit in the header; here, where its time went (built,
 * waiting on an answer, waiting on other work) and its work by how each
 * piece ended: what moved to the next sprint and what was taken out first,
 * then what was added, then the rest of what shipped, folded.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';

type Plan = ViewOf<'plan'>;
const SHOWN = 4;

const OUTCOME = {
  moved: { word: 'Moved', c: 'waiting' },
  removed: { word: 'Removed', c: '' },
  dropped: { word: 'Dropped', c: '' },
  open: { word: 'Open', c: 'ready' },
  shipped: { word: 'Shipped', c: 'shipped' },
} as const;

export function SprintReview({ m }: { readonly m: Plan }) {
  const [all, setAll] = useState(false);
  const r = m.sprint.review;
  if (!r) return <div className="sz-blk"><span className="wkg-none">It closed without ever running, so it has nothing to review.</span></div>;
  const parts = r.time ? ([['building', 'Built', r.time.built], ['you', 'Waiting on you', r.time.answer], ['waiting', 'Waiting on other work', r.time.other]] as const) : [];
  const shown = all ? r.work : r.work.slice(0, SHOWN);
  const rest = r.work.length - shown.length;
  return (
    <>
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
          const line = x.outcome === 'moved' ? `to ${r.next ?? 'the next sprint'}` : x.outcome === 'removed' ? 'taken out while it ran' : x.outcome === 'dropped' ? 'dropped, not built' : x.outcome === 'shipped' ? (x.added ? 'added while it ran, and shipped' : undefined) : 'still open';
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
