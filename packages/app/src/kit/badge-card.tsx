/**
 * What a badge is, in one card (VAN-5102): what it is for, its levels, how
 * its holder stands, and how many people here have it. The same card opens
 * over a badge wherever one shows (frame/badge-cards.tsx).
 */
import type { BadgeCard } from '../../../hub/src/badges/card.ts';
import { AnyBadge } from './badge.tsx';
import { StartButton } from './badge-parts.tsx';

const n = (x: number): string => x.toLocaleString('en-US');

export function BadgeCardBody({ card: c }: { readonly card: BadgeCard }) {
  return (
    <>
      <div className="bc-h">
        <AnyBadge art={c.art} size={c.art.look === 'pin' ? 48 : 76} mark={c.mark} rare={c.rare} />
        <div>
          <b>{c.art.name}</b>
          <span>{c.kind}</span>
        </div>
      </div>
      <p className="bc-does">{c.does}</p>
      {c.levels.length ? (
        <ol className="bc-levels" aria-label="Levels">
          {c.levels.map((l) => (
            <li key={l.name} className={l.got ? 'got' : ''}>
              <i className={`bc-m${l.metal}`} aria-hidden="true" />
              <span>{l.name}</span>
              <b>{n(l.need)}</b>
            </li>
          ))}
        </ol>
      ) : null}
      {c.next ? (
        <p className="bc-next">
          <progress max={c.next.need} value={c.next.count} aria-label={`${n(c.next.count)} of ${n(c.next.need)} ${c.next.to}`} />
          <span>
            {n(c.next.count)} of {n(c.next.need)} {c.next.to}. Only you see this
          </span>
        </p>
      ) : null}
      {c.facts.length ? (
        <ul className="bc-facts">
          {c.facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
      {c.start ? <StartButton start={c.start} /> : null}
    </>
  );
}
