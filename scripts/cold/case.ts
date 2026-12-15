/**
 * The cold reader's cases (VAN-0014 points 5 and 10): each is a card or a
 * page of the hub, read as text on the eval world and judged by the cold
 * reader (packages/hub/src/desk/cold-judge.ts). A case is one file in
 * `cases/`, named for what it reads. The daily eval run judges them like
 * any other case (scripts/eval-gate.ts).
 */
import type { Principal } from '../../packages/hub/src/auth/principal.ts';
import type { Judged } from '../../packages/hub/src/desk/cold-judge.ts';
import type { Caller, CaseHub } from '../../packages/hub/src/evals/case-hub.ts';
import type { TestApp } from '../../packages/hub/src/testing.ts';
import type { Shop } from '../../evals/worlds/shop.ts';

/** The eval world a case reads: the shop, with a question that waits on Ada. */
export interface ColdWorld {
  readonly t: TestApp;
  readonly hub: CaseHub;
  readonly ada: Caller;
  /** Ada as the hub's stores know her. */
  readonly reader: Principal;
  readonly shop: Shop;
  /** A page of the hub as the words Ada sees on it; `as: 'dee'` reads it as Dee, who joined the shop today and holds nothing yet (VAN-5066). */
  page(path: string, as?: 'ada' | 'dee'): Promise<string>;
  /** Where an item's page is. */
  pathOf(key: string): Promise<string>;
}

export interface ColdCase {
  readonly description: string;
  readonly what: Judged;
  /** A case the judge must fail: a card kept as it once read, to prove the judge still catches it. */
  readonly expect?: 'fail';
  /** The text the judge reads. */
  text(world: ColdWorld): Promise<string>;
}
