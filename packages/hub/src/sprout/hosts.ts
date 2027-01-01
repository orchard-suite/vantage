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
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import type { SproutHost } from './contract.ts';
import { sproutSettings } from './settings.ts';
import type { Owner } from './store.ts';
import { carried, SHARED_PLACE, type Ability } from './abilities.ts';
import { homeOf } from '../proving/org.ts';

/** One person's machine. */
export interface HostKey extends Owner {
  readonly machine: string;
}

/** The host a conversation names when it runs on the shared host, Graft, in a sandbox of its own. No machine takes this name. */
export const SHARED_HOST = SHARED_PLACE;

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

/** How many conversations a person holds open on the shared host now, a job's left out, and `but` one of them. */
export async function openOnHost(db: Db, orgId: string, userId: string, but?: string): Promise<number> {
  const [open] = await db.query<{ n: number }>(
    `select count(*)::int as n from sprout_hosted h join sprout_conversations c on c.id = h.conversation_id
      where c.org_id = $1 and c.user_id = $2 and c.host = '${SHARED_HOST}' and c.job_run is null and h.state <> 'closed' and c.id is distinct from $3`,
    [orgId, userId, but ?? null],
  );
  return Number(open?.n ?? 0);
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

/** The machine the person picked to run their conversations first (`sprout.host`), when it is one of theirs and the hub reaches it now; else none, and the hub's own place takes them. */
export async function firstMachine(db: Db, owner: Owner, machine: string): Promise<string | undefined> {
  if (!machine) return undefined;
  return (await hostsOf(db, owner)).find((h) => h.machine === machine && h.here)?.machine;
}

/** The machines a person named, and whether the hub reaches each now. None where the estate turned hosts off. */
export async function hostsOf(db: Db, owner: Owner): Promise<SproutHost[]> {
  if (!(await ownMachines(db, owner.orgId))) return [];
  const rows = await db.query<{ machine: string; agent: string | null; can: string[]; here: boolean }>(
    `select machine, agent, can, coalesce(seen_at >= now() - make_interval(secs => $3::double precision / 1000), false) as here
       from sprout_hosts where org_id = $1 and user_id = $2 order by machine`,
    [owner.orgId, owner.userId, HOST_AWAY_MS],
  );
  return rows.map((r) => ({ machine: r.machine, ...(r.agent ? { agent: r.agent } : {}), can: carried(r.can), here: r.here }));
}

/** What a conversation on the shared host can do, as its last hello named it; nothing before it said hello. */
export async function sharedCan(db: Db, orgId: string): Promise<Ability[]> {
  return carried((await maybe<{ can: string[] }>(db, 'select can from sprout_shared_hosts where org_id = $1', [homeOf(orgId)]))?.can ?? []);
}

/** The verbs a conversation's host said it cannot do, by its last hello, and any it refused since as a verb it lacks. */
export async function cannotAt(db: Db, at: { readonly org_id: string; readonly user_id: string; readonly host: string }): Promise<readonly string[]> {
  const r =
    at.host === SHARED_HOST
      ? await maybe<{ cannot: string[] }>(db, 'select cannot from sprout_shared_hosts where org_id = $1', [homeOf(at.org_id)])
      : await maybe<{ cannot: string[] }>(db, 'select cannot from sprout_hosts where org_id = $1 and user_id = $2 and machine = $3', [at.org_id, at.user_id, at.host]);
  return r?.cannot ?? [];
}

/** What a conversation of a person's on `host` can do: what its host's last hello named and the hub carries. */
export async function canAt(db: Db, owner: Owner, host: string): Promise<readonly Ability[]> {
  if (host === SHARED_HOST) return sharedCan(db, owner.orgId);
  return carried((await maybe<{ can: string[] }>(db, 'select can from sprout_hosts where org_id = $1 and user_id = $2 and machine = $3', [owner.orgId, owner.userId, host]))?.can ?? []);
}

/** One of a person's machines: one their listener beats from, one they named as a host, or both. */
export interface Machine {
  readonly machine: string;
  /** When its listener last beat; none for a machine named as a host whose listener never did. */
  readonly heard?: Date;
  readonly host: boolean;
  /** A host whose line the hub reaches now. */
  readonly here: boolean;
  /** Why it takes no conversation, where its line says so: its runner is behind the hub, and could not be updated. */
  readonly behind?: string;
}

/** The machines a person may name as hosts, and those they named; none where the estate does not let them. */
export async function machinesOf(db: Db, owner: Owner): Promise<Machine[] | undefined> {
  if (!(await ownMachines(db, owner.orgId))) return undefined;
  const rows = await db.query<{ machine: string; heard: Date | null; host: boolean; here: boolean; behind: string | null }>(
    `select coalesce(l.machine, h.machine) as machine, l.seen_at as heard, h.machine is not null as host,
            coalesce(h.seen_at >= now() - make_interval(secs => $3::double precision / 1000), false) as here, h.behind
       from (select machine, seen_at from listeners where org_id = $1 and user_id = $2) l
       full join (select machine, seen_at, behind from sprout_hosts where org_id = $1 and user_id = $2) h on h.machine = l.machine
      order by 1`,
    [owner.orgId, owner.userId, HOST_AWAY_MS],
  );
  return rows.map((r) => ({ machine: r.machine, ...(r.heard ? { heard: r.heard } : {}), host: r.host, here: r.here, ...(r.behind ? { behind: r.behind } : {}) }));
}

/** Holds a machine to being one its person named, where the estate still lets them. */
export async function heldHost(db: Db, key: HostKey): Promise<void> {
  if (!(await ownMachines(db, key.orgId))) throw new HttpError(403, OFF);
  if (!(await maybe(db, 'select 1 as named from sprout_hosts where org_id = $1 and user_id = $2 and machine = $3', [key.orgId, key.userId, key.machine]))) {
    throw new HttpError(404, `${key.machine} is not a machine you named as a host; its person names it under Your machines, at /settings/tokens#machines, first`);
  }
}

/** The address a host runs for: its person's sign-in, in lower case, as the hub keys a person everywhere it names one to another system. */
export async function personOf(db: Db, userId: string): Promise<string> {
  const row = await maybe<{ person: string }>(db, 'select coalesce(lower(email), subject) as person from users where id = $1', [userId]);
  return row?.person ?? '';
}

/** Whether a conversation's host keeps it in view for the hub, and says when a turn leaves work running (`hold`). */
export async function holdsAt(db: Db, at: { readonly org_id: string; readonly user_id: string; readonly host: string }): Promise<boolean> {
  return (await canAt(db, { orgId: at.org_id, userId: at.user_id }, at.host)).includes('hold');
}
