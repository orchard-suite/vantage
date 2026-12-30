/**
 * Resolves the principal for a request. Order: a session carried in the
 * Authorization header (a pane, VAN-5030 point 3), bearer token (a Vantage
 * token, or an access token the OIDC issuer signed for this hub), session
 * cookie, trusted proxy headers (proxy mode), the local developer (none
 * mode). A sign-in that is refused says why in its answer, which the
 * request's end counts and logs (guard/watch.ts). SIGN_IN_GROUPS is
 * checked where a person signs in: here for the front door, at the OIDC
 * callback for an issuer.
 */
import { maybe, type Db } from '../db/db.ts';
import type { Config } from '../config.ts';
import type { Logger } from '../log.ts';
import type { Surface } from '../audit.ts';
import { accountAddress, ensureUser, memberTeams, type Identity, type SignIn, type UserRow } from './identity.ts';
import { carriedNumbers, fresh, numbersColumn, sharedAt } from '../shared/held.ts';
import { carriedReader, readerColumn } from '../shared/tag.ts';
import { carriedSession, openSession, readCookie, SESSION_COOKIE, sessionMark, type Session } from './session.ts';
import { tokenFate, tokenSignIn } from './tokens.ts';
import type { RefusedSignIn } from '../guard/watch.ts';
import { decodeJwt } from 'jose';
import { isJwt, type IssuerTokens } from './issuer-token.ts';
import type { ConnectorTokens } from './connector-token.ts';
import { hostedConversation, hubNamed, type Principal, type SystemRole } from './principal.ts';
import { openedIn, opensAreas } from '../areas/open.ts';
import { DOOR_HEADER, IMPORT_HEADER, INSTALL_HEADER, LISTENER_KEY_BEARER, RESTRICTED_HEADER, RUN_HEADER, RUN_KEY_BEARER, RUN_KIND_HEADER, TOKEN_HEADER } from '@vantage/mcp';
import { agentForClient, agentLabel, unnamed } from './agents.ts';
import { shippedJob } from '../jobs/shipped.ts';
import { appOf } from '../tracking/apps.ts';
import { keyedRun } from '../tracking/run-key.ts';
import { installedWorkspaces, servedInstall } from '../jobs/install.ts';
import { overrides } from '../roles.ts';

export const DEFAULT_ORG = 'default';
/** The MCP session header (Streamable HTTP): the hub's door names each connection with it, and the client sends it back on every call. */
export const MCP_SESSION_HEADER = 'mcp-session-id';

/** Whether SIGN_IN_GROUPS keeps this person out: it names groups and the sign-in carries none of them. */
export function refusedSignIn(config: Pick<Config, 'SIGN_IN_GROUPS'>, groups: readonly string[] | undefined): boolean {
  if (!config.SIGN_IN_GROUPS.length) return false;
  return !(groups ?? []).some((g) => config.SIGN_IN_GROUPS.includes(g));
}
export const LOCAL_SUBJECT = 'local-developer';

export interface Authenticated {
  readonly principal?: Principal;
  /** The session's CSRF token, when the principal came from a cookie. */
  readonly csrf?: string;
  /** The name of the photo the front door gave for the person, when it is not the one the hub keeps; empty when they keep none. */
  readonly doorPhoto?: string;
  /** Why the sign-in the request carried was refused; absent when it carried none. */
  readonly refused?: RefusedSignIn;
}

/** A sign-in the hub refused: it knows the key and will not take it, unless `tried` says nobody was ever given it. */
const refuse = (outcome: RefusedSignIn['outcome'], reason: string, more: Pick<RefusedSignIn, 'tried' | 'known'> = {}): Authenticated => ({ refused: { outcome, reason, ...more } });

/** `beside` is sent with the first read a browser's or a token's sign-in makes, so what a page needs before it reads anything costs no trip of its own (VAN-3123 point 6). */
export async function authenticate(db: Db, config: Config, log: Logger, req: Request, surface: Surface, issuer?: IssuerTokens, connectors?: ConnectorTokens, beside?: () => void): Promise<Authenticated> {
  return withRestricted(await signIn(db, config, log, req, surface, issuer, connectors, beside), req, log);
}

/**
 * A Platform admin's explicit ask for restricted workspaces (VAN-2023): the
 * areas they opened from the Control room (VAN-2039), or, for every one, the
 * header on a call or `restricted=read` on an admin's page. Anyone else
 * who asks gets nothing more, and the log says so.
 */
