/**
 * A person steers, stops, and resumes an agent's run from the Floor
 * (VAN-5017, VAN-3080). Each is the hub's own act on the run's items, so the
 * same people may make it and history says who did:
 *
 * - Stop lets go of every claim the run holds now, for the person it acts
 *   for: each claim ends as `stopped`, and the run's next change to the item
 *   is refused. The run's person stops it; anyone else must write the item.
 * - Resume lifts a person's stop on a run that still beats: it may claim
 *   the items it was stopped on again, and hears so on its next beat.
 * - Steer leaves a note addressed to the run on the item it works, which
 *   reaches the run on its next beat and goes onto the broker for its
 *   runtime (VAN-3065: the item is where people talk to its run).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { onlyStarters } from '../tracking/start-asks.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { findItem, requireAuthor } from '../tracking/access.ts';
import { note, release, type WriteAnswer } from '../tracking/write.ts';
import { RUN_GONE_SQL } from '../tracking/liveness.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { channelName } from '../db/db.ts';
import { dropSaid } from '../tracking/wake-outcome.ts';
import { closeAsks } from '../tracking/run-asks.ts';
import { keepResumed, stoppedOn } from './news.ts';
import { keyed } from '../models/event-keys.ts';
import { STEER_MAX } from './words.ts';
import { overrides } from '../roles.ts';

interface RunRow {
  readonly id: string;
  readonly user_id: string | null;
  readonly agent_id: string | null;
  readonly gone: boolean;
  readonly resumed_at: Date | null;
}

async function runOf(ctx: AppContext, p: Principal, id: string): Promise<RunRow> {
  if (p.module || p.agent) throw forbidden('a person steers, stops, or resumes a run; an agent or an app never does');
  const r = await maybe<RunRow>(ctx.db, `select r.id, r.user_id, r.agent_id, ${RUN_GONE_SQL} as gone, r.resumed_at from runs r where r.org_id = $1 and r.id = $2`, [p.orgId, id]);
  if (!r || !r.agent_id) throw new HttpError(404, `no agent run ${id}`);
  return r;
}

/** Tells the run's person's open pages that one of their runs changed. */
async function tell(ctx: AppContext, userId: string | null): Promise<void> {
  if (userId) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, userId), '{"runs":true}');
}

/** The items a run claims now, and whose claim it is. */
async function claimsOf(ctx: AppContext, orgId: string, run: string): Promise<{ key: string; user: string; address: string | null }[]> {
  return ctx.db.query<{ key: string; user: string; address: string | null }>(
    'select i.key, i.claim_user as user, u.email as address from items i left join users u on u.id = i.claim_user where i.org_id = $1 and i.claim_run = $2 and i.claim_until > now() order by i.key',
    [orgId, run],
  );
}

/** Stops a run: each claim it holds ends as stopped. Answers the items it let go. */
export async function stopRun(ctx: AppContext, p: Principal, id: string): Promise<{ stopped: readonly string[] }> {
  const run = await runOf(ctx, p, id);
  const claims = await claimsOf(ctx, p.orgId, id);
  if (!claims.length) throw badRequest(`run ${id} holds no item now, so there is nothing to stop`);
  const stopped: string[] = [];
  for (const c of claims) {
    const person = c.user === p.userId ? 'me' : c.address;
    if (!person) throw badRequest(`${c.key}'s claim is for a person with no address, so only they stop it`);
    const r = await release(ctx, p, c.key, person, undefined);
    if (r.status === 'done') stopped.push(c.key);
  }
  if (stopped.length) {
    await dropSaid(ctx.db, p.orgId, id);
    await closeAsks(ctx.db, p.orgId, id);
  }
  await tell(ctx, run.user_id);
  ctx.log.info('run.stop', { run: id, items: stopped.length });
  return { stopped };
}

/** Resumes a run a person stopped: it may claim those items again, and hears so on its next beat. */
export async function resumeRun(ctx: AppContext, p: Principal, id: string): Promise<{ items: readonly string[] }> {
  const run = await runOf(ctx, p, id);
  if (run.gone) throw badRequest(`run ${id} no longer beats, so nothing is there to resume; its agent's next session takes the work from its queue`);
  const items = await stoppedOn(ctx.db, p.orgId, id, run.resumed_at);
  if (!items.length) throw badRequest(`nobody stopped run ${id} on an item that is still free, so there is nothing to resume`);
  for (const key of items) {
    const f = await findItem(ctx, p, key);
    const own = run.user_id === p.userId;
    if (!own && !overrides(p)) requireAuthor(f);
    // A run back at work is a start (VAN-2045), but for the person's own session on work they picked up themselves.
    if (!own || (f.item.go && !f.item.go.walkIn)) await onlyStarters(ctx.db, p, f.item.workspaceId, `puts a builder back on ${key}`, 'Press Start on it to ask them');
  }
  await ctx.db.query('update runs set resumed_at = now(), resumed_by = $3 where org_id = $1 and id = $2', [p.orgId, id, p.userId]);
  await keepResumed(ctx.db, p.orgId, id, p.userId, items);
  await tell(ctx, run.user_id);
  ctx.log.info('run.resume', { run: id, items: items.length });
  return { items };
}

/** Steers a run with a note on the item it works now, else the item it last acted on. */
export async function steerRun(ctx: AppContext, p: Principal, id: string, text: string): Promise<WriteAnswer> {
  await runOf(ctx, p, id);
  const words = text.trim();
  if (!words) throw badRequest('a steer has words');
  if (words.length > STEER_MAX) throw badRequest(`a steer is at most ${STEER_MAX} characters; say more on the item itself`);
  const on =
    (await maybe<{ key: string }>(ctx.db, 'select key from items where org_id = $1 and claim_run = $2 and claim_until > now() order by updated_at desc limit 1', [p.orgId, id])) ??
    (await maybe<{ key: string }>(ctx.db, `select i.key from ${keyed('$1', "'run:' || $2::text")} k join items i on i.id = k.item_id order by k.position desc limit 1`, [p.orgId, id]));
  if (!on) throw badRequest(`run ${id} has touched no item to leave a note on`);
  // The note is addressed to the run, so the broker carries it to the runtime as well as the run's next beat (VAN-3065).
  const r = await note(ctx, p, on.key, words, undefined, { to: id });
  ctx.log.info('run.steer', { run: id, item: on.key });
  return r;
}
