/** Who is calling, resolved once per request from a token, a session, or a trusted header. */
import type { Surface } from '../audit.ts';
import type { GuideDoor } from '@vantage/mcp';

export type TokenKind = 'personal' | 'automation';
export type Role = 'viewer' | 'author';

/** A person's role on the control plane (VAN-2034), lowest first: System reader, System admin, Platform admin. */
export type SystemRole = 'reader' | 'admin' | 'platform';

/**
 * What an automation token reaches (VAN-2014): one workspace, a set of
 * workspaces, every workspace its maker is a member of, or, made by a Platform
 * admin or an org reader, every workspace in the organization as a viewer
 * (VAN-3081), each at one role and never past what its maker holds there.
 * A job template's agent, made by a Platform admin, reaches the workspaces its
 * template is installed in (VAN-3106): the hub reads them again each time
 * the token signs in, so an install is the agent's grant there and a
 * removed one takes it away. Exactly one of workspaceId, workspaceIds, and
 * reach is set on a stored token; a signed-in installs token carries the
 * workspaces it reaches now beside its reach.
 */
export interface TokenScope {
  /** The one workspace it may touch. */
  readonly workspaceId?: string;
  /** The workspaces it may touch. */
  readonly workspaceIds?: readonly string[];
  /** maker: every workspace its maker is a member of, as they change. estate: every workspace in the organization, a viewer token at org reader reach, while its maker is a Platform admin or an org reader. installs: every workspace its agent's job template is installed in, while its maker is a Platform admin. */
  readonly reach?: 'maker' | 'estate' | 'installs';
  readonly role?: Role;
}

/** Whether a token's scope reaches a workspace; its maker's own membership is checked beside it. */
export function scopeReaches(scope: TokenScope, workspaceId: string): boolean {
  if (scope.reach === 'installs') return scope.workspaceIds?.includes(workspaceId) ?? false;
  if (scope.reach) return true;
  if (scope.workspaceIds) return scope.workspaceIds.includes(workspaceId);
  return scope.workspaceId === workspaceId;
}

export interface Principal {
  readonly userId: string;
  readonly orgId: string;
  readonly subject: string;
  /** Their role in the Control room (VAN-2034); absent for everyone else. Only platform overrides content (roles.ts). */
  readonly system?: SystemRole;
  /** An org reader (VAN-3081): every workspace opens to them as a viewer, beside what their own grants give. It changes nothing, so a token of theirs never reaches past viewer where only this role lets it in. */
  readonly reader?: true;
  /** An estate token a Platform admin made: it reads people's own spaces as its maker does, where an org reader's never does (VAN-3203). */
  readonly ownSpaces?: true;
  readonly teamIds: readonly string[];
  readonly surface: Surface;
  /** issuer: an access token the OIDC issuer signed for this hub, acting as the person. connector: an app-only token a connector's own client got from the issuer. */
  readonly via: 'session' | 'proxy' | 'token' | 'issuer' | 'connector' | 'none';
  readonly token?: { readonly id: string; readonly kind: TokenKind; readonly scope: TokenScope };
  /** A connector's OAuth client: it may read and push to the connectors registered with this client id, and nothing else. With pool, the shared runner pool's own app: it leases runs and acts as no connector. */
  readonly connector?: { readonly clientId: string; readonly pool?: true };
  /** A tracker mirror's connector writing its own workspace (VAN-3076): the one writer a live mirror takes. Never from a request; the ingest makes it. */
  readonly mirror?: { readonly sourceId: string; readonly workspaceId: string };
  /** A rule of a kind making its acts (VAN-3176): it writes its own kind's space as an author, never approves, and never makes a move for people. Never from a request; the hub's rule runner makes it. */
  readonly rule?: { readonly kindId: string; readonly workspaceId: string; readonly id: string; readonly run: string };
  /** A module's own app, working the kinds an admin registered for its client: no person, no workspace role, never a move a lifecycle gives a person. */
  readonly module?: { readonly clientId: string };
  /** For a person who signed in through another app's client (a module acting for them): that client, recorded on what they change. */
  readonly client?: string;
  /** The agent acting for this person (VAN-2009): its token or grant names it. Absent for a person's own act. */
  readonly agent?: { readonly id: string; readonly label: string };
  /** The Sprout conversation the call belongs to (VAN-5027): a version it saves names it, for the person who asked. */
  readonly conversation?: string;
  /** The run the call belongs to, as the caller sent it in the run header (RUN_HEADER in @vantage/mcp): one working session of one agent. */
  readonly run?: string;
  /** The session the hub's door named this connection with: /mcp's `Mcp-Session-Id`, which the client sends back on every call, or `hubSession` for an agent the hub runs itself. The run when the caller names none (VAN-2009). Never a job's run, since the hub, not a job, named it. */
  readonly session?: string;
  /** The call comes through the plugin's bridge, as the door header says (DOOR_HEADER in @vantage/mcp), or as a bridge from before that header connects: it reads the guide written for a door that works on files. Absent for a direct connection. */
  readonly bridge?: true;
  /** A background run, as the caller sent it in the run kind header (RUN_KIND_HEADER in @vantage/mcp): a standing delegation's or a routine's (VAN-2018). Absent for a session a person started. */
  readonly background?: { readonly kind: 'delegation' | 'routine'; readonly ref: string };
  /** A Platform admin's call that asks for restricted workspaces on purpose (VAN-2023): estate reach includes them, read only, and each read is audited. */
  readonly restrictedRead?: true;
  /** The restricted areas a Platform admin opened from the Control room, held on their browser session (VAN-2039): each opens to them read only. */
  readonly opened?: readonly string[];
  /** The call is an import's (VAN-3027): the import verb, or a call the importer marks with the import header. What it writes is the import's. */
  readonly importing?: true;
  /** A person's pick of light or dark, read with the rest of their row; absent follows their system. */
  readonly theme?: 'light' | 'dark';
  /** The job runtime holds no grant for this person, so their next page load passes them (VAN-3114). Absent when it holds one or has not said. */
  readonly ungranted?: true;
  /** The agent of a judge Vantage ships (VAN-3216): it reads, and writes only the grade of the run it was fired for. */
  readonly grader?: true;
  /** The feed position of the page a person pressed this write on, as the app says it (SEEN_HEADER in web/app-paths.ts): what changed after it, they never saw (tracking/seen.ts). */
  readonly seen?: number;
  /** A Platform admin views the hub as this person (VAN-2019): by is the admin's own user id. Such a principal only reads. */
  readonly viewAs?: { readonly by: string };
}

