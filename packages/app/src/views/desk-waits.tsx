/**
 * The Desk's second list (ORC-4026 point 6): what the reader owns or asked
 * for that someone else moves next. Each row says who holds it, what they
 * do next, and for how long, the longest wait first. A row opens its item;
 * nothing here asks the reader to act.
 */
import type { Desk, WaitRow } from '../../../hub/src/desk/queue.ts';
import type { MoverKind } from '../../../hub/src/tracking/mover.ts';
import type { Tone } from '../../../hub/src/web/desk-model.ts';
import { KeyChip } from '../kit/marks.tsx';
import { Ago, DeskGlyph } from './desk-marks.tsx';

/** What kind of holder, in one word, and its tone. */
const HOLDS: Readonly<Record<MoverKind, { readonly word: string; readonly tone: Tone }>> = {
  run: { word: 'Agent at work', tone: 'blue' },
  machine: { word: 'Machine', tone: 'amber' },
  person: { word: 'Person', tone: 'vio' },
  queue: { word: 'Queued', tone: 'slate' },
};

function Waiting({ r }: { readonly r: WaitRow }) {
  const h = HOLDS[r.holder.kind];
  return (
    <li className="dq-row dq-wait" data-row={r.id}>
      <DeskGlyph g="waiting" tone={h.tone} />
      <a className="dq-open" href={r.href}>
        {r.title}
      </a>
      <Ago at={r.holder.since} />
      <span className="dq-sub">
        <KeyChip k={r.key} href={r.href} />
        <span className={`dq-st t-${h.tone}`}>{h.word}</span>
        <span className="dq-d">{r.holder.name}</span>
      </span>
      <span className="dq-ask">
        <span className="dq-q">{r.holder.line}</span>
      </span>
    </li>
  );
}

/** Everything the reader waits on, with how many are not shown. */
export function Waits({ waits }: { readonly waits: Desk['waits'] }) {
  const rows = waits?.rows ?? [];
  const more = (waits?.total ?? 0) - rows.length;
  return (
    <section className="dq-grp" aria-label="You wait on">
      {rows.length ? (
        <>
          <h2 className="dq-gh">
            <span className="dq-gn">You wait on</span>
            <span className="dq-gc">{waits?.total ?? 0}</span>
            <span className="dq-gs">Who has each, the longest wait first</span>
          </h2>
          <ol className="dq-list">
            {rows.map((r) => (
              <Waiting key={r.id} r={r} />
            ))}
          </ol>
          {more > 0 ? <p className="dq-more">{`${more} more, the newest waits`}</p> : null}
        </>
      ) : (
        <p className="dq-none">You wait on nobody. Everything of yours is yours to move.</p>
      )}
    </section>
  );
}
