/**
 * The started work a space's reader sees (VAN-3211; started-model.ts
 * reads it): one row per started item, who started it, whose move it is,
 * and the newest line of its log. The item's own page holds the whole go. Titles and
 * lines wrap and never cut, so a phone reads every word.
 */
import type { StartedView } from '../../../hub/src/web/started-model.ts';
import { whenText } from '../../../hub/src/day.ts';
import { KeyChip } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';

const CLOSED_WORD = { done: 'done', parked: 'stopped' } as const;

/** How many open started items stand on each move, what waits first, as one line. */
export function movesText(v: StartedView): string {
  const counts = new Map<string, number>();
  const open = v.rows.flatMap((r) => r.started ?? []).sort((a, b) => Number(b.yours ?? false) - Number(a.yours ?? false) || Number(a.tone === 'ok') - Number(b.tone === 'ok'));
  for (const s of open) counts.set(s.turn, (counts.get(s.turn) ?? 0) + 1);
  return counts.size ? [...counts].map(([turn, n]) => `${n} ${turn}`).join(', ') : 'none open';
}

export function StartedList({ v }: { readonly v: StartedView }) {
  return (
    <ul className="ord-list">
      {v.rows.map((o) => (
        <li key={o.key} className="ord-row">
          <div className="ord-top">
            <KeyChip k={o.key} href={o.href} card={{ title: o.title }} />
            <a className="ord-title" href={o.href}>
              {o.title}
            </a>
            {o.started ? (
              <span className="ord-move" data-tone={o.started.tone}>
                {o.started.turn}
              </span>
            ) : o.class === 'done' || o.class === 'parked' ? (
              <span className="ord-move" data-tone="done">
                {CLOSED_WORD[o.class]}
              </span>
            ) : null}
          </div>
          {o.started || o.line ? (
            <div className="ord-sub">
              {o.started ? <span>Started by {o.started.by}</span> : null}
              {o.line ? <Time at={o.line.at}>{whenText(o.line.at)}</Time> : null}
            </div>
          ) : null}
          {o.line ? <p className="ord-line">{o.line.text}</p> : null}
        </li>
      ))}
    </ul>
  );
}
