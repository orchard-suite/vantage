/**
 * Records drafted as a batch, ruled in one sitting. A batch is the records
 * of one registry that name the same `batch`, such as one record per program
 * drafted from one template. The Inbox shows those that wait on a person as
 * one card with a table, and one act rules the rows the person ticks: each
 * row is still its own record, ruled through its own gate, so a row the
 * person may not rule is refused alone and the rest go through.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import { leadOf } from './lead.ts';
import { placedByIds } from './repo.ts';
import { present, recordUrl } from './read.ts';
import { ruleableIds, ruleDecision } from './rule.ts';
import { updateDecision } from './write.ts';
import { WAITING_SQL } from './authority.ts';

/** One row of a batch's table: the record, what accepting it binds, and who it names to decide it. */
export interface BatchRow {
  readonly ref: string;
  readonly title: string;
  readonly lead: string;
  readonly url: string;
  readonly deciders: readonly string[];
  readonly updated: string;
}

/** The most rows one batch's card holds; a batch larger than this is ruled a page at a time. */
export const BATCH_MAX = 200;

/** The records of one batch that wait on the person now, in key order. */
export async function batchWaitingOn(ctx: AppContext, p: Principal, registry: string, batch: string): Promise<BatchRow[]> {
  const ids = (
    await ctx.dbRead.query<{ id: string }>(
      `select d.id from decisions d join decision_registries r on r.id = d.registry_id
        where d.org_id = $1 and r.prefix = $2 and d.batch = $3 and ${WAITING_SQL} and d.promotion is null and d.revision is null order by d.number limit ${BATCH_MAX}`,
      [p.orgId, registry, batch],
    )
  ).map((r) => r.id);
  const mine = await ruleableIds(ctx.dbRead, p, ids);
  const placed = await placedByIds(ctx.dbRead, p.orgId, ids.filter((id) => mine.has(id)));
  return (await present(ctx, p, placed)).map((d) => ({ ref: d.ref, title: d.title, lead: leadOf(d.decision), url: recordUrl(d.workspace, d.ref), deciders: d.deciders, updated: d.updatedOn }));
}

const Refs = z.union([z.literal(true), z.array(z.string().trim().min(1).max(40)).min(1).max(BATCH_MAX)]);

/** One act on a batch: accept, decline with why, or send to the person who decides them; on every row, or the rows named. */
export const BatchRulingSchema = z.union([
  z.object({ batch: z.string().trim().min(1).max(120), refs: Refs.default(true), accept: z.literal(true), note: z.string().trim().min(1).max(500).optional() }).strict(),
  z.object({ batch: z.string().trim().min(1).max(120), refs: Refs.default(true), decline: z.string().trim().min(1, 'say why they are declined').max(500) }).strict(),
  z.object({ batch: z.string().trim().min(1).max(120), refs: Refs.default(true), send: z.string().trim().min(1, 'name the person who decides them').max(120) }).strict(),
]);

/** What one act on a batch did: the records it ruled or sent, and each it could not, with why. */
export interface BatchResult {
  readonly state: 'done' | 'failed';
  readonly message: string;
  readonly done: readonly string[];
  readonly refused: readonly { readonly ref: string; readonly why: string }[];
}

/** Rules the ticked rows of a batch, each as its own record through its own gate. */
export async function ruleBatch(ctx: AppContext, p: Principal, registry: string, input: unknown): Promise<BatchResult> {
  const parsed = BatchRulingSchema.safeParse(input);
  if (!parsed.success) throw badRequest('send batch with accept: true (and an optional note), decline: why, or send: the person who decides them; refs: true for every row, or the keys of the rows');
  const v = parsed.data;
  const rows = await batchWaitingOn(ctx, p, registry, v.batch);
  const picked = v.refs === true ? rows : rows.filter((r) => (v.refs as string[]).includes(r.ref));
  if (!picked.length) throw new HttpError(409, `no record of ${registry}'s batch "${v.batch}" that you named waits on you`);
  const done: string[] = [];
  const refused: { ref: string; why: string }[] = [];
  for (const r of picked) {
    try {
      if ('send' in v) await updateDecision(ctx, p, r.ref, { deciders: [v.send], message: `sent to ${v.send}, who decides it` }, 'viewer');
      else await ruleDecision(ctx, p, r.ref, 'accept' in v ? { accept: true, ...(v.note ? { note: v.note } : {}) } : { decline: v.decline });
      done.push(r.ref);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      refused.push({ ref: r.ref, why: err.message });
    }
  }
  const verb = 'send' in v ? `sent to ${v.send}` : 'accept' in v ? 'accepted' : 'declined';
  const message = `${done.length} of ${picked.length} ${verb}${refused.length ? `; ${refused.map((x) => `${x.ref}: ${x.why}`).join('; ')}` : ''}`;
  ctx.log.info('decision.batch_ruled', { registry, batch: v.batch, act: 'send' in v ? 'send' : 'accept' in v ? 'accept' : 'decline', done: done.length, refused: refused.length });
  return { state: done.length ? 'done' : 'failed', message, done, refused };
}
