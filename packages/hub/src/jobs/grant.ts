/**
 * A person's grant at the job runtime (VAN-3114). A personal job acts as
 * its person, so the runtime must hold a grant the sign-in provider gave
 * for them. The hub keeps what the runtime last said as a flag on the
 * person: held, none, or not known. It asks when something first needs the
 * answer (a personal job turned on, a fire, an item handed to an agent),
 * and a person's own visit to the hub passes them when the flag says none
 * (web/visit-pass.ts). A runtime that does not answer leaves the flag as
 * it was, so a hub beside a runtime that knows no pass sends nobody.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { secretResolver } from '../secrets.ts';
import { enqueue } from '../worker/jobs.ts';
import { SEND_TIMEOUT_MS } from '../events/broker.ts';
import { jobRunner } from './runner.ts';
import { homeOf } from '../proving/org.ts';

export type Grant = 'held' | 'none';

/** Why a fire for a person with no grant holds back, and what their job's card says. */
export const WAITS_ON_VISIT = "it starts after its person's next visit to the hub";

/** Where a person's browser goes to pass: the runtime's silent pass, and back to the page they asked for. Undefined when the runtime has no pages. */
export function passUrl(ctx: Pick<AppContext, 'config'>, address: string, back: string): string | undefined {
  const pages = jobRunner(ctx.config)?.pages;
  return pages ? `${pages}/api/consent?${new URLSearchParams({ silent: '1', person: address, return: back }).toString()}` : undefined;
}

/** Keeps what the runtime said of a person's grant. */
export async function keepGrant(db: Db, userId: string, grant: Grant): Promise<void> {
  await db.query('update users set runtime_grant = $2 where id = $1 and runtime_grant is distinct from $2', [userId, grant]);
}

/**
 * Asks the runtime whether it holds a person's grant, and keeps the
 * answer. Undefined when it cannot say: no runtime, no pass page, no
 * address, or an answer that is not the pass's. The flag then stays.
 */
export async function askGrant(ctx: AppContext, orgId: string, userId: string): Promise<Grant | undefined> {
  const runner = jobRunner(ctx.config);
  if (!runner?.pages) return undefined;
  const log = ctx.log.child({ task: 'jobs.grant', user: userId });
  const address = (await maybe<{ email: string | null }>(ctx.db, 'select lower(email) as email from users where id = $1 and org_id = $2', [userId, orgId]))?.email;
  if (!address) return undefined;
  try {
    const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, homeOf(orgId), log)(runner.token);
    const res = await ctx.fetch(new URL(`/v1/people/${encodeURIComponent(address)}/pass`, runner.events).toString(), { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
    const said: unknown = res.ok ? await res.json() : undefined;
    const held = said && typeof said === 'object' && 'held' in said && typeof said.held === 'boolean' ? said.held : undefined;
    if (held === undefined) {
      log.info('jobs.grant.unknown', { status: res.status });
      return undefined;
    }
    const grant: Grant = held ? 'held' : 'none';
    await keepGrant(ctx.db, userId, grant);
    log.info('jobs.grant', { grant });
    return grant;
  } catch (err) {
    log.warn('jobs.grant.failed', { error: (err as Error).message });
    return undefined;
  }
}

/** Queues one ask of the runtime about a person; a second while the first waits is dropped. A hub with no runtime pages queues nothing. */
export async function queueGrant(ctx: Pick<AppContext, 'config'>, db: Db, orgId: string, userId: string): Promise<void> {
  if (!jobRunner(ctx.config)?.pages) return;
  await enqueue(db, { orgId, kind: 'job-grant', payload: { user: userId }, dedupeKey: `job-grant:${userId}` });
}
