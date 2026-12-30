/**
 * The one small row a widget draws, on Today, a dashboard, and a space's
 * Overview: the row the home it reads draws, folded to a card's width. Its
 * mark (an item's ring, or a health dot for a program), its key where it is
 * an item, its title as a link to the thing, and one word on where it
 * stands where the card's name does not say it.
 */
import type { ReactNode } from 'react';
import type { RowClass } from '../../../hub/src/web/list/model.ts';
import type { TodayGoal } from '../../../hub/src/web/today-model.ts';
import { KeyChip, Ring } from '../kit/marks.tsx';

/** A row of a small card. */
export interface MiniRow {
  readonly key: string;
  readonly href: string;
  readonly title: string;
  /** One word on where it stands; absent where the card's own name says it. */
  readonly word?: ReactNode;
  readonly tone?: 'ask' | 'late' | undefined;
  /** The item's ring; absent where the row is not an item. */
  readonly ring?: RowClass | undefined;
  /** A program's health, as a dot in its color. */
  readonly health?: 'ok' | 'warn' | 'bad' | undefined;
  /** Shows the item's key before its title. */
  readonly keyed?: true;
}

export function Mini({ rows }: { readonly rows: readonly MiniRow[] }) {
  return (
    <ul className="wg-mini">
      {rows.map((r) => (
        <li key={r.key}>
          {r.ring ? <Ring cls={r.ring} /> : r.health ? <i className={`wg-hd g-${r.health}`} aria-hidden="true" /> : null}
          {r.keyed ? <KeyChip k={r.key} href={r.href} {...(r.ring ? { card: { title: r.title, mark: { ring: r.ring } } } : {})} /> : null}
          <a href={r.href}>{r.title}</a>
          {r.word ? (
            <span className="wg-w" data-tone={r.tone}>
              {r.word}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** A goal as its row: its ring, its title, and how far it is, marked when it is behind its own pace. */
export const goalRow = (g: TodayGoal): MiniRow => ({ key: g.key, href: g.href, title: g.title, word: `${Math.round(g.progress * 100)}%${g.behind ? ', behind' : ''}`, tone: g.behind ? 'late' : undefined, ring: g.class });