function withRestricted(a: Authenticated, req: Request, log: Logger): Authenticated {
  const opened = a.principal && opensAreas(a.principal) ? openedIn(req.headers.get('cookie') ?? undefined) : [];
  if (opened.length) a = { ...a, principal: { ...a.principal!, opened } };
  const asked = req.headers.get(RESTRICTED_HEADER)?.trim() === 'read' || new URL(req.url).searchParams.get('restricted') === 'read';
  if (!asked || !a.principal) return a;
  if (!overrides(a.principal) || a.principal.agent) {
    log.warn('auth.restricted.refused', { userId: a.principal.userId, agent: a.principal.agent?.id ?? null });
    return a;
  }
  return { ...a, principal: { ...a.principal, restrictedRead: true } };
}

async function signIn(db: Db, config: Config, log: Logger, req: Request, surface: Surface, issuer?: IssuerTokens, connectors?: ConnectorTokens, beside?: () => void): Promise<Authenticated> {
  // A pane's session is the person's own sign-in; one that does not open is no sign-in at all, never a fall to another way in.
  const carried = carriedSession(req.headers.get('authorization'));
  if (carried) return sessionSignIn(db, log, await openSession(config.SESSION_SECRET, carried), 'pane', beside);

  const bearers = bearersOf(req);
  if (bearers.length) {
    let refused: Authenticated = {};
    for (const bearer of bearers) {
      const signedIn = await bearerSignIn(db, config, log, req, surface, bearer, issuer, connectors, beside);
      if (signedIn.principal) return signedIn;
      refused = signedIn;
    }
    return refused;
  }

  const cookie = readCookie(req.headers.get('cookie') ?? undefined, SESSION_COOKIE);
  const session = await openSession(config.SESSION_SECRET, cookie);
  if (session) return sessionSignIn(db, log, session, 'cookie', beside);

  beside?.();
  if (config.AUTH_MODE === 'proxy') {
    const subject = req.headers.get('x-forwarded-user');
    if (!subject) {
      log.debug('auth.proxy.missing', { header: 'x-forwarded-user' });
      return {};
    }
    const groups = (req.headers.get('x-forwarded-groups') ?? '').split(',').map((g) => g.trim()).filter(Boolean);
    if (refusedSignIn(config, groups)) {
      return refuse('refused', 'not in SIGN_IN_GROUPS', { known: { subject, groups: groups.length } });
    }
    const preferred = req.headers.get('x-forwarded-preferred-username') ?? undefined;
    const email = accountAddress((k) => (k === 'email' ? (req.headers.get('x-forwarded-email') ?? undefined) : k === 'preferred_username' ? preferred : undefined)) ?? (subject.includes('@') ? subject : undefined);
    const addresses = [email, req.headers.get('x-forwarded-email'), preferred, subject].filter((a): a is string => Boolean(a));
    const { user, teamIds } = await knownUser(db, log, DEFAULT_ORG, { subject, email: email ?? undefined, addresses, groups });
    if (user.disabled_at) return refuse('revoked', 'the account is turned off', { known: { userId: user.id } });
    log.debug('auth.proxy', { userId: user.id, groups: groups.length });
    const photo = config.PROXY_PHOTO_URL ? req.headers.get('x-forwarded-photo') : null;
    return { principal: { userId: user.id, orgId: user.org_id, subject, ...systemOf(user), teamIds, surface: 'browser', via: 'proxy', ...pick(user) }, ...(photo !== null && photo !== (user.photo ?? '') ? { doorPhoto: photo } : {}) };
  }

  if (config.AUTH_MODE === 'none') {
    const { user, teamIds } = await knownUser(db, log, DEFAULT_ORG, { subject: LOCAL_SUBJECT, name: 'Local developer' });
    log.debug('auth.none', { userId: user.id });
    return { principal: { userId: user.id, orgId: user.org_id, subject: LOCAL_SUBJECT, system: 'platform', teamIds, surface: 'browser', via: 'none', ...pick(user) } };
  }

  log.debug('auth.anonymous', { mode: config.AUTH_MODE });
  return cookie ? refuse('expired', 'the session ended, or was not sealed by this hub') : {};
}

