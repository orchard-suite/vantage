/** What became of what Sprout wrote for people to send: each one waits for its person, who sends it as it is, changes it first, or throws it away. */
import type { Db } from '../../db/db.ts';
import { dayFrom, type Span } from './facts.ts';
import { startOf } from './trouble.ts';

export interface Drafts {
  /** Waited for their person's yes. */
  readonly held: number;
  readonly kept: number;
  readonly changed: number;
  readonly thrown: number;
}
export const settled = (d: Drafts): number => d.kept + d.changed + d.thrown;

export async function draftsIn(db: Db, orgId: string, s: Span): Promise<Drafts> {
  const rows = await db.query<{ outcome: string; n: number }>('select outcome, count(*)::int as n from sprout_act_counts where org_id = $1 and created_at >= $2 and created_at < $3 group by outcome', [orgId, startOf(s.from), startOf(dayFrom(s.to, 1))]);
  const n = (outcome: string): number => rows.find((r) => r.outcome === outcome)?.n ?? 0;
  // One changed is sent too, and one written again takes the place of a cancelled one.
  return { held: n('held'), kept: Math.max(0, n('sent') - n('changed')), changed: n('changed'), thrown: Math.max(0, n('cancelled') - n('replaced')) };
}
