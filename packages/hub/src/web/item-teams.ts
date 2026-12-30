/**
 * The teams on an item with parts (VAN-3050), as its page draws them: the
 * share each was given beside what it spent, how many open parts it has,
 * and what its pace rests on. A share is a plan, so a team past its own is
 * said, and nothing stops.
 */
import { hoursText } from '@vantage/layout';
import type { Card } from '../tracking/read.ts';

export interface TeamLine {
  readonly scope: string;
  readonly name: string;
  readonly share?: number;
  readonly spent?: number;
  /** The share and the spend in words. */
  readonly plan: string;
  readonly used: string;
  /** Its spend passes its share. */
  readonly over: boolean;
  /** Its open parts, and what their forecast rests on. */
  readonly pace?: string;
}

export interface ItemTeams {
  readonly rows: readonly TeamLine[];
  /** What is left to give, when shares were set and do not reach the whole. */
  readonly left?: string;
  /** The teams a reader who may set shares picks from. */
  readonly pick?: readonly { readonly id: string; readonly name: string }[];
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The teams on the item, and who may split it between them; nothing where one team does it all and the reader may not split it. */
export function itemTeams(c: Pick<Card, 'teams'>, pick: ItemTeams['pick']): ItemTeams | undefined {
  const rows = (c.teams ?? []).map((t): TeamLine => {
    const over = t.share !== undefined && t.spent !== undefined && t.spent > t.share;
    return {
      scope: t.scope,
      name: t.name,
      ...(t.share !== undefined ? { share: t.share } : {}),
      ...(t.spent !== undefined ? { spent: t.spent } : {}),
      plan: t.share !== undefined ? `${t.share}% planned` : 'No share set',
      used: t.spent ? `${t.spent}% spent, ${hoursText(t.hours)} h` : 'Nothing spent yet',
      over,
      ...(t.parts && t.pace ? { pace: `${t.parts} open part${t.parts === 1 ? '' : 's'}. ${t.pace.startsWith('from ') ? `Forecast ${t.pace}` : cap(t.pace)}.` } : {}),
    };
  });
  if (!rows.length && !pick?.length) return undefined;
  const given = rows.reduce((n, r) => n + (r.share ?? 0), 0);
  return { rows, ...(given && given < 100 ? { left: `${100 - given}% not given to a team` } : {}), ...(pick?.length ? { pick } : {}) };
}