/** The person a session names and whether they signed out of it, with the request's shared numbers and the person's own read in the same statement (VAN-3123 point 4; shared/tag.ts). */
async function signedInUser(db: Db, id: string, mark: string): Promise<{ readonly user: UserRow; readonly ended: boolean } | undefined> {
  const row = await maybe<UserRow & { shared_numbers: Record<string, number | string>; reader_numbers: Record<string, unknown>; session_ended: boolean }>(db, `select u.*, ${numbersColumn('u.org_id')}, ${readerColumn('u.id')}, exists (select 1 from ended_sessions e where e.mark = $2) as session_ended from users u where u.id = $1`, [id, mark]);
  if (!row) return undefined;
  const { session_ended: ended, ...user } = row;
  return { user: await carried(db, user), ended };
}

/** A person read with the organization's shared numbers and their own: the numbers become the request's own, and the person is answered without them. */
async function carried(db: Db, row: UserRow & { readonly shared_numbers: Record<string, number | string>; readonly reader_numbers: Record<string, unknown> }): Promise<UserRow> {
  const { shared_numbers, reader_numbers, ...user } = row;
  await Promise.all([carriedNumbers(db, user.org_id, shared_numbers), carriedReader(db, user.id, reader_numbers)]);
  return user;
}

/** The person a session names, signed in through the browser, from the cookie or a pane's header alike. */
async function sessionSignIn(db: Db, log: Logger, session: Session | undefined, carrier: 'cookie' | 'pane', beside?: () => void): Promise<Authenticated> {
  if (!session) return refuse('expired', 'the session ended, or was not sealed by this hub', { known: { carrier } });
  // Worked out first, so the read beside this one goes to the database in the same trip.
  const mark = await sessionMark(session.csrf);
  beside?.();
  const found = await signedInUser(db, session.userId, mark);
  const known = { userId: session.userId, carrier };
  if (!found || found.user.disabled_at) return refuse('revoked', 'the account is gone or turned off', { known });
  if (found.ended) return refuse('revoked', 'its person signed out of this session', { known });
  const { user } = found;
  log.debug('auth.session', { userId: user.id, carrier });
  return { csrf: session.csrf, principal: { userId: user.id, orgId: user.org_id, subject: user.subject, ...systemOf(user), teamIds: await memberTeams(db, user.id, user.org_id), surface: 'browser', via: 'session', ...pick(user) } };
}

/** Whether a JWT is an app's own token (no delegated scope), which only a connector presents. Routing only; the verifier checks the signature. */
function appToken(bearer: string): boolean {
  try {
    const claims = decodeJwt(bearer);
    return claims['scp'] === undefined && (claims['idtyp'] === undefined || claims['idtyp'] === 'app');
  } catch {
    return false;
  }
}

/** A JWT the hub would not take. One past its end was a true one once; any other is a key nobody was given for this hub. */
function refusedJwt(bearer: string, why: string): Authenticated {
  let ended = false;
  try {
    const { exp } = decodeJwt(bearer);
    ended = exp !== undefined && exp * 1000 < Date.now();
  } catch {
    // Not a token at all: refused as one nobody was given.
  }
  return ended ? refuse('expired', why) : refuse('refused', why, { tried: bearer });
}

/** A connector's OAuth client, signed in by the issuer with its own credentials. It is no person and holds no workspace role. */
async function connectorBearer(log: Logger, connectors: ConnectorTokens, bearer: string): Promise<Authenticated> {
  const verified = await connectors.verify(bearer);
  if ('refused' in verified) return refusedJwt(bearer, verified.refused);
  log.debug('auth.connector_token', { clientId: verified.clientId, pool: verified.pool });
  if (verified.module && !verified.pool) {
    const id = `module-client:${verified.clientId}`;
    return { principal: { userId: id, orgId: DEFAULT_ORG, subject: id, teamIds: [], surface: 'api', via: 'connector', module: { clientId: verified.clientId } } };
  }
  const id = `${verified.pool ? 'connector-pool' : 'connector-client'}:${verified.clientId}`;
  return { principal: { userId: id, orgId: DEFAULT_ORG, subject: id, teamIds: [], surface: 'api', via: 'connector', connector: { clientId: verified.clientId, ...(verified.pool ? { pool: true as const } : {}) } } };
}

