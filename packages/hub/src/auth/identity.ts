/**
 * People and teams as the hub knows them. A sign-in upserts the user,
 * learns every address it carries (VAN-3024), creates the personal
 * workspace on first contact, and syncs the identity provider groups to
 * teams. A first sign-in by an address a pending person holds makes that
 * person's row the user's. The first person in an organization becomes
 * its Platform admin (VAN-2034).
 */
import { moveBadges } from '../badges/people.ts';
import { people, requestOrg, teams } from '../shared/facts.ts';
import { currentWork } from '../load/work.ts';
import { queueRules } from '../jobs/rule-queue.ts';
import { queueLists } from '../tracking/projects.ts';
import { renameFor } from '../tracking/roster.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import type { Logger } from '../log.ts';
import { acceptInvites } from '../library/invites.ts';
import { slug } from '@vantage/model';
import { addressesIn, holdersOf, pendingPerson, type AddressSource } from './people.ts';
import { handOver } from '../tracking/hand-over.ts';
import type { SystemRole } from './principal.ts';

export interface UserRow {
  readonly id: string;
  readonly org_id: string;
  readonly subject: string;
  /** The issuer's id for the person; null until a sign-in that carries one. */
  readonly person_id: string | null;
  /** The address the hub names them by: their account's sign-in name (accountAddress), else the address the tree named them by. */
  readonly email: string | null;
  readonly display_name: string | null;
  /** Their role in the Control room (VAN-2034); null for everyone else. */
  readonly system_role: SystemRole | null;
  /** An org reader: every workspace opens to them as a viewer (VAN-3081). */
  readonly is_reader: boolean;
  /** When the scope tree named them, while they have not signed in; null for a person who has. */
  readonly pending_since: Date | null;
  /** The look they picked; null follows their system. */
  readonly theme: 'light' | 'dark' | null;
  /** What the job runtime last said of their grant (VAN-3114); null while it has not said. */
  readonly runtime_grant: 'held' | 'none' | null;
  readonly disabled_at: Date | null;
  /** The name of the photo they keep (auth/photos.ts); null for none. */
  readonly photo: string | null;
  /** Their object id in the identity provider, from their last sign-in that carried one. */
  readonly object_id: string | null;
}

export interface SignIn {
  readonly subject: string;
  /** The issuer's id for the person, the same in every app's tokens (OIDC_PERSON_CLAIM); a front door's sign-in carries none. */
  readonly person?: string | undefined;
  /** The address the hub names them by: their account's sign-in name, never a mail alias (accountAddress). */
  readonly email?: string | undefined;
  /** Every address the sign-in carries (its email, preferred username, and UPN), the email among them. */
  readonly addresses?: readonly string[] | undefined;
  readonly name?: string | undefined;
  readonly groups?: readonly string[] | undefined;
  /** The person's object id in the identity provider (OIDC_OBJECT_ID_CLAIM), which a search index names them by (VAN-3084). */
  readonly objectId?: string | undefined;
  /** The OAuth client the person signed in through, when a token names one; recorded on what they change through it. */
  readonly client?: string | undefined;
  /** The name the sign-in provider gives that client, when its token carries one. */
  readonly clientName?: string | undefined;
}

/** The claims that carry an address a person is known by: Entra's email, preferred username, and UPN, and the same names other issuers use. */
export const ADDRESS_CLAIMS = ['email', 'preferred_username', 'upn'] as const;

/**
 * The address a sign-in's account goes by: its UPN, else its preferred
 * username, when that is an address, else its email. An account's sign-in
 * name is the account itself; its email may be a mail alias on another
 * domain, so the hub names a person by the first and knows them by both.
 */
export function accountAddress(claim: (name: (typeof ADDRESS_CLAIMS)[number]) => string | undefined): string | undefined {
  const named = [claim('upn'), claim('preferred_username')].find((a) => a?.includes('@'));
  return named ?? claim('email');
}

/** A claim's text, when it is one. */
export const claimText = (claims: Readonly<Record<string, unknown>>, k: string): string | undefined => (typeof claims[k] === 'string' && claims[k] ? (claims[k] as string) : undefined);

export interface Identity {
  readonly user: UserRow;
  readonly teamIds: readonly string[];
}

