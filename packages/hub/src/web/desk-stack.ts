/**
 * The card of a stack (desk/stack.ts): one question asked of three or more
 * items, each item with its own answer, read as the Inbox draws it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { stackMeta, stackWords, type Stack } from '../desk/stack.ts';
import { questionFor } from '../tracking/questions.ts';
import type { Question } from '../tracking/state.ts';
import type { StackView } from './desk-stage-model.ts';

/** The stack's card: every item whose question still waits, in the row's order. */
export async function stackView(ctx: AppContext, p: Principal, s: Stack): Promise<StackView> {
  const rows = await ctx.db.query<{ key: string; questions: Question[] }>('select key, questions from items where org_id = $1 and key = any($2::text[])', [p.orgId, s.rows.map((r) => r.key)]);
  const asked = new Map(rows.map((r) => [r.key, questionFor(r, p)]));
  const of = s.rows.flatMap((row) => {
    const q = asked.get(row.key);
    return q ? [{ row, q }] : [];
  });
  return {
    id: s.id,
    lane: s.lane,
    who: s.rows[0]!.who,
    ...stackWords(s, of.map((x) => x.q)),
    items: of.map(({ row, q }) => {
      const meta = stackMeta(q) ?? row.space;
      return { row: row.id, key: row.key, title: row.title, href: row.href, question: q.id, ...(meta ? { meta } : {}) };
    }),
  };
}
