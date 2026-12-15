/**
 * The machines a person named as hosts (ORC-0077): a conversation its
 * person starts on one runs there, in the agent app that machine has, with
 * the person's own sign-ins. A machine hosts only its own person's
 * conversations, and only where the estate lets people name one
 * (`hosts.own_machines` in Sprout's settings). The setting is the admin's
 * switch: off, no machine is named, no conversation is sent to one, and a
 * machine's line to the hub is refused. The shared host is Graft, which runs
 * a conversation on an agent template its person holds, in a sandbox of its
 * own, where the estate turns it on (`hosts.shared`).
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { forbidden, HttpError, notFound } from '../http.ts';
import { isRunner } from '../jobs/view.ts';
import { allowance, left } from '../revise/limits.ts';
import { overrides } from '../roles.ts';
import type { SproutHost } from './contract.ts';
import { sproutSettings } from './settings.ts';
import type { Owner } from './store.ts';

/** One person's machine. */
export interface HostKey extends Owner {
  readonly machine: string;
}

/** The host a conversation names when it runs on the shared host, Graft, in a sandbox of its own. No machine takes this name. */
export const SHARED_HOST = 'sandbox';

/** The shared host's line: every person's conversations on it, in one organization. */
export interface SharedLine {
  readonly orgId: string;
  readonly machine: typeof SHARED_HOST;
  readonly userId?: undefined;
}

/** A line to a host: one person's machine, or the shared host. */
export type Line = HostKey | SharedLine;

/** The shared host's line for an organization. */
export const sharedLine = (orgId: string): SharedLine => ({ orgId, machine: SHARED_HOST });

/** Whether the organization runs conversations on agent templates on the shared host. */
export async function sharedHost(db: Db, orgId: string): Promise<boolean> {
  return (await sproutSettings(db, orgId)).sharedHost;
}

/** How long a machine's line may be quiet before a conversation says it waits on the machine. */
export const HOST_AWAY_MS = 45_000;

/** The longest name a machine may take. */
export const MACHINE_MAX = 200;

const OFF = "this hub's admins have not let people name their own machine as a host";

/** Whether the estate lets people name their own machine as a host. */
export async function ownMachines(db: Db, orgId: string): Promise<boolean> {
  return (await sproutSettings(db, orgId)).ownMachines;
}

/** Names a machine as a host of its person's conversations. Naming one again changes nothing. */
export async function nameHost(db: Db, key: HostKey): Promise<void> {
  if (!(await ownMachines(db, key.orgId))) throw new HttpError(403, OFF);
  if (key.machine === SHARED_HOST) throw new HttpError(409, `${SHARED_HOST} is the name of the hub's shared host; give the machine another`);
  await db.query('insert into sprout_hosts (org_id, user_id, machine) values ($1, $2, $3) on conflict do nothing', [key.orgId, key.userId, key.machine]);
}

/** Takes a machine away as a host, with every command on its way there. Its conversations keep their words, and run nowhere until it is named again. */
export async function unnameHost(db: Db, key: HostKey): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.query('delete from sprout_host_commands where user_id = $1 and machine = $2', [key.userId, key.machine]);
    return (await tx.query('delete from sprout_hosts where org_id = $1 and user_id = $2 and machine = $3 returning machine', [key.orgId, key.userId, key.machine])).length > 0;
  });
}

/** The machines a person named, and whether the hub reaches each now. None where the estate turned hosts off. */
export async function hostsOf(db: Db, owner: Owner): Promise<SproutHost[]> {
  if (!(await ownMachines(db, owner.orgId))) return [];
  const rows = await db.query<{ machine: string; agent: string | null; here: boolean }>(
    `select machine, agent, coalesce(seen_at >= now() - make_interval(secs => $3::double precision / 1000), false) as here
       from sprout_hosts where org_id = $1 and user_id = $2 order by machine`,
    [owner.orgId, owner.userId, HOST_AWAY_MS],
  );
  return rows.map((r) => ({ machine: r.machine, ...(r.agent ? { agent: r.agent } : {}), here: r.here }));
}

/** Holds a machine to being one its person named, where the estate still lets them. */
export async function heldHost(db: Db, key: HostKey): Promise<void> {
  if (!(await ownMachines(db, key.orgId))) throw new HttpError(403, OFF);
  if (!(await maybe(db, 'select 1 as named from sprout_hosts where org_id = $1 and user_id = $2 and machine = $3', [key.orgId, key.userId, key.machine]))) {
    throw new HttpError(404, `${key.machine} is not a machine you named as a host; run vantage host on there first`);
  }
}

/** The address a host runs for: its person's sign-in. */
export async function personOf(db: Db, userId: string): Promise<string> {
  const row = await maybe<{ person: string }>(db, 'select coalesce(email, subject) as person from users where id = $1', [userId]);
  return row?.person ?? '';
}

/** A conversation on the shared host as Graft reads it back before it opens a sandbox for it, and before each turn. */
export interface SharedBack {
  readonly id: string;
  /** Who it runs for, by sign-in address. */
  readonly person: string;
  /** Whether it still runs on the shared host: its person has not deleted it, nor moved it. */
  readonly open: boolean;
  /** What its person may still spend on the model, in US dollars; Graft holds the sandbox's agent to it at the gate. */
  readonly budget_usd: number;
}

/** What a person with no limit may spend in one go: Graft holds every sandbox to some budget. */
const UNLIMITED_USD = 1_000_000;

/** One conversation on the shared host, as the runtime reads it back. Only the runtime's own agent or a Platform admin reads one: it names a person. */
export async function sharedBack(ctx: AppContext, p: Principal, id: string): Promise<SharedBack> {
  if (!overrides(p) && !(await isRunner(ctx, p))) throw forbidden("only the runtime's own agent or a Platform admin reads a conversation on the shared host back");
  const r = await maybe<{ user_id: string; host: string | null }>(ctx.db, 'select user_id, host from sprout_conversations where org_id = $1 and id = $2', [p.orgId, id]);
  if (!r) throw notFound(`conversation ${id}`);
  const budget = left(await allowance(ctx.db, ctx.config, p.orgId, r.user_id));
  return { id, person: await personOf(ctx.db, r.user_id), open: r.host === SHARED_HOST, budget_usd: Number.isFinite(budget) ? budget : UNLIMITED_USD };
}
