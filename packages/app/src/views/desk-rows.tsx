/**
 * The Inbox's rows (VAN-5044): each leads with what to do, then its key and
 * what it is about in a small line under it. Items that ask one question
 * are one row with how many they are. Each lane is a group with its count
 * of asks, so a stack of five counts five.
 */
import type { MouseEvent, ReactNode } from 'react';
import type { DeskRow } from '../../../hub/src/desk/queue.ts';
import { lineId, linesOf, lineSize, stackCount, stackLine, type Line } from '../../../hub/src/desk/stack.ts';
import { LANE_WORD, type Lane } from '../../../hub/src/desk/words.ts';
import { HINT, deskHref, foldAt, leadOf, lookOf, type InboxTab, type InboxView } from '../../../hub/src/web/desk-model.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PersonName } from '../kit/marks.tsx';
import { Ago, DeskGlyph } from './desk-marks.tsx';
import { useCardMove } from './desk-move.ts';

/** Where a row, a tab, or a lane opens: the visit's own view rides along when it is not the reader's kept one. */
export interface Here {
  readonly tab: InboxTab;
  readonly lane?: Lane | undefined;
  readonly view?: InboxView | undefined;
}

export const hrefOf = (h: Here, open?: string): string => deskHref(h.tab, open, { lane: h.lane, view: h.view });

/** A press on a row's link moves to its card in place; a press with a modifier is the browser's. */
function useOpen(href: string): (e: MouseEvent) => void {
  const move = useCardMove();
  return (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    move(href);
  };
}

/** What answering frees, and how long it has waited. */
function Meta({ frees, at }: { readonly frees: number; readonly at: string }) {
  return (
    <span className="dq-meta">
      {frees ? <span className="dq-fr">frees {frees}</span> : null}
      <Ago at={at} />
    </span>
  );
}

function Row({ r, here, open }: { readonly r: DeskRow; readonly here: Here; readonly open: boolean }) {
  const look = lookOf(r);
  const href = hrefOf(here, r.id);
  const go = useOpen(href);
  const { lead, sub } = leadOf(r);
  return (
    <li className="dq-row" data-row={r.id} data-lane={r.lane} aria-current={open ? 'true' : undefined}>
      <DeskGlyph g={look.glyph} tone={look.tone} />
      <a className="dq-open" href={href} onClick={go}>
        {lead}
      </a>
      <Meta frees={r.weight.frees} at={r.at} />
      <span className="dq-about">
        {r.form === 'approval' ? <span className="dq-src">{r.key}</span> : <KeyChip k={r.key} {...(r.keyHref ? { href: r.keyHref } : {})} />}
        {r.also ? (
          <>
            {' and '}
            <KeyChip k={r.also.key} {...(r.also.href ? { href: r.also.href } : {})} />
          </>
        ) : null}{' '}
        {sub}
        {r.from ? (
          <>
            , from <PersonName who={r.from} />
          </>
        ) : null}
      </span>
      {r.started ? <span className="dq-about">{r.started}</span> : null}
      {r.holdsUp ? <span className="dq-hold">Holds up: {r.holdsUp}</span> : null}
    </li>
  );
}

function StackRow({ s, here, open }: { readonly s: NonNullable<Line['stack']>; readonly here: Here; readonly open: boolean }) {
  const href = hrefOf(here, s.id);
  const go = useOpen(href);
  const first = lookOf(s.rows[0]!);
  // It has waited as long as the first of them asked.
  const at = s.rows.reduce((a, r) => (r.at < a ? r.at : a), s.rows[0]!.at);
  return (
    <li className="dq-row" data-row={s.id} data-lane={s.lane} aria-current={open ? 'true' : undefined}>
      <DeskGlyph g={first.glyph} tone={first.tone} />
      <a className="dq-open" href={href} onClick={go}>
        {s.head}
        <span className="dq-cnt">{stackCount(s)}</span>
      </a>
      <Meta frees={s.rows.reduce((n, r) => n + r.weight.frees, 0)} at={at} />
      <span className="dq-about">{stackLine(s)}</span>
    </li>
  );
}

export function LineRow({ l, here, open }: { readonly l: Line; readonly here: Here; readonly open: string | undefined }) {
  return l.stack ? <StackRow s={l.stack} here={here} open={l.stack.id === open} /> : <Row r={l.row} here={here} open={l.row.id === open} />;
}

/** One lane: its diamond, its name and count, its order, its rows, and its tail folded. */
export function LaneGroup({ lane, rows, here, open, name, back }: { readonly lane: Lane; readonly rows: readonly DeskRow[]; readonly here: Here; readonly open: string | undefined; readonly name?: string; /** The way back to every lane, in place of the lane's order. */ readonly back?: ReactNode }) {
  if (!rows.length) return null;
  const at = foldAt(rows, lane);
  const [lines, rest] = [linesOf(rows.slice(0, at)), linesOf(rows.slice(at))];
  return (
    <section className={`dq-grp ln-${lane}`} aria-label={LANE_WORD[lane]}>
      <h2 className="dq-gh">
        <i className="dq-gd" />
        {lane === 'check' || here.lane ? <span className="dq-gn">{name ?? LANE_WORD[lane]}</span> : <a className="dq-gn" href={hrefOf({ ...here, lane })}>{LANE_WORD[lane]}</a>}
        <span className="dq-gc">{[...lines, ...rest].reduce((n, l) => n + lineSize(l), 0)}</span>
        {back ? <span className="dq-gs">{back}</span> : HINT[lane] ? <span className="dq-gs">{HINT[lane]}</span> : null}
      </h2>
      <ol className="dq-list">
        {lines.map((l) => (
          <LineRow key={lineId(l)} l={l} here={here} open={open} />
        ))}
      </ol>
      {rest.length ? (
        <details className="dq-fold" open={rest.some((l) => lineId(l) === open) || undefined}>
          <summary>
            <Icon name="right" size={12} />
            <span>{`${rest.length} more that nothing waits on`}</span>
          </summary>
          <ol className="dq-list">
            {rest.map((l) => (
              <LineRow key={lineId(l)} l={l} here={here} open={open} />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  );
}
