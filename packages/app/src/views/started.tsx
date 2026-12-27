/**
 * The started work a space or a person reads (VAN-3211; started-model.ts
 * reads it): one row per started item, whose move it is, and the newest
 * line of its log. The item's own page holds the whole go. Titles and
 * lines wrap and never cut, so a phone reads every word.
 */
import type { StartedView } from '../../../hub/src/web/started-model.ts';
import { MOVE_TONE, MOVE_WORD } from '../../../hub/src/web/go-words.ts';
import { whenText } from '../../../hub/src/day.ts';
import { KeyChip } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';

const CLOSED_WORD = { done: 'done', parked: 'stopped' } as const;

/** Whose move, for each kind of move that has an open started item, as one line. */
export function movesText(v: StartedView): string {
  const parts = (['person', 'held', 'machine', 'run', 'proof'] as const).filter((m) => v.moves[m]).map((m) => `${v.moves[m]} ${MOVE_WORD[m]}`);
  return parts.length ? parts.join(', ') : 'none open';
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
            {o.move ? (
              <span className="ord-move" data-tone={MOVE_TONE[o.move]}>
                {MOVE_WORD[o.move]}
              </span>
            ) : o.class === 'done' || o.class === 'parked' ? (
              <span className="ord-move" data-tone="done">
                {CLOSED_WORD[o.class]}
              </span>
            ) : null}
          </div>
          {o.line ? (
            <div className="ord-sub">
              <Time at={o.line.at}>{whenText(o.line.at)}</Time>
            </div>
          ) : null}
          {o.line ? <p className="ord-line">{o.line.text}</p> : null}
        </li>
      ))}
    </ul>
  );
}