export async function ensureUser(db: Db, log: Logger, orgId: string, signIn: SignIn): Promise<Identity> {
  log.debug('identity.start', { subject: signIn.subject, groups: signIn.groups?.length ?? 0 });
  const addresses = addressesIn([signIn.email, ...(signIn.addresses ?? []), signIn.subject]);
  const identity = await db.transaction(async (tx) => {
    let found = await samePerson(tx, log, orgId, signIn, addresses);
    if (!found) {
      // A person's first requests come several at once. One makes their row; the rest wait here, then find it.
      await tx.query("select pg_advisory_xact_lock(hashtext('vantage.users.' || $1))", [orgId]);
      found = await samePerson(tx, log, orgId, signIn, addresses);
    }
    let user = found?.user;
    if (!user) {
      const count = await tx.query<{ n: string }>('select count(*)::text as n from users where org_id = $1 and pending_since is null', [orgId]);
      const first = Number(count[0]?.n ?? '0') === 0;
      const id = randomId();
      await tx.query('insert into users (id, org_id, subject, person_id, email, display_name, system_role) values ($1, $2, $3, $4, $5, $6, $7)', [id, orgId, signIn.subject, signIn.person ?? null, signIn.email ?? null, signIn.name ?? null, first ? 'platform' : null]);
      user = (await maybe<UserRow>(tx, 'select * from users where id = $1', [id]))!;
      log.info('identity.user.created', { userId: id, platform: first, reason: first ? 'first user in org' : 'regular' });
    } else if ((signIn.email && signIn.email !== user.email) || (signIn.name && signIn.name !== user.display_name)) {
      await tx.query('update users set email = coalesce($2, email), display_name = coalesce($3, display_name) where id = $1', [user.id, signIn.email ?? null, signIn.name ?? null]);
      log.debug('identity.user.updated', { userId: user.id });
    }
    if (signIn.objectId && signIn.objectId !== user.object_id) {
      await tx.query('update users set object_id = $2 where id = $1', [user.id, signIn.objectId]);
      user = { ...user, object_id: signIn.objectId };
      log.info('identity.object_id', { userId: user.id });
    }
    if (!found || found.claimed) await createPersonalWorkspace(tx, orgId, { ...user, email: signIn.email ?? user.email, display_name: signIn.name ?? user.display_name }, log);
    const learned = await learnAddresses(tx, log, orgId, user.id, addresses, 'sign-in');
    // Waiting invites and a kind's roster name people by address, so a new address may be invited or named on items already open.
    if (!found || found.claimed || learned.length) {
      await acceptInvites(tx, log, orgId, { id: user.id, addresses: await allAddresses(tx, user.id) });
      for (const email of learned) await renameFor(tx, orgId, { email });
    }
    const teamIds = signIn.groups ? await syncTeams(tx, orgId, user.id, signIn.groups, log) : await memberTeams(tx, user.id);
    return { user, teamIds };
  });
  log.debug('identity.end', { userId: identity.user.id, teams: identity.teamIds.length });
  return identity;
}

const allAddresses = async (db: Db, userId: string): Promise<string[]> => (await db.query<{ address: string }>('select address from person_addresses where user_id = $1', [userId])).map((r) => r.address);

/**
 * The user a sign-in is, whichever way they came: by the issuer's id for
 * the person, then by the subject this way of signing in gives. A person
 * the hub knows only from a sign-in that carried no id (a front door, or
 * one before OIDC_PERSON_CLAIM) is found once by an address of theirs, and
 * keeps the id from then on, so a module's token never makes a second user.
 * A pending person who holds one of the sign-in's addresses is claimed: the
 * row, and everything that names it, becomes theirs.
 */
async function samePerson(tx: Db, log: Logger, orgId: string, signIn: SignIn, addresses: readonly string[]): Promise<{ user: UserRow; claimed: boolean } | undefined> {
  if (signIn.person) {
    const known = await maybe<UserRow>(tx, 'select * from users where org_id = $1 and person_id = $2', [orgId, signIn.person]);
    if (known) return { user: known, claimed: false };
  }
  const user = await maybe<UserRow>(tx, 'select * from users where org_id = $1 and subject = $2', [orgId, signIn.subject]);
  if (user) {
    if (!signIn.person || user.person_id) return { user, claimed: false };
    await tx.query('update users set person_id = $2 where id = $1', [user.id, signIn.person]);
    log.info('identity.user.linked', { userId: user.id, by: 'subject' });
    return { user: { ...user, person_id: signIn.person }, claimed: false };
  }
  const pending = await byAddress(tx, orgId, addresses, 'pending');
  if (pending) {
    await tx.query('update users set subject = $2, person_id = $3, pending_since = null, outside = false where id = $1', [pending.id, signIn.subject, signIn.person ?? null]);
    log.info('identity.pending.claimed', { userId: pending.id, waited: Math.round((Date.now() - new Date(pending.pending_since!).getTime()) / 86_400_000) });
    return { user: { ...pending, subject: signIn.subject, person_id: signIn.person ?? null, pending_since: null }, claimed: true };
  }
  if (!signIn.person) return undefined;
  const found = await byAddress(tx, orgId, addresses, 'unlinked');
  if (!found) return undefined;
  await tx.query('update users set person_id = $2 where id = $1', [found.id, signIn.person]);
  log.info('identity.user.linked', { userId: found.id, by: 'address' });
  return { user: { ...found, person_id: signIn.person }, claimed: false };
}

