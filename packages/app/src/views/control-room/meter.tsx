/** How full a person's instructions are, whose words fill them, and a tool as a small tag: what the Instructions columns, a person's page, and a source's sheet all draw. */
import type { Pill, PillMark } from '../../../../hub/src/web/admin-pane/person-facts.ts';
import { piecesSay, type Hue, type Piece } from '../../../../hub/src/web/admin-pane/reads-facts.ts';
import { ToolLogo } from '../../kit/tool-logo.tsx';
import { Bars } from './trend.tsx';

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

/** A tool as it stands for one person: its app's logo, its name, and how many times, or its two weeks where some of it failed. */
export function ToolTag({ t, says = true, days }: { readonly t: Pick<Pill, 'name' | 'mark' | 'says' | 'app' | 'trend'>; readonly says?: boolean; /** What each day of its trend is called; none draws no days. */ readonly days?: readonly string[] }) {
  return (
    <span className={CLASS[t.mark]} title={`${t.name}: ${SAYS[t.mark]}${t.mark === 'fail' && t.says ? `, ${t.says}` : ''}`}>
      {t.mark === 'taken' ? <i>+</i> : null}
      <ToolLogo app={t.app} bad={t.mark === 'fail'} />
      {t.name}
      {says && t.trend && days ? <Bars t={t.trend} days={days} size="tag" /> : says && t.says !== undefined ? <small>{t.says}</small> : null}
    </span>
  );
}
export const PlainTag = ({ name, app }: { readonly name: string; readonly app: string }) => (
  <span className="tl p">
    <ToolLogo app={app} />
    {name}
  </span>
);

/** What the tags say, only the ways that are there. */
export function TagKey({ tags }: { readonly tags: readonly Pick<Pill, 'mark' | 'trend'>[] }) {
  const has = (m: PillMark): boolean => tags.some((t) => t.mark === m);
  return (
    <p className="tkey">
      {has('use') ? <span><small>23</small> used, times in 30 days</span> : null}
      {has('idle') ? <span className="o"><small>0</small> holds it, not used</span> : null}
      {has('held') ? <span className="o">No number: use not counted</span> : null}
      {tags.some((t) => t.trend) ? <span>Bars: the last two weeks, red for what failed</span> : null}
      {has('taken') ? <span className="g">+ taken away</span> : null}
    </p>
  );
}