/** A person signed in by the issuer itself, through an agent: the same user a browser sign-in makes, under the same SIGN_IN_GROUPS rule. */
async function issuerBearer(db: Db, config: Config, log: Logger, issuer: IssuerTokens, bearer: string, surface: Surface): Promise<Authenticated> {
  const verified = await issuer.verify(bearer);
  if ('refused' in verified) return refusedJwt(bearer, verified.refused);
  if (refusedSignIn(config, verified.signIn.groups)) return refuse('refused', 'not in SIGN_IN_GROUPS', { known: { subject: verified.signIn.subject, groups: verified.signIn.groups?.length ?? 0 } });
  const { user, teamIds } = await knownUser(db, log, DEFAULT_ORG, verified.signIn);
  if (user.disabled_at) return refuse('revoked', 'the account is turned off', { known: { userId: user.id } });
  const agent = await clientAgent(db, config, user, verified.signIn);
  log.debug('auth.issuer_token', { userId: user.id, agentId: agent?.id ?? null });
  return {
    principal: {
      userId: user.id,
      orgId: user.org_id,
      subject: user.subject,
      ...systemOf(user),
      teamIds,
      surface: surface === 'browser' ? 'api' : surface,
      via: 'issuer',
      ...(verified.signIn.client ? { client: verified.signIn.client } : {}),
      ...(agent ? { agent: { id: agent.id, label: agentLabel(agent) } } : {}),
      ...pick(user),
    },
  };
}

/**
 * The agent a person's token from the sign-in provider comes through, or
 * none when it is the person's own hand: the hub's own client, or a module
 * an admin registered (VAN-2005), whose acts are its person's. Any other
 * client, such as an agent platform or a job's agent identity acting on
 * behalf of the person, is an agent for them (VAN-2009): its history names it
 * beside the person, and it never does what only a person's own hand may.
 */
async function clientAgent(db: Db, config: Config, user: UserRow, signIn: SignIn) {
  const client = signIn.client;
  if (!client || client === config.OIDC_CLIENT_ID || (await appOf(db, user.org_id, client))) return undefined;
  return agentForClient(db, { orgId: user.org_id, userId: user.id, name: signIn.clientName ?? unnamed(client), client });
}

/**
 * The person a front door names, from memory when the same sign-in (subject,
 * email, name, groups) was seen while the organization's people and teams
 * stood still (shared/held.ts): every request carries the headers, and
 * making sure of the user and its teams is a transaction of several queries
 * on the primary. A change an admin makes (disabling, making admin) moves
 * the people's number, so the next request makes sure again.
 */
const identities = new WeakMap<Db, Map<string, { at: readonly number[]; identity: Identity }>>();

async function knownUser(db: Db, log: Logger, orgId: string, signIn: SignIn): Promise<Identity> {
  let cache = identities.get(db);
  if (!cache) identities.set(db, (cache = new Map()));
  const key = JSON.stringify([orgId, signIn.subject, signIn.person ?? null, signIn.email ?? null, signIn.addresses ?? null, signIn.name ?? null, signIn.groups ?? null]);
  const at = await sharedAt(db, orgId, ['people', 'teams']);
  const hit = cache.get(key);
  if (hit && at && fresh(hit.at, at)) return hit.identity;
  const identity = await ensureUser(db, log, orgId, signIn);
  if (cache.size > 10_000) cache.clear();
  if (at) cache.set(key, { at, identity });
  return identity;
}