/**
 * The one person one of these addresses names: a pending person, or a
 * signed-in person with no person id yet; none when nobody or several do.
 * Two people who once signed in with one email are several, even though
 * only the first holds the address.
 */
async function byAddress(tx: Db, orgId: string, addresses: readonly string[], which: 'pending' | 'unlinked'): Promise<UserRow | undefined> {
  if (!addresses.length) return undefined;
  const rows = await tx.query<UserRow>(
    `select u.* from users u where u.org_id = $1 and u.disabled_at is null and ${which === 'pending' ? 'u.pending_since is not null' : 'u.pending_since is null and u.person_id is null'}
        and (u.id in (select a.user_id from person_addresses a where a.org_id = $1 and a.address = any($2::text[])) or lower(u.email) = any($2::text[])) limit 2`,
    [orgId, [...addresses]],
  );
  return rows.length === 1 ? rows[0] : undefined;
}

/**
 * The people the scope tree's stewards are, one group of addresses each
 * (the steward as the tree names them, and the addresses their catalog
 * entry lists), with the name that entry gives. A group someone already
 * holds teaches that person the rest; a group nobody holds is a pending
 * person. A pending person goes by the entry's name until they sign in,
 * and so does a signed-in person whose sign-in gave no name.
 * Answers how many pending people it made.
 */
export async function stewardPeople(tx: Db, log: Logger, orgId: string, groups: readonly { readonly addresses: readonly string[]; readonly name?: string }[]): Promise<number> {
  let made = 0;
  for (const group of groups) {
    const addresses = addressesIn(group.addresses);
    if (!addresses.length) continue;
    const held = [...(await holdersOf(tx, orgId, addresses)).values()].filter((h) => !h.disabled);
    const person = held.find((h) => !h.pending) ?? held[0];
    if (person) await learnAddresses(tx, log, orgId, person.userId, addresses, 'scope-tree');
    else if (!(await holdersOf(tx, orgId, addresses)).size && (await pendingPerson(tx, orgId, addresses, group.name))) made += 1;
    // A name of their own, from a sign-in, wins; one the hub has none for, or who never signed in, goes by the catalog's.
    if (person && group.name) await tx.query("update users set display_name = $2 where id = $1 and display_name is distinct from $2 and (pending_since is not null or btrim(coalesce(display_name, '')) = '')", [person.userId, group.name]);
  }
  if (made) log.info('identity.pending.made', { orgId, count: made });
  return made;
}

/**
 * Records addresses as this person's; answers the ones that are new to
 * them. An address a pending person holds brings that person in: what
 * names them is handed over, and the pending row is closed. An address
 * another signed-in person holds stays theirs, and the log says so.
 */
export async function learnAddresses(tx: Db, log: Logger, orgId: string, userId: string, raws: readonly string[], source: AddressSource): Promise<string[]> {
  const want = addressesIn(raws);
  const held = await holdersOf(tx, orgId, want);
  const learned: string[] = [];
  for (const address of want) {
    const h = held.get(address);
    if (h?.userId === userId) continue;
    if (h?.pending && !h.disabled) {
      await mergePending(tx, log, orgId, h.userId, userId, source);
      for (const [a, x] of held) if (x.userId === h.userId) held.set(a, { userId, pending: false, disabled: false });
      learned.push(address);
      continue;
    }
    if (h) {
      log.warn('identity.address.held', { userId, heldBy: h.userId, source, note: 'the address stays with the person who holds it' });
      continue;
    }
    await tx.query('insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, $4) on conflict do nothing', [orgId, address, userId, source]);
    learned.push(address);
  }
  if (learned.length) log.info('identity.addresses.learned', { userId, source, count: learned.length });
  return learned;
}

