/**
 * The address a space takes requests by mail at (VAN-3155 point 15). Its
 * owner names it in its settings (`mail`), and Dispatch, which reads the
 * mailbox, is told the hub's whole set of them: it hands over only mail
 * sent to one of these. An address is in one space alone.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { normalAddress } from '../auth/address.ts';
import { badRequest, HttpError } from '../http.ts';
import { takesAnswers } from '../notify/reply-token.ts';

const TIMEOUT_MS = 10_000;

/** The address in a space's settings, while the hub takes mail. */
export function mailOf(ctx: Pick<AppContext, 'config'>, settings: Readonly<Record<string, unknown>> | undefined): string | undefined {
  const mail = settings?.['mail'];
  return typeof mail === 'string' && takesAnswers(ctx.config) ? mail : undefined;
}

/** The address a space takes mail at now, by its id. */
export const spaceMail = async (ctx: AppContext, workspaceId: string): Promise<string | undefined> => mailOf(ctx, (await maybe<{ settings: Record<string, unknown> }>(ctx.dbRead, 'select settings from workspaces where id = $1', [workspaceId]))?.settings);

/** The space in service that takes mail at an address. */
export const spaceByMail = (db: Db, orgId: string, address: string): Promise<{ id: string; slug: string; name: string } | undefined> =>
  maybe(db, "select id, slug, name from workspaces where org_id = $1 and settings ->> 'mail' = $2 and disabled_at is null", [orgId, normalAddress(address) ?? '']);

/** Every address the hub's spaces in service take mail at. */
const addresses = async (db: Db, but?: string): Promise<string[]> => (await db.query<{ mail: string }>("select settings ->> 'mail' as mail from workspaces where settings ->> 'mail' is not null and disabled_at is null and id is distinct from $1 order by 1", [but ?? null])).map((r) => r.mail);

/** Tells Dispatch the whole set, and throws with its own reason when it refuses one. */
async function register(ctx: AppContext, set: readonly string[]): Promise<void> {
  const { DISPATCH_URL: base, DISPATCH_TOKEN: token } = ctx.config;
  let res: Response;
  try {
    res = await ctx.fetch(`${base}/v1/addresses`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ addresses: set }), signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    ctx.log.warn('space.mail.unreached', { addresses: set.length, error: (err as Error).message });
    throw new HttpError(502, 'Dispatch, which reads the mail, did not answer, so nothing changed; try again in a minute');
  }
  if (res.ok) return void ctx.log.info('space.mail.registered', { addresses: set.length });
  const why = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? `it answered ${res.status}`;
  ctx.log.warn('space.mail.refused', { addresses: set.length, status: res.status });
  throw new HttpError(res.status === 400 || res.status === 409 ? res.status : 502, `Dispatch, which reads the mail, did not take the address: ${why}`);
}

/** Checks the address a space's owner names, or none, and has Dispatch take mail there; answers it as the settings keep it. */
export async function keptMail(ctx: AppContext, ws: { readonly id: string }, named: string | null): Promise<string | undefined> {
  if (named !== null && !takesAnswers(ctx.config)) throw badRequest('this hub takes no mail: an admin names the client Dispatch signs in with first (DISPATCH_CLIENT_ID)');
  const mail = named === null ? undefined : normalAddress(named);
  if (named !== null && !mail) throw badRequest(`${named} is no mail address`);
  if (mail && (await maybe(ctx.db, "select 1 from workspaces where settings ->> 'mail' = $1 and id <> $2", [mail, ws.id]))) throw new HttpError(409, `another space takes mail at ${mail}; an address is in one space alone`);
  if (takesAnswers(ctx.config)) await register(ctx, [...(await addresses(ctx.db, ws.id)), ...(mail ? [mail] : [])]);
  return mail;
}

/** Tells Dispatch the set again, as the daily clean-up does: a space archived or restored since, or a Dispatch that lost it, is put right. */
export async function resendAddresses(ctx: AppContext): Promise<void> {
  if (!takesAnswers(ctx.config)) return;
  // A refusal is in the log already, and the next pass asks again.
  await register(ctx, await addresses(ctx.db)).catch(() => undefined);
}