/** The run a bearer names: a short id of letters, digits, and dashes, or none. */
/** Signs in with one bearer token: a connector's or the issuer's JWT, or a Vantage token. */
async function bearerSignIn(db: Db, config: Config, log: Logger, req: Request, surface: Surface, bearer: string, issuer?: IssuerTokens, connectors?: ConnectorTokens, beside?: () => void): Promise<Authenticated> {
  if (isJwt(bearer)) {
    if (connectors && appToken(bearer)) return connectorBearer(log, connectors, bearer);
    if (issuer) return withCallerHeaders(db, await issuerBearer(db, config, log, issuer, bearer, surface), req);
    return refusedJwt(bearer, 'a JWT, and no issuer is configured for it');
  }
  // The token, its person, and its agent, in one statement.
  const signed = await tokenSignIn(db, bearer, beside);
  if (!signed) {
    const was = await tokenFate(db, bearer);
    if (was.fate === 'unknown') return refuse('refused', 'nobody was given this token', { tried: bearer });
    return refuse(was.fate, `the token is ${was.fate}`, { known: { tokenId: was.tokenId, userId: was.userId } });
  }
  const { token, agent } = signed;
  const user = signed.user ? await carried(db, signed.user) : undefined;
  if (!user || user.disabled_at) return refuse('revoked', 'the account is gone or turned off', { known: { tokenId: token.id, userId: token.user_id } });
  if (agent?.revoked_at) return refuse('revoked', 'the agent was disconnected', { known: { tokenId: token.id, agentId: agent.id } });
  // A job template's agent reaches the workspaces its template is installed in now, while a Platform admin made its token (VAN-3106, VAN-2034).
  const installs = token.kind === 'automation' && token.scope.reach === 'installs';
  if (installs && (!agent || user.system_role !== 'platform')) return refuse('revoked', 'an installs token needs an agent and a maker who is a Platform admin', { known: { tokenId: token.id } });
  const named = req.headers.get(INSTALL_HEADER)?.trim();
  let scope = installs && agent ? { ...token.scope, workspaceIds: await installedWorkspaces(db, token.org_id, agent.name) } : token.scope;
  // A run in a proving space acts for the made-up person who installed its job there.
  let who = { orgId: token.org_id, user };
  // A run that names its install reaches that install's workspace alone, so one fire never reaches another workspace its template is installed in.
  if (installs && agent && named) {
    const install = await servedInstall(db, token.org_id, named);
    if (!install || install.removedAt || install.template !== agent.name) return refuse('revoked', "the install it names is not its template's, or is removed", { known: { tokenId: token.id } });
    scope = { ...scope, workspaceIds: [install.workspaceId] };
    if (install.orgId !== token.org_id) who = { orgId: install.orgId, user: (await maybe<UserRow>(db, 'select * from users where id = $1', [install.installedBy])) ?? user };
  }
  // A call that names no run and sends its session's key is that session's run (VAN-3167).
  const run = runHeader(req) ?? (await keyedRun(db, req, who.orgId, who.user.id));
  const session = sessionHeader(req);
  const background = runKind(req);
  log.debug('auth.bearer', { tokenId: token.id, kind: token.kind, agentId: agent?.id ?? null });
  return {
    principal: {
      userId: who.user.id,
      orgId: who.orgId,
      subject: who.user.subject,
      ...(token.kind === 'personal' ? systemOf(user) : {}),
      teamIds: await memberTeams(db, who.user.id, who.orgId),
      surface: surface === 'browser' ? 'api' : surface,
      via: 'token',
      token: { id: token.id, kind: token.kind, scope },
      ...(agent ? { agent: { id: agent.id, label: agentLabel(agent) } } : {}),
      ...(installs && agent && shippedJob(agent.name)?.judge ? { grader: true as const } : {}),
      ...(run ? { run } : {}),
      ...(await conversationOf(db, run, who.orgId, who.user.id)),
      ...(session ? { session } : {}),
      ...(background ? { background } : {}),
      ...(importing(req) ? { importing: true as const } : {}),
      ...(viaBridge(req) ? { bridge: true as const } : {}),
      ...pick(who.user),
      // A token at the estate's reach reads as an org reader while its maker still reads the estate (VAN-3081); its viewer role keeps it from writing.
      ...(token.kind === 'automation' && token.scope.reach === 'estate' && (user.system_role === 'platform' || user.is_reader) ? { reader: true as const } : {}),
      ...(token.kind === 'automation' && token.scope.reach === 'estate' && user.system_role === 'platform' ? { ownSpaces: true as const } : {}),
    },
  };
}

/**
 * The request's bearer tokens, in the order they are tried: the token
 * header's first, then Authorization's. The token header carries what the
 * person set for the plugin, and Authorization what the client found on its
 * own (a login file, or its OAuth sign-in), so a token the person set wins,
 * and one that fails still lets a sign-in through.
 */
function bearersOf(req: Request): string[] {
  const auth = req.headers.get('authorization');
  const fromAuth = auth?.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : undefined;
  // A run key or a listener key is no sign-in (VAN-3167, ORC-1027): the routes it opens read it themselves, and it opens nothing else.
  return [req.headers.get(TOKEN_HEADER)?.trim(), fromAuth].filter((b): b is string => Boolean(b) && !b!.startsWith(RUN_KEY_BEARER) && !b!.startsWith(LISTENER_KEY_BEARER));
}

function runHeader(req: Request): string | undefined {
  return headerId(req, RUN_HEADER);
}

