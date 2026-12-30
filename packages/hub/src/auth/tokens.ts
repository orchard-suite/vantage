/**
 * Personal and automation tokens: hashed at rest, named, listed,
 * revocable. The plaintext is returned once, at creation.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { newToken, randomId, sha256 } from '../crypto.ts';
import type { TokenKind, TokenScope } from './principal.ts';
import { defaultEnd } from './token-ends.ts';
import type { UserRow } from './identity.ts';
import type { AgentRow } from './agents.ts';
import { numbersColumn } from '../shared/held.ts';
import { readerColumn } from '../shared/tag.ts';

export interface TokenRow {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string | null;
  readonly kind: TokenKind;
  readonly scope: TokenScope;
  readonly name: string;
  readonly expires_at: Date | null;
  readonly revoked_at: Date | null;
  readonly last_used_at: Date | null;
  readonly created_at: Date;
  /** The connected app's grant that issued it (auth/oauth.ts); null for a token a person made. */
  readonly grant_id: string | null;
  /** The agent it signs in (auth/agents.ts); null for a token a person made for themselves or a script. */
  readonly agent_id: string | null;
}

export interface NewToken {
  readonly orgId: string;
  readonly userId: string | null;
  readonly kind: TokenKind;
  readonly scope?: TokenScope;
  readonly name: string;
  /** When it ends; null for never, and absent for the hub's default end (auth/token-ends.ts). */
  readonly expiresAt?: Date | null;
  readonly grantId?: string;
  readonly agentId?: string | null;
}

const PREFIX: Record<TokenKind, string> = { personal: 'vpt', automation: 'vat' };

export async function createToken(db: Db, t: NewToken): Promise<{ row: TokenRow; plaintext: string }> {
  const plaintext = newToken(PREFIX[t.kind]);
  const id = randomId();
  const expiresAt = t.expiresAt !== undefined ? t.expiresAt : t.grantId ? null : await defaultEnd(db, t.orgId);
  await db.query('insert into tokens (id, org_id, user_id, hash, kind, scope, name, expires_at, grant_id, agent_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
    id,
    t.orgId,
    t.userId,
    await sha256(plaintext),
    t.kind,
    JSON.stringify(t.scope ?? {}),
    t.name,
    expiresAt,
    t.grantId ?? null,
    t.agentId ?? null,
  ]);
  const row = (await maybe<TokenRow>(db, SELECT + ' where id = $1', [id]))!;
  return { row, plaintext };
}

const SELECT = 'select id, org_id, user_id, kind, scope, name, expires_at, revoked_at, last_used_at, created_at, grant_id, agent_id from tokens';

/** A live token as a sign-in reads it: the token, its person with the organization's shared numbers, and the agent it signs in. */
export interface TokenSignIn {
  readonly token: TokenRow;
  readonly user: (UserRow & { readonly shared_numbers: Record<string, number | string>; readonly reader_numbers: Record<string, unknown> }) | undefined;
  readonly agent: AgentRow | undefined;
}

const TOKEN_COLUMNS = ['id', 'org_id', 'user_id', 'kind', 'scope', 'name', 'expires_at', 'revoked_at', 'last_used_at', 'created_at', 'grant_id', 'agent_id'] as const;
const AGENT_COLUMNS = ['id', 'org_id', 'user_id', 'name', 'client', 'host', 'created_at', 'revoked_at'] as const;

/**
 * The live token for a bearer value, with its person and its agent, in one
 * statement (VANW-6389): every agent call signs in, so a sign-in is one
 * trip, never one for each row it reads. Last use is kept to the minute in
 * the same statement: a token on many requests at once writes it once a
 * minute, and most requests write nothing. Undefined when the token is
 * unknown, revoked, or expired.
 */
export async function tokenSignIn(db: Db, plaintext: string, beside?: () => void): Promise<TokenSignIn | undefined> {
  const hash = await sha256(plaintext);
  beside?.();
  const row = await maybe<Record<string, unknown>>(
    db,
    `with used as (update tokens set last_used_at = now() where hash = $1 and revoked_at is null and (expires_at is null or expires_at > now()) and (last_used_at is null or last_used_at < now() - interval '1 minute') returning id)
     select u.*, ${numbersColumn('u.org_id')}, ${readerColumn('u.id')}, ${TOKEN_COLUMNS.map((c) => `t.${c} as tok_${c}`).join(', ')}, ${AGENT_COLUMNS.map((c) => `a.${c} as agt_${c}`).join(', ')}
       from tokens t left join users u on u.id = t.user_id left join agents a on a.id = t.agent_id
      where t.hash = $1 and t.revoked_at is null and (t.expires_at is null or t.expires_at > now())`,
    [hash],
  );
  if (!row) return undefined;
  const token: Record<string, unknown> = {};
  const agent: Record<string, unknown> = {};
  const user: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k.startsWith('tok_')) token[k.slice(4)] = v;
    else if (k.startsWith('agt_')) agent[k.slice(4)] = v;
    else user[k] = v;
  }
  return {
    token: token as unknown as TokenRow,
    user: user['id'] ? (user as unknown as TokenSignIn['user']) : undefined,
    agent: agent['id'] ? (agent as unknown as AgentRow) : undefined,
  };
}

/** What became of a token that signs nobody in: whose it was and how it ended, or that nobody was ever given it. */
export async function tokenFate(db: Db, plaintext: string): Promise<{ readonly fate: 'unknown' } | { readonly fate: 'revoked' | 'expired'; readonly tokenId: string; readonly userId: string | null }> {
  const row = await maybe<{ id: string; user_id: string | null; revoked: boolean }>(db, 'select id, user_id, revoked_at is not null as revoked from tokens where hash = $1', [await sha256(plaintext)]);
  return row ? { fate: row.revoked ? 'revoked' : 'expired', tokenId: row.id, userId: row.user_id } : { fate: 'unknown' };
}

export async function listTokens(db: Db, orgId: string, userId: string | null): Promise<TokenRow[]> {
  if (userId === null) return db.query<TokenRow>(SELECT + ' where org_id = $1 order by created_at desc', [orgId]);
  return db.query<TokenRow>(SELECT + ' where org_id = $1 and user_id = $2 order by created_at desc', [orgId, userId]);
}

export async function revokeToken(db: Db, orgId: string, id: string, userId: string | null): Promise<boolean> {
  const rows = userId === null
    ? await db.query('update tokens set revoked_at = now() where org_id = $1 and id = $2 and revoked_at is null returning id', [orgId, id])
    : await db.query('update tokens set revoked_at = now() where org_id = $1 and id = $2 and user_id = $3 and revoked_at is null returning id', [orgId, id, userId]);
  return rows.length > 0;
}

/** What a token row looks like on the API: never the hash. */
export function publicToken(t: TokenRow): Record<string, unknown> {
  return { id: t.id, kind: t.kind, name: t.name, scope: t.scope, expiresAt: t.expires_at, revokedAt: t.revoked_at, lastUsedAt: t.last_used_at, createdAt: t.created_at, connection: t.grant_id, agent: t.agent_id };
}
