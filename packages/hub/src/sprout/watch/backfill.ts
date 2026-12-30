/**
 * Describes the answers given before the hub kept what each one did, once:
 * each conversation is read whole, its answers' rows are filled in, and an
 * answer that never had a row, since it died before it began or ran on the
 * person's own machine, gets one. The counts take a conversation's answers
 * only after this has read it, so nothing is counted twice or half known.
 */
import type { AppContext } from '../../context.ts';
import type { Db } from '../../db/db.ts';
import { randomId } from '../../crypto.ts';
import { HOSTED_RUN } from '../../auth/principal.ts';
import { SHARED_HOST } from '../hosts.ts';
import { describeTurn } from './describe.ts';
import { deadWhy } from './fail-kind.ts';
import { keepFails } from './fails.ts';
import { foldTurns } from './fold.ts';

const AT_ONCE = 10;

async function describeAll(tx: Db, c: { id: string; org_id: string; user_id: string; host: string | null; run: string | null; chief: boolean }): Promise<void> {
  const ends = await tx.query<{ turn: string; at: Date; outcome: string | null; error: string | null }>(
    "select body->>'turn' as turn, at, body->>'outcome' as outcome, body->>'error' as error from sprout_events where conversation_id = $1 and body->>'kind' = 'turn.ended' and body->>'turn' is not null order by seq",
    [c.id],
  );
  const place = c.host === null || c.host === SHARED_HOST ? 'shared' : 'own';
  for (const e of ends) {
    const did = await describeTurn(tx, c.id, e.turn);
    const failed = e.outcome === 'failed';
    const why = failed ? deadWhy(e.error ?? undefined, undefined) : null;
    const put = [did.firstMs ?? null, JSON.stringify(did.parts), did.askedFrom ?? null, JSON.stringify(did.acts), did.again];
    const kept = await tx.query<{ id: string }>(
      `update sprout_turn_rows set turn = $3, why = coalesce($4, why), first_ms = $5, parts = $6, asked_from = $7, acts = $8, again = $9, place = $10
        where id = (select id from sprout_turn_rows where conversation_id = $1 and (turn = $3 or (turn is null and created_at between $2::timestamptz - interval '5 seconds' and $2::timestamptz + interval '5 seconds')) order by abs(extract(epoch from created_at - $2::timestamptz)) limit 1) returning id`,
      [c.id, e.at, e.turn, why, ...put, place],
    );
    if (!kept.length)
      await tx.query(
        `insert into sprout_turn_rows (id, org_id, user_id, conversation_id, model, outcome, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, run, turn, created_at, place, why, first_ms, parts, asked_from, acts, again, chief)
         values ($1, $2, $3, $4, '', $5, 0, 0, 0, 0, 0, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [`trn_${randomId()}`, c.org_id, c.user_id, c.id, e.outcome ?? 'done', c.run, e.turn, e.at, place, why, ...put, c.chief],
      );
    await keepFails(tx, c.org_id, c.user_id, did.fails, c.run !== null);
  }
}

/** Reads a few conversations nobody has described yet; answers how many it read. */
export async function describePast(ctx: AppContext): Promise<number> {
  return ctx.db.transaction(async (tx) => {
    const rows = await tx.query<{ id: string; org_id: string; user_id: string; host: string | null; run: string | null; chief: boolean }>(
      `select c.id, c.org_id, c.user_id, c.host, coalesce(c.job_run, case when c.works = 'start' then '${HOSTED_RUN}' || c.id end) as run, c.day is not null as chief from sprout_undescribed u join sprout_conversation_rows c on c.id = u.conversation_id order by c.updated_at desc limit ${AT_ONCE} for update of u skip locked`,
    );
    for (const c of rows) await describeAll(tx, c);
    if (rows.length) await tx.query('delete from sprout_undescribed where conversation_id = any($1::text[])', [rows.map((c) => c.id)]);
    return rows.length;
  });
}

/** Reads every conversation left, a few at a time, counting as it goes. */
export async function describeAllPast(ctx: AppContext): Promise<void> {
  let read = 0;
  for (let n = await describePast(ctx); n; n = await describePast(ctx)) {
    read += n;
    await foldTurns(ctx);
  }
  if (read) ctx.log.info('sprout.watch.described', { conversations: read });
}
