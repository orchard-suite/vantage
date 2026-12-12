/**
 * Goals as a hub would answer them, for tests, for the example, and for
 * looking at the tree: a shop's goals on one day, with a line above the
 * reader's cut, a goal that is part of two, goals behind their pace, and
 * one that is part of nothing. `goalForest` makes a tree of any size.
 */
import type { GoalConfidence, GoalNode, GoalTreeData } from './types.ts';

const goal = (key: string, title: string, owner: string, parents: GoalNode['parents'], extra: Partial<GoalNode> = {}): GoalNode => ({ key, title, owner, url: `/w/shop/work/${key}`, parents, ...extra });

export const GOALS_FIXTURE: GoalTreeData = {
  goals: [
    goal('AGL-1', 'Shoppers trust every price on the shelf', 'Dee', [], { attributed: 0.5, attested: 0.21, pace: 0.9, quiet: true }),
    goal('TGL-1', 'Prices are right in every channel', 'Cy', [{ key: 'AGL-1', share: 0.6 }], { attributed: 0.52, attested: 0.18, pace: 0.9, quiet: true }),
    goal('TGL-2', 'The platform runs a month with no page at night', 'Cy', [{ key: 'AGL-1', share: 0.4 }], { attributed: 0.6, attested: 0.12, pace: 0.9, confidence: 'high' }),
    goal('BCN-50', 'Every store sells at the right price', 'Ada', [{ key: 'TGL-1', share: 0.7 }], { attributed: 0.56, attested: 0.2, pace: 0.9 }),
    goal('PAY-4', 'Refunds settle the same day', 'Sam', [{ key: 'TGL-1', share: 0.3 }, { key: 'TGL-2', share: 0.2 }], { attributed: 0.55, attested: 0, pace: 0.9, behind: true }),
    goal('BCN-48', 'Half the stores print their own labels', 'Ada', [{ key: 'BCN-50', share: 0.4 }], { attributed: 0.22, attested: 0, pace: 0.9, behind: true, confidence: 'medium' }),
    goal('BCN-49', 'Ten stores try the new shelf labels', 'Ada', [{ key: 'BCN-48', share: 0.5 }], { attributed: 0.2, attested: 0, pace: 0.1, behind: true, confidence: 'low' }),
    goal('BCN-51', 'Train the store crews on the printers', 'Sam', [{ key: 'BCN-48', share: 0.5 }], { attributed: 0.1, attested: 0.15, pace: 0.1 }),
    goal('BCN-47', 'Checkout answers in under a second', 'Ada', [{ key: 'BCN-50', share: 0.3 }], { attributed: 0.85, attested: 0, pace: 0.9, confidence: 'high' }),
    goal('BCN-46', 'Every store reads prices from the cache', 'Ada', [{ key: 'BCN-50', share: 0.3 }], { attributed: 0.7, attested: 0.22, pace: 0.9, confidence: 'high' }),
    goal('PGL-1', 'A deploy never wakes anyone', 'Bob', [{ key: 'TGL-2', share: 0.5 }], { attributed: 0.67, attested: 0, pace: 0.9, behind: true }),
    goal('PGL-2', 'Every alert names its runbook', 'Bob', [{ key: 'TGL-2', share: 0.3 }], { attributed: 0.78, attested: 0, pace: 0.9 }),
    goal('BCN-52', 'Two store managers mentor a new hire', 'Ada', [], { apart: true }),
  ],
};

const WHO = ['Ada', 'Sam', 'Bob', 'Cy', 'Dee'] as const;
const WHAT = ['Every store', 'Checkout', 'The price cache', 'Each refund', 'The label printer', 'Each store crew', 'The night deploy', 'The order line', 'Each return', 'The shelf label', 'Each alert', 'Every new hire'] as const;
const DOES = ['answers in under a second', 'runs a month with no page', 'settles the same day', 'reads from one source', 'is right in every channel', 'names its runbook', 'ships without a hand-off', 'is checked every morning', 'costs a tenth less', 'holds through the holiday rush'] as const;
const SURE: readonly (GoalConfidence | undefined)[] = ['high', undefined, 'medium', undefined, 'high', 'low', undefined];

/** A number from 0 to 1 that is the same for the same goal on every run. */
const part = (i: number, salt: number): number => (((i + 1) * 2654435761 + salt * 40503) >>> 0) / 4294967296;

/**
 * A tree of `count` goals under one top goal: three goals are a goal and
 * two under it, thirty a goal over four and the rest under those, three
 * hundred a goal over six, thirty under those, and the rest under them.
 */
export function goalForest(count: number): GoalTreeData {
  const levels = count <= 3 ? [count - 1] : count <= 40 ? [4, count - 5] : [6, 30, count - 37];
  const up: (number | undefined)[] = [undefined];
  let above = [0];
  for (const size of levels) {
    const here: number[] = [];
    // Each goal of the level before takes its turn, so the level is spread evenly, and a goal's own goals stand together.
    for (const p of above) for (let k = 0; k < Math.ceil(size / above.length); k++) if (here.length < size) here.push(up.push(p) - 1);
    above = here;
  }
  const kids = new Map<number, number[]>();
  up.forEach((p, i) => p !== undefined && kids.set(p, [...(kids.get(p) ?? []), i]));
  const weight = (i: number): number => 1 + (i % 3);
  return {
    goals: up.slice(0, Math.max(1, count)).map((p, i): GoalNode => {
      const pace = 0.35 + part(i, 1) * 0.4;
      const done = Math.min(1, part(i, 2) * 1.1);
      const sure = SURE[i % SURE.length];
      const share = p === undefined ? undefined : weight(i) / kids.get(p)!.reduce((sum, k) => sum + weight(k), 0);
      return {
        key: `GOL-${i + 1}`,
        title: `${WHAT[i % WHAT.length]} ${DOES[(i * 7) % DOES.length]}`,
        owner: WHO[i % WHO.length]!,
        url: `/w/shop/work/GOL-${i + 1}`,
        attributed: Math.round(done * 70) / 100,
        attested: Math.round(done * 30) / 100,
        pace: Math.round(pace * 100) / 100,
        behind: done < pace - 0.1,
        ...(sure ? { confidence: sure } : {}),
        parents: p === undefined ? [] : [{ key: `GOL-${p + 1}`, share: Math.round(share! * 100) / 100 }],
      };
    }),
  };
}