/** The MCP session the hub's door named the connection with (mcp/index.ts), as an HTTP client sends it back on every call. */
function sessionHeader(req: Request): string | undefined {
  return headerId(req, MCP_SESSION_HEADER);
}

function headerId(req: Request, name: string): string | undefined {
  const raw = req.headers.get(name)?.trim();
  return raw && /^[\w.:-]{1,100}$/.test(raw) ? raw : undefined;
}

/**
 * The Sprout conversation a call comes from. The shared host names it as the
 * run of every call its sandbox makes as the person. On a person's own
 * machine the run is the agent app's own session, and the conversation is
 * the one whose host opened that session, or the thread it sits in. Only a
 * conversation of their own is taken, so no caller writes into another
 * person's.
 */
async function conversationOf(db: Db, run: string | undefined, orgId: string, userId: string): Promise<{ conversation?: string }> {
  if (!run || hubNamed(run)) return {};
  const named = hostedConversation(run);
  const row = named
    ? await maybe<{ id: string }>(db, 'select id from sprout_conversations where id = $1 and org_id = $2 and user_id = $3', [named, orgId, userId])
    : await maybe<{ id: string }>(
        db,
        `select c.id from runs r join sprout_hosted h on h.session = coalesce(r.seat ->> 'thread', r.seat ->> 'session') join sprout_conversations c on c.id = h.conversation_id and c.org_id = r.org_id and c.user_id = r.user_id
          where r.org_id = $2 and r.id = $1 and r.user_id = $3 order by c.created_at desc limit 1`,
        [run, orgId, userId],
      );
  return row ? { conversation: row.id } : {};
}

/** A person signed in through the issuer, with the run and the background run their bearer says it is, and whether the call is an import's. */
async function withCallerHeaders(db: Db, a: Authenticated, req: Request): Promise<Authenticated> {
  const background = runKind(req);
  const run = runHeader(req) ?? (a.principal ? await keyedRun(db, req, a.principal.orgId, a.principal.userId) : undefined);
  const session = sessionHeader(req);
  if (!a.principal || (!background && !run && !session && !importing(req) && !viaBridge(req))) return a;
  return { ...a, principal: { ...a.principal, ...(run ? { run } : {}), ...(await conversationOf(db, run, a.principal.orgId, a.principal.userId)), ...(session ? { session } : {}), ...(background ? { background } : {}), ...(importing(req) ? { importing: true as const } : {}), ...(viaBridge(req) ? { bridge: true as const } : {}) } };
}

/**
 * Whether the call comes through the plugin's bridge. It only picks the
 * guide the caller reads, never lets a call do more. A bridge says so in the
 * door header; one from before the header always asked /mcp for every tool,
 * which the plugin's direct wiring never does.
 */
function viaBridge(req: Request): boolean {
  const door = req.headers.get(DOOR_HEADER)?.trim();
  if (door) return door === 'bridge';
  const url = new URL(req.url);
  return url.pathname.endsWith('/mcp') && url.searchParams.get('tools') === 'all';
}

/** Whether the caller marks the call as an import's (VAN-3027). It only says who wrote, never lets a call do more. */
const importing = (req: Request): boolean => req.headers.get(IMPORT_HEADER)?.trim() === '1';

/** The background run a bearer says it is (VAN-2018): delegation:<number> or routine:<id>; none for a session a person started. */
function runKind(req: Request): Principal['background'] {
  const m = /^(delegation|routine):([\w.-]{1,80})$/.exec(req.headers.get(RUN_KIND_HEADER)?.trim() ?? '');
  return m ? { kind: m[1] as 'delegation' | 'routine', ref: m[2]! } : undefined;
}

/** What a person's row adds to every principal made for them: their look, the org reader role, which every token of theirs carries too (VAN-3081), and that the job runtime holds no grant for them (VAN-3114). */
/** The person's system role (VAN-2034), on a principal that signs in as them. */
const systemOf = (user: UserRow): { system?: SystemRole } => (user.system_role ? { system: user.system_role } : {});

function pick(user: UserRow): { theme?: 'light' | 'dark'; reader?: true; ungranted?: true } {
  return { ...(user.theme ? { theme: user.theme } : {}), ...(user.is_reader ? { reader: true as const } : {}), ...(user.runtime_grant === 'none' ? { ungranted: true as const } : {}) };
}