/**
 * Whether the caller holds a viewer token that spans workspaces (VAN-2014):
 * it writes nothing on any route, so its reach can never become a write
 * that no workspace role guards. A one-workspace token keeps the role gate it always had.
 */
export function readsOnly(p: Pick<Principal, 'token'>): boolean {
  const t = p.token;
  return t?.kind === 'automation' && t.scope.role === 'viewer' && t.scope.workspaceId === undefined;
}

export function describe(p: Principal): string {
  if (p.connector) return `connector-client:${p.connector.clientId}`;
  return p.token ? `user:${p.userId} token:${p.token.id}` : `user:${p.userId}`;
}

/** What the run the hub names for a connection starts with: the run of a call that named none of its own. */
export const CONNECTION_RUN = 'mcp:';
/** What the run of an agent's call that named no run and came over no connection starts with. */
export const AGENT_RUN = 'agent:';

/**
 * The session the hub names for an agent of its own that it runs itself,
 * one for each conversation or order it works (`of`). The hub's door names
 * each such run as /mcp names a connection, so one conversation's mark,
 * lease, read, or claim is never another's, and never another person's.
 */
export const hubSession = (agentId: string, of: string): string => `${AGENT_RUN}${agentId}:${of}`;

/** Whether the hub named the run `r` itself, as SQL: for a connection or an agent, because the call named none. No session ever reports under such a run. */
export const hubNamedSql = (r: string): string => `(${r}.id like '${CONNECTION_RUN}%' or ${r}.id like '${AGENT_RUN}%')`;
/** Whether the hub named a run itself. */
export const hubNamed = (id: string): boolean => id.startsWith(CONNECTION_RUN) || id.startsWith(AGENT_RUN);

/**
 * The run a call belongs to (VAN-2009): the run the caller named; with
 * none, its agent; with no agent either, the person. A claim belongs to one
 * run, so two runs for one person never both hold an item.
 */
export function runOf(p: Pick<Principal, 'run' | 'session' | 'agent' | 'userId'>): string {
  return p.run ?? p.session ?? (p.agent ? `${AGENT_RUN}${p.agent.id}` : `user:${p.userId}`);
}

/** What the runtime names the run of a person's conversation on the shared host with, before the conversation's own id. */
export const HOSTED_RUN = 'conversation:';
/** The conversation on the shared host a run is, by its name; none for any other run. */
export const hostedConversation = (run: string | undefined): string | undefined => (run?.startsWith(HOSTED_RUN) ? run.slice(HOSTED_RUN.length) || undefined : undefined);

/** Whether an agent makes the call: its token names one, or it came through the agent door with a token an issuer signed. */
export function isAgent(p: Pick<Principal, 'agent' | 'surface'>): boolean {
  return !!p.agent || p.surface === 'mcp';
}

/** An app signed in as itself: no person, and no role in any space. */
export function appPrincipal(orgId: string, clientId: string): Principal {
  const id = `module-client:${clientId}`;
  return { userId: id, orgId, subject: id, teamIds: [], surface: 'api', via: 'connector', module: { clientId } };
}

/** The person really calling: the admin while they view as someone (VAN-2019), else the principal's own user. */
export function realUserId(p: Pick<Principal, 'userId' | 'viewAs'>): string {
  return p.viewAs?.by ?? p.userId;
}

/** A background run's kind as its row keeps it, the words its caller sent: `routine:<install>`, `delegation:<number>`; null for a session a person opened. */
export const backgroundOf = (p: Pick<Principal, 'background'>): string | null => (p.background ? `${p.background.kind}:${p.background.ref}` : null);

/** Which door's guide a caller reads: the plugin's bridge, which works on files, or a direct connection. */
export const guideDoor = (p: Pick<Principal, 'bridge'>): GuideDoor => (p.bridge ? 'bridge' : 'direct');
