/**
 * How a finished sprint's time went (VAN-3211), as one clock: every minute
 * from its start to its close is one thing, so the parts add up to the
 * whole. Each piece of work has its own line on the same clock, which goes
 * to it further down the page. A sprint with dates shows its two charts
 * under it (sprint-charts.tsx).
 */
import type { CSSProperties } from 'react';
import type { SprintCharts } from '../../../hub/src/tracking/plan-burndown.ts';
import { minutesLong, minutesShort, plural, type Phase, type ReviewBar, type ReviewClock, type ReviewCounts, type ReviewPage } from '../../../hub/src/review/contract.ts';
import { Charts } from './sprint-charts.tsx';

const PAINT: Readonly<Record<Phase, string>> = { built: 'var(--group-building)', you: 'var(--group-you)', other: 'var(--group-ready)', idle: 'var(--line2)' };
const PARTS: readonly Phase[] = ['built', 'you', 'other', 'idle'];
const pct = (n: number): string => `${(100 * n).toFixed(3)}%`;
const barAt = (b: ReviewBar): CSSProperties => ({ left: pct(b.at), width: pct(b.w), background: PAINT[b.phase] });
/** As a line begins. */
const first = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What the sprint held: what it started with, what joined, and what was taken out. */
const heldSays = (c: ReviewCounts): string => `It held ${plural(c.held, 'piece')} at the start${c.added ? `, and ${c.added} joined` : ''}.${c.removed ? ` ${c.removed} ${c.removed === 1 ? 'was' : 'were'} taken out.` : ''}`;

/** What waiting for an answer cost, in one sentence. */
function waitSays(c: ReviewClock, whom: string): string {
  if (c.minutes.you) return `For ${minutesLong(c.minutes.you)} nothing moved until ${whom} answered.`;
  if (c.asked) return `${c.asked.pieces === 1 ? 'One piece' : `${c.asked.pieces} pieces`} waited on ${whom} while the others went on.`;
  return `Nothing waited on ${whom}.`;
}

function outcomeSays(l: ReviewClock['lanes'][number], next: string | undefined): string {
  if (l.outcome === 'moved') return next ? `Moved to ${next}` : 'Moved on';
  if (l.outcome === 'removed') return 'Taken out';
  if (l.outcome === 'dropped') return 'Dropped';
  if (l.outcome === 'open') return 'Still open';
  return l.built ? minutesShort(l.built) : '';
}

export function Clock({ r, clock, charts }: { readonly r: ReviewPage; readonly clock: ReviewClock; readonly charts: SprintCharts | undefined }) {
  // Nobody was asked: the one it says did not hold it up is whoever answers for it.
  const whom = clock.asked?.who ?? (r.yours ? 'you' : (r.owner ?? 'anyone'));
  const words: Readonly<Record<Phase, string>> = { built: 'Building', you: `Waiting on ${whom}`, other: 'Waiting on other work', idle: 'Between steps' };
  const { lanes, minutes } = clock;
  const band = (
    <span className="aar-band">
      {clock.bars.map((b, i) => (
        <i key={i} style={barAt(b)} />
      ))}
    </span>
  );
  return (
    <section className="aar-time" aria-label="How it went">
      <header>
        <p>
          {lanes.length ? `${heldSays(r.counts)} ` : ''}
          {waitSays(clock, whom)}
        </p>
        <div className="aar-lg">
          {PARTS.map((k) =>
            minutes[k] ? (
              <span key={k}>
                <i style={{ background: PAINT[k] }} />
                {first(words[k])} <b>{minutesShort(minutes[k])}</b>
              </span>
            ) : null,
          )}
        </div>
      </header>
      {lanes.length ? (
        <div className="aar-ln">
          <div className="aar-ax" aria-hidden="true">
            {clock.ticks.map((t) => (
              <span key={t.at} style={{ left: pct(t.at) }}>
                {t.says}
              </span>
            ))}
          </div>
          <div className="aar-lr all">
            <span className="aar-lt">The whole sprint</span>
            <span className="aar-lw">{band}</span>
            <span className="aar-lm">{minutesShort(minutes.total)}</span>
          </div>
          {lanes.map((l) => (
            <a key={l.key} className={`aar-lr ${l.outcome}`} href={l.outcome === 'shipped' ? `#${l.key}` : l.url}>
              <span className="aar-lt">
                {l.title}
                {l.carried ? <small>{first(l.carried)}</small> : null}
              </span>
              <span className="aar-lw">
                {clock.ticks.map((t) => (
                  <i key={t.at} className="g" style={{ left: pct(t.at) }} />
                ))}
                {l.bars.map((b, i) => (
                  <i key={i} style={barAt(b)} />
                ))}
              </span>
              <span className="aar-lm">{outcomeSays(l, r.counts.next)}</span>
            </a>
          ))}
        </div>
      ) : (
        band
      )}
      {charts ? (
        <div className="aar-ch">
          <Charts c={charts} />
        </div>
      ) : null}
    </section>
  );
}
