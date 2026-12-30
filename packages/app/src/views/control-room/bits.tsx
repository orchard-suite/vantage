/** The small parts every piece of the Control room draws with: a mark, a bar, and the days of a month. */
import type { ReactNode } from 'react';
import { kin, type Mark } from '../../../../hub/src/web/admin-pane/facts.ts';
import type { PaneModel } from '../../../../hub/src/web/admin-pane/shape.ts';

export const Mk = ({ is }: { readonly is: Mark | '' }) => (is ? <i className={`mk ${is}`} /> : <i />);

const SAYS: Readonly<Record<Exclude<Mark, 'gap'>, string>> = {
  use: 'holds it and used it',
  idle: 'holds it, not used in 30 days',
  fail: 'fails for them',
  held: 'holds it, use not counted',
  none: 'does not hold it',
};
export const markSays = (is: Mark, m: PaneModel): string => (is === 'gap' ? `their ${kin(m)} has it, they do not` : SAYS[is]);

export const Quiet = ({ children }: { readonly children: ReactNode }) => <span className="mut op-small">{children}</span>;

/** One line of a cut: its name, how long its bar is of the longest, and the part of it that was told, in blue. */
export function Bar({ name, v, most, says, told, bad }: { readonly name: string; readonly v: number; readonly most: number; readonly says: string; readonly told?: number; readonly bad?: true }) {
  return (
    <span className="hb">
      <span>{name}</span>
      <span className={`t${bad ? ' r' : ''}`} style={{ width: `${Math.max(1, (v / (most || 1)) * 100)}%` }}>
        {told === undefined ? null : <u style={{ width: `${v ? Math.min(100, (told / v) * 100) : 0}%` }} />}
      </span>
      <span className="num">{says}</span>
    </span>
  );
}

/** A bar for each day: the part that was told in blue, and over it the part only the person's computer reported. */
export function Days({ days, values, told, seen, says, small }: { readonly days: readonly string[]; readonly values: readonly number[]; readonly told?: readonly number[]; readonly seen?: readonly number[]; readonly says: string; readonly small?: true }) {
  const most = Math.max(...values, 0.01);
  const [first, last] = [days[0], days.at(-1)];
  const share = (of: readonly number[] | undefined, i: number, v: number): number => (v ? Math.min(100, ((of?.[i] ?? 0) / v) * 100) : 0);
  return (
    <>
      <div className={small ? 'dayb' : 'chart'} role="img" aria-label={says}>
        {values.map((v, i) => (
          <i key={i} title={days[i]} style={{ height: `${(v / most) * 100}%` }}>
            {told ? <u style={{ height: `${share(told, i, v)}%` }} /> : null}
            {share(seen, i, v) ? <s style={{ bottom: `${share(told, i, v)}%`, height: `${share(seen, i, v)}%` }} /> : null}
          </i>
        ))}
      </div>
      <div className="ax">
        <span>{first}</span>
        {!small && days.length > 4 ? <span>{days[Math.floor((days.length - 1) / 2)]}</span> : null}
        {last === first ? null : <span>{last}</span>}
      </div>
    </>
  );
}
