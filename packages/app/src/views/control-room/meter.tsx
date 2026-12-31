/** How full a person's instructions are, whose words fill them, and a tool as a small tag: what the Instructions columns, a person's page, and a source's sheet all draw. */
import type { ReactNode } from 'react';
import type { Pill, PillMark } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import { piecesSay, type Hue, type Piece } from '../../../../hub/src/web/admin-pane/reads-facts.ts';
import { NO, YES } from './cells.tsx';

export const n = (v: number): string => v.toLocaleString('en-US');

/** A bar that is full at what a whole stack may hold, a part for each source. */
export function Meter({ pieces, budget }: { readonly pieces: readonly Piece[]; readonly budget: number }) {
  return (
    <span className="mtr" role="img" aria-label={piecesSay(pieces)}>
      {pieces.map((x, i) => (x.chars ? <i key={i} className={x.hue} title={piecesSay([x])} style={{ width: `${((x.chars / budget) * 100).toFixed(2)}%` }} /> : null))}
    </span>
  );
}

export const Dot = ({ hue }: { readonly hue: Hue }) => <i className={`sw ${hue}`} aria-hidden />;

const CLASS: Readonly<Record<PillMark, string>> = { use: 'tl', idle: 'tl o', held: 'tl o', fail: 'tl f', taken: 'tl g' };
const SAYS: Readonly<Record<PillMark, string>> = { use: 'used', idle: 'not used in 30 days', held: 'use not counted', fail: 'fails', taken: 'taken away' };

/** A tool as it stands for one person. */
export function ToolTag({ t, says = true }: { readonly t: Pick<Pill, 'name' | 'mark' | 'says'>; readonly says?: boolean }) {
  return (
    <span className={CLASS[t.mark]} title={`${t.name}: ${SAYS[t.mark]}`}>
      {t.mark === 'taken' ? <i>+</i> : t.mark === 'fail' ? NO : YES}
      {t.name}
      {says && t.says !== undefined ? <small>{t.says}</small> : null}
    </span>
  );
}
export const PlainTag = ({ name }: { readonly name: string }) => <span className="tl p">{name}</span>;

const KEY: Readonly<Record<PillMark, ReactNode>> = {
  use: <span key="use">{YES}<small>23</small> used, times in 30 days</span>,
  idle: <span key="idle" className="o">{YES}<small>0</small> holds it, not used</span>,
  held: <span key="held" className="o">{YES} use not counted</span>,
  fail: <span key="fail" className="f">{NO} fails</span>,
  taken: <span key="taken" className="g">+ taken away</span>,
};
/** What the marks on the tags say, only those that are there. */
export const TagKey = ({ marks }: { readonly marks: ReadonlySet<PillMark> }) => <p className="tkey">{(Object.keys(KEY) as PillMark[]).filter((k) => marks.has(k)).map((k) => KEY[k])}</p>;