/**
 * Brings a pending person into the person who turned out to be them: each
 * open item they own or hold is handed over by its own events, every address
 * they were known by moves across, and the pending row is closed and says
 * whose it became, so no page shows it as a person who left. It keeps no
 * address of its own: what another system knows by one is the person's.
 * Call inside a transaction.
 */
export async function mergePending(tx: Db, log: Logger, orgId: string, pendingId: string, userId: string, source: AddressSource): Promise<void> {
  const items = await handOver(tx, orgId, pendingId, userId);
  await tx.query('update person_addresses set user_id = $2 where user_id = $1', [pendingId, userId]);
  await moveBadges(tx, pendingId, userId);
  await tx.query('update users set disabled_at = now(), merged_into = $2, email = null where id = $1', [pendingId, userId]);
  await tx.query('update users set merged_into = $2 where merged_into = $1', [pendingId, userId]);
  log.info('identity.pending.merged', { pendingId, userId, items, source });
}

async function createPersonalWorkspace(tx: Db, orgId: string, user: UserRow, log: Logger): Promise<void> {
  const base = slug(user.email?.split('@')[0] ?? user.display_name ?? user.subject) || 'me';
  let s = base;
  for (let i = 2; await maybe(tx, 'select 1 as x from workspaces where org_id = $1 and slug = $2', [orgId, s]); i++) s = `${base}-${i}`;
  const id = randomId();
  await tx.query("insert into workspaces (id, org_id, kind, name, slug, owner_user_id) values ($1, $2, 'personal', $3, $4, $5)", [id, orgId, user.display_name ?? user.email ?? user.subject, s, user.id]);
  await queueRules(tx, orgId, id);
  await queueLists(tx, orgId, id);
  log.info('identity.workspace.personal.created', { userId: user.id, workspaceId: id, slug: s });
}

/** The teams a person is in. In a request, of their organization or of the request's when it holds them, from the teams the process holds (VAN-3123 point 4); other work reads the person's own rows. */
export async function memberTeams(db: Db, userId: string, orgId?: string): Promise<string[]> {
  const org = orgId ?? requestOrg();
  if (org && currentWork()?.loader && (orgId || (await people(db, org)).byId.has(userId))) return [...((await teams(db, org)).ofPerson.get(userId) ?? [])];
  return (await db.query<{ team_id: string }>('select team_id from team_members where user_id = $1', [userId])).map((r) => r.team_id);
}

/** Groups from the identity provider become teams keyed by external_group; membership mirrors the claim. */
export async function syncTeams(tx: Db, orgId: string, userId: string, groups: readonly string[], log: Logger): Promise<string[]> {
  const ids: string[] = [];
  for (const group of groups) ids.push(await teamForGroup(tx, orgId, group, log));
  const before = await memberTeams(tx, userId);
  const external = new Set((await tx.query<{ id: string }>('select id from teams where org_id = $1 and external_group is not null', [orgId])).map((r) => r.id));
  const removed = before.filter((t) => external.has(t) && !ids.includes(t));
  for (const t of removed) await tx.query('delete from team_members where team_id = $1 and user_id = $2', [t, userId]);
  for (const t of ids) await tx.query('insert into team_members (org_id, team_id, user_id) values ($1, $2, $3) on conflict do nothing', [orgId, t, userId]);
  const after = await memberTeams(tx, userId);
  log.debug('identity.teams.synced', { userId, before: before.length, after: after.length, removed: removed.length });
  return after;
}

/** The team a provider group is, made the first time the group is seen: at a sign-in, or when the scope tree names it (VAN-2015). */
export async function teamForGroup(tx: Db, orgId: string, group: string, log: Logger): Promise<string> {
  const team = await maybe<{ id: string }>(tx, 'select id from teams where org_id = $1 and external_group = $2', [orgId, group]);
  if (team) return team.id;
  const id = randomId();
  let s = slug(group) || id;
  for (let i = 2; await maybe(tx, 'select 1 as x from teams where org_id = $1 and slug = $2', [orgId, s]); i++) s = `${slug(group)}-${i}`;
  await tx.query('insert into teams (id, org_id, name, slug, external_group) values ($1, $2, $3, $4, $5)', [id, orgId, group, s, group]);
  log.info('identity.team.created', { teamId: id, group });
  await renameFor(tx, orgId, { team: s });
  return id;
}

export async function userById(db: Db, id: string): Promise<UserRow | undefined> {
  return maybe<UserRow>(db, 'select * from users where id = $1', [id]);
}
